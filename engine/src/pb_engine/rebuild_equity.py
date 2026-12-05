"""Rebuild paper equity from gated closes only.

Each stored tick becomes 1,000 USDC plus the gated closed P&L whose
exit is at or before that tick. The ungated research copy is not added.
A dry run prints the change and writes nothing. A real run copies the
SQLite file and copies the Neon table before it updates either one.
"""

from __future__ import annotations

import os
import shutil
import sys
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from pb_engine.database_url import database_url, redact
from pb_engine.neon_sync import CONNECT_TIMEOUT_S
from pb_engine.pnl import START_USDC, closed_pnl
from pb_engine.store import Store

BACKUP_SUFFIX = ".bak-20261206"
NEON_BACKUP = "hl_equity_backup_20261206"

_CLOSED = """
SELECT sig.side AS side, sh.entry_px AS entry_px, sh.exit_px AS exit_px,
       sh.fees AS fees, sh.funding AS funding, sig.ts AS entry_ts,
       sh.hold_seconds AS hold_seconds,
       (
           SELECT pl.size FROM {plan} pl
           WHERE pl.signal_id = sh.signal_id
           ORDER BY pl.id DESC LIMIT 1
       ) AS size
FROM {shadow} sh
JOIN {signal} sig ON sig.id = sh.signal_id
WHERE sh.book = 'gated' AND sh.exit_px IS NOT NULL
"""


@dataclass(frozen=True, slots=True)
class EquityTick:
    id: int
    ts: datetime
    shadow_equity: float


@dataclass(frozen=True, slots=True)
class GatedClose:
    exit_ts: datetime
    pnl: float


@dataclass(frozen=True, slots=True)
class BookReport:
    label: str
    before: float | None
    after: float | None
    rows: int
    gated_closes: int
    realised: float


def recompute(
    ticks: list[EquityTick],
    closes: list[GatedClose],
    *,
    start: float = START_USDC,
) -> list[EquityTick]:
    """Official equity at each tick. The previous stored value is ignored."""

    ordered = sorted(ticks, key=lambda item: (item.ts, item.id))
    fills = sorted(closes, key=lambda item: (item.exit_ts, item.pnl))
    updated: list[EquityTick] = []
    cursor = 0
    running = 0.0
    for tick in ordered:
        while cursor < len(fills) and fills[cursor].exit_ts <= tick.ts:
            running += fills[cursor].pnl
            cursor += 1
        updated.append(EquityTick(tick.id, tick.ts, start + running))
    return updated


def close_from_row(row: dict[str, object]) -> GatedClose | None:
    entry_at = _when(row.get("entry_ts"))
    exit_px = row.get("exit_px")
    if entry_at is None or exit_px is None:
        return None
    pnl = closed_pnl(
        str(row.get("side") or ""),
        _amount(row.get("entry_px")),
        _amount(exit_px),
        _amount(row.get("size")),
        row.get("fees"),
        row.get("funding"),
    )
    return GatedClose(exit_at(entry_at, row.get("hold_seconds")), pnl)


def report_for(
    label: str,
    before: list[EquityTick],
    after: list[EquityTick],
    closes: list[GatedClose],
) -> BookReport:
    return BookReport(
        label=label,
        before=None if not before else _latest(before).shadow_equity,
        after=None if not after else _latest(after).shadow_equity,
        rows=len(after),
        gated_closes=len(closes),
        realised=START_USDC + sum(item.pnl for item in closes),
    )


def format_report(item: BookReport, *, dry_run: bool) -> str:
    return (
        f"{item.label} before={_money(item.before)} after={_money(item.after)} "
        f"rows={item.rows} gated_closes={item.gated_closes} "
        f"realised_book={item.realised:.2f} dry_run={str(dry_run).lower()}"
    )


def load_sqlite(store: Store) -> tuple[list[EquityTick], list[GatedClose]]:
    ticks = [
        _tick(row)
        for row in store.read("SELECT id, ts, shadow_equity FROM hl_equity ORDER BY ts, id")
    ]
    closes = _closes(
        store.read(
            _CLOSED.format(
                plan="hl_trade_plan",
                shadow="hl_shadow_trade",
                signal="hl_signal",
            )
        )
    )
    return [item for item in ticks if item is not None], closes


def apply_sqlite(store: Store, updates: list[EquityTick], *, dry_run: bool) -> str | None:
    if dry_run:
        return None
    backup = backup_sqlite(str(store.path))
    with store.atomic():
        for tick in updates:
            store.update_shadow_equity(tick.id, tick.shadow_equity)
    return backup


def backup_sqlite(path: str) -> str | None:
    """Copy the SQLite file once. A second run keeps the first copy."""

    if path == ":memory:":
        return None
    source = Path(path)
    dest = source.with_name(source.name + BACKUP_SUFFIX)
    if dest.exists():
        return str(dest)
    stat = source.stat()
    shutil.copy2(source, dest)
    if os.geteuid() == 0:
        os.chown(dest, stat.st_uid, stat.st_gid)
    return str(dest)


def load_neon(conn: Any) -> tuple[list[EquityTick], list[GatedClose]]:
    sql = "SELECT id, ts, shadow_equity FROM hl.hl_equity ORDER BY ts, id"
    ticks = [_tick(row) for row in _neon_rows(conn, sql)]
    closes = _closes(
        _neon_rows(
            conn,
            _CLOSED.format(
                plan="hl.hl_trade_plan",
                shadow="hl.hl_shadow_trade",
                signal="hl.hl_signal",
            ),
        )
    )
    return [item for item in ticks if item is not None], closes


def apply_neon(conn: Any, updates: list[EquityTick], *, dry_run: bool) -> str:
    """Copy hl.hl_equity, then replace each tick. A dry run only reads."""

    if dry_run:
        _rollback(conn)
        return "skipped"
    if not _neon_backup_exists(conn):
        execute(conn, f"CREATE TABLE hl.{NEON_BACKUP} AS SELECT * FROM hl.hl_equity")
        state = "created"
    else:
        state = "kept"
    _update_neon(conn, updates)
    commit = getattr(conn, "commit", None)
    if commit is not None:
        commit()
    return state


def _update_neon(conn: Any, updates: list[EquityTick]) -> None:
    for start in range(0, len(updates), 200):
        batch = updates[start : start + 200]
        if not batch:
            continue
        group = "(%s::bigint, %s::numeric)"
        sql = (
            "UPDATE hl.hl_equity AS t SET shadow_equity = v.shadow_equity "
            "FROM (VALUES "
            + ", ".join([group] * len(batch))
            + ") AS v(id, shadow_equity) WHERE t.id = v.id"
        )
        flat: list[object] = []
        for tick in batch:
            flat.extend((tick.id, tick.shadow_equity))
        execute(conn, sql, tuple(flat))


def execute(conn: Any, sql: str, params: tuple[object, ...] = ()) -> Any:
    if params:
        return conn.execute(sql, params)
    return conn.execute(sql)


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(
        description="Rebuild paper equity from gated closes. Does not send an order.",
    )
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--db", default=None, help="SQLite file. Default is the local var file.")
    args = parser.parse_args(argv)
    try:
        url = database_url()
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    store = Store(args.db)
    try:
        before, closes = load_sqlite(store)
        after = recompute(before, closes)
        sqlite_report = report_for("sqlite", before, after, closes)
        print(format_report(sqlite_report, dry_run=args.dry_run))
        backup = apply_sqlite(store, after, dry_run=args.dry_run)
    except Exception as exc:
        print("sqlite rebuild failed. " + redact(str(exc)), file=sys.stderr)
        return 1
    finally:
        store.close()
    if backup:
        print(f"sqlite_backup={backup}")
    elif not args.dry_run and str(store.path) != ":memory:":
        print("sqlite_backup=missing")
    if not url:
        print("neon=skipped")
        return 0
    try:
        conn = _connect(url)
    except Exception as exc:
        print("neon rebuild failed. " + redact(str(exc)), file=sys.stderr)
        return 1
    try:
        neon_before, neon_closes = load_neon(conn)
        neon_after = recompute(neon_before, neon_closes)
        neon_report = report_for("neon", neon_before, neon_after, neon_closes)
        print(format_report(neon_report, dry_run=args.dry_run))
        if sqlite_report.gated_closes != neon_report.gated_closes:
            print(
                "gated_closed_mismatch="
                f"sqlite:{sqlite_report.gated_closes} neon:{neon_report.gated_closes}"
            )
        state = apply_neon(conn, neon_after, dry_run=args.dry_run)
        print(f"neon_backup={NEON_BACKUP} {state}")
    except Exception as exc:
        _rollback(conn)
        print("neon rebuild failed. " + redact(str(exc)), file=sys.stderr)
        return 1
    finally:
        close = getattr(conn, "close", None)
        if close is not None:
            close()
    return 0


def _connect(url: str) -> Any:
    import psycopg

    conn = psycopg.connect(url, connect_timeout=CONNECT_TIMEOUT_S)
    conn.execute("SET statement_timeout = 120000")
    return conn


def _neon_backup_exists(conn: Any) -> bool:
    cursor = execute(
        conn,
        "SELECT 1 FROM information_schema.tables "
        "WHERE table_schema = 'hl' AND table_name = %s",
        (NEON_BACKUP,),
    )
    fetch = getattr(cursor, "fetchone", None)
    if fetch is None:
        return False
    return fetch() is not None


def _neon_rows(conn: Any, sql: str) -> list[dict[str, object]]:
    cursor = execute(conn, sql)
    description = getattr(cursor, "description", None)
    fetch = getattr(cursor, "fetchall", None)
    if description is None or fetch is None:
        return []
    names = [str(item[0]) for item in description]
    return [dict(zip(names, row, strict=True)) for row in fetch()]


def _closes(rows: list[dict[str, object]]) -> list[GatedClose]:
    found: list[GatedClose] = []
    for row in rows:
        item = close_from_row(row)
        if item is not None:
            found.append(item)
    return found


def _tick(row: dict[str, object]) -> EquityTick | None:
    when = _when(row.get("ts"))
    if when is None:
        return None
    return EquityTick(int(row["id"]), when, _amount(row.get("shadow_equity")))


def _latest(ticks: list[EquityTick]) -> EquityTick:
    return max(ticks, key=lambda item: (item.ts, item.id))


def _when(value: object) -> datetime | None:
    if isinstance(value, datetime):
        if value.tzinfo is None or value.utcoffset() is None:
            return value.replace(tzinfo=UTC)
        return value
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        return parsed.replace(tzinfo=UTC)
    return parsed


def exit_at(entry: datetime, hold_seconds: object) -> datetime:
    if isinstance(hold_seconds, bool) or not isinstance(hold_seconds, (int, float)):
        return entry
    return entry + timedelta(seconds=int(hold_seconds))


def _amount(value: object) -> float:
    """USDC or a price. Neon NUMERIC arrives as Decimal, sometimes as text."""

    if isinstance(value, bool):
        return 0.0
    try:
        number = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return 0.0
    if number != number or number in {float("inf"), float("-inf")}:
        return 0.0
    return number


def _money(value: float | None) -> str:
    if value is None:
        return "none"
    return f"{value:.2f}"


def _rollback(conn: Any) -> None:
    rollback = getattr(conn, "rollback", None)
    if rollback is None:
        return
    try:
        rollback()
    except Exception:
        return
