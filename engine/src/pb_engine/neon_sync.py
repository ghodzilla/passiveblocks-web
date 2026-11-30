"""Copy the local SQLite book into schema hl.

SQLite stays the store the cycle writes. This module is a best-effort
copy. A missing URL or a failed connection leaves the local rows in
place. It does not execute the migration file and it does not create
roles or grants.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Any

from pb_engine.database_url import redact
from pb_engine.store import Store

Connect = Callable[[str], Any]

_TABLES = (
    "hl_strategy",
    "hl_market",
    "hl_price",
    "hl_signal",
    "hl_gate_decision",
    "hl_trade_plan",
    "hl_close_event",
    "hl_market_blacklist",
    "hl_desk_health",
    "hl_shadow_trade",
    "hl_order",
    "hl_fill",
    "hl_position",
    "hl_equity",
    "hl_funding",
    "hl_risk_event",
    "hl_heartbeat",
    "hl_calibration",
    "hl_window",
    "hl_daily_score",
    "hl_alert_outbox",
)

_CONFLICT = {
    "hl_strategy": ("name", "version", "asset_class"),
    "hl_market": ("as_of", "market"),
    "hl_price": ("ts", "market"),
}

_FK = {
    "hl_signal": {"strategy_id": "hl_strategy"},
    "hl_gate_decision": {"signal_id": "hl_signal", "strategy_id": "hl_strategy"},
    "hl_trade_plan": {"signal_id": "hl_signal", "gate_decision_id": "hl_gate_decision"},
    "hl_close_event": {"plan_id": "hl_trade_plan"},
    "hl_shadow_trade": {"signal_id": "hl_signal"},
    "hl_order": {"plan_id": "hl_trade_plan"},
    "hl_fill": {"order_id": "hl_order"},
    "hl_calibration": {"strategy_id": "hl_strategy"},
    "hl_daily_score": {"strategy_id": "hl_strategy"},
}

_JSON = frozenset(
    {
        "params",
        "features",
        "reasons",
        "legs",
        "unverified_gaps",
        "recovery",
        "raw",
        "ws_ages",
        "payload",
        "strategies",
    }
)
_BOOL = frozenset(
    {
        "eligible",
        "growth_mode",
        "halt",
        "flatten_requested",
        "drain",
        "pause_new_entries",
        "has_stop",
    }
)
_DATES = {
    "hl_market": frozenset({"as_of"}),
    "hl_daily_score": frozenset({"day"}),
    "hl_calibration": frozenset({"week_start"}),
}
_TIMES = frozenset(
    {
        "ts",
        "created_at",
        "updated_at",
        "frozen_at",
        "sent_at",
        "acked_at",
        "cleared_at",
        "as_of",
        "started_at",
        "ended_at",
    }
)


class MirrorError(RuntimeError):
    """A copy failed. The message has already been redacted."""


CONNECT_TIMEOUT_S = 5
STATEMENT_TIMEOUT_MS = 15000
_BATCH = 200


def mirror(store: Store, url: str, connect: Connect | None = None) -> int:
    if str(store.path) == ":memory:":
        raise MirrorError("mirror needs the sqlite file")
    opener = connect if connect is not None else _connect
    mapping = store.mirror_map()
    exits = store.mirror_exits()
    try:
        conn = opener(url)
    except Exception as exc:
        raise MirrorError(redact(str(exc))) from None
    written = 0
    try:
        _limit(conn)
        skip_price = _price_table_missing(store, conn)
        for table in _TABLES:
            if table == "hl_price" and skip_price:
                continue
            written += _copy_new(store, conn, table, mapping, exits)
        written += _copy_control(store, conn)
        written += _update_closed_shadows(store, conn, mapping, exits)
        conn.commit()
        store.save_mirror_map(mapping, exits)
    except MirrorError:
        _rollback(conn)
        raise
    except Exception as exc:
        _rollback(conn)
        raise MirrorError(redact(str(exc))) from None
    finally:
        close = getattr(conn, "close", None)
        if close is not None:
            close()
    return written


def _connect(url: str) -> Any:
    import psycopg

    return psycopg.connect(url, connect_timeout=CONNECT_TIMEOUT_S)


def _limit(conn: Any) -> None:
    conn.execute(f"SET statement_timeout = {STATEMENT_TIMEOUT_MS}")


def _price_table_missing(store: Store, conn: Any) -> bool:
    """Skip the tape when Neon has not had 002 applied yet.

    Heartbeats and the book still copy. No probe is sent when this
    cycle has no new price rows.
    """

    pending = store.read(
        "SELECT id FROM hl_price WHERE id NOT IN "
        "(SELECT sqlite_id FROM hl_mirror_cursor WHERE table_name = 'hl_price') "
        "LIMIT 1"
    )
    if not pending:
        return False
    try:
        cursor = conn.execute(
            "SELECT 1 FROM information_schema.tables "
            "WHERE table_schema = 'hl' AND table_name = 'hl_price'"
        )
        found = cursor.fetchone()
    except Exception:
        return False
    return found is None


def _copy_new(
    store: Store,
    conn: Any,
    table: str,
    mapping: dict[tuple[str, int], int],
    exits: set[int],
) -> int:
    rows = store.read(
        f"SELECT * FROM {table} WHERE id NOT IN "
        "(SELECT sqlite_id FROM hl_mirror_cursor WHERE table_name = ?) ORDER BY id",
        (table,),
    )
    written = 0
    for batch in _chunks(rows, _BATCH):
        prepared: list[tuple[int, dict[str, object], list[object]]] = []
        columns: list[str] | None = None
        for row in batch:
            sqlite_id = int(row["id"])
            if (table, sqlite_id) in mapping:
                continue
            built = _values(table, row, mapping)
            if built is None:
                continue
            cols, vals = built
            if columns is None:
                columns = cols
            elif cols != columns:
                continue
            prepared.append((sqlite_id, row, vals))
        if not prepared or columns is None:
            continue
        remote_ids = _insert_many(conn, table, columns, [vals for _sid, _row, vals in prepared])
        for (sqlite_id, row, _vals), remote in zip(prepared, remote_ids, strict=True):
            mapping[(table, sqlite_id)] = remote
            if table == "hl_shadow_trade" and row.get("exit_px") is not None:
                exits.add(sqlite_id)
            written += 1
    return written


def _insert_many(
    conn: Any,
    table: str,
    columns: list[str],
    values: list[list[object]],
) -> list[int]:
    flat: list[object] = []
    for row in values:
        flat.extend(row)
    group = "(" + ", ".join(["%s"] * len(columns)) + ")"
    names = ", ".join(columns)
    sql = f"INSERT INTO hl.{table} ({names}) VALUES {', '.join([group] * len(values))}"
    conflict = _CONFLICT.get(table)
    if conflict is None:
        sql += " RETURNING id"
    else:
        keys = ", ".join(conflict)
        updates = ", ".join(f"{name} = EXCLUDED.{name}" for name in columns if name not in conflict)
        sql += f" ON CONFLICT ({keys}) DO UPDATE SET {updates} RETURNING id"
    cursor = conn.execute(sql, flat)
    found = cursor.fetchall()
    return [int(row[0]) for row in found]


_MISSING = object()


def _fk(table: str, column: str, raw: object, mapping: dict[tuple[str, int], int]) -> object:
    target = _FK.get(table, {}).get(column)
    if target is None or raw is None:
        return raw
    remote = mapping.get((target, int(raw)))
    if remote is None:
        return _MISSING
    return remote


def _copy_control(store: Store, conn: Any) -> int:
    rows = store.read("SELECT * FROM hl_control WHERE id = 1")
    if not rows:
        return 0
    row = rows[0]
    conn.execute(
        """
        INSERT INTO hl.hl_control (
            id, halt, flatten_requested, drain, pause_new_entries, updated_at
        ) VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (id) DO UPDATE SET
            halt = EXCLUDED.halt,
            flatten_requested = EXCLUDED.flatten_requested,
            drain = EXCLUDED.drain,
            pause_new_entries = EXCLUDED.pause_new_entries,
            updated_at = EXCLUDED.updated_at
        """,
        (
            1,
            bool(row["halt"]),
            bool(row["flatten_requested"]),
            bool(row["drain"]),
            bool(row["pause_new_entries"]),
            _adapt("hl_control", "updated_at", row["updated_at"]),
        ),
    )
    return 1


def _update_closed_shadows(
    store: Store,
    conn: Any,
    mapping: dict[tuple[str, int], int],
    exits: set[int],
) -> int:
    rows = store.read(
        "SELECT id, exit_px, exit_reason, realised_r, fees, funding, hold_seconds "
        "FROM hl_shadow_trade WHERE exit_px IS NOT NULL ORDER BY id"
    )
    pending: list[tuple[object, ...]] = []
    ids: list[int] = []
    for row in rows:
        sqlite_id = int(row["id"])
        if sqlite_id in exits:
            continue
        remote = mapping.get(("hl_shadow_trade", sqlite_id))
        if remote is None:
            continue
        pending.append(
            (
                remote,
                row["exit_px"],
                row["exit_reason"],
                row["realised_r"],
                row["fees"],
                row["funding"],
                row["hold_seconds"],
            )
        )
        ids.append(sqlite_id)
    written = 0
    for batch_index in range(0, len(pending), _BATCH):
        batch = pending[batch_index:batch_index + _BATCH]
        group = (
            "(%s::bigint, %s::numeric, %s::text, %s::numeric, "
            "%s::numeric, %s::numeric, %s::integer)"
        )
        sql = (
            "UPDATE hl.hl_shadow_trade AS t SET "
            "exit_px = v.exit_px, exit_reason = v.exit_reason, realised_r = v.realised_r, "
            "fees = v.fees, funding = v.funding, hold_seconds = v.hold_seconds "
            "FROM (VALUES "
            + ", ".join([group] * len(batch))
            + ") AS v(id, exit_px, exit_reason, realised_r, fees, funding, hold_seconds) "
            "WHERE t.id = v.id"
        )
        flat: list[object] = []
        for item in batch:
            flat.extend(item)
        conn.execute(sql, flat)
        written += len(batch)
    exits.update(ids)
    return written


def _values(
    table: str,
    row: dict[str, object],
    mapping: dict[tuple[str, int], int],
) -> tuple[list[str], list[object]] | None:
    columns: list[str] = []
    values: list[object] = []
    for name, raw in row.items():
        if name == "id" or not _plain(name):
            continue
        mapped = _fk(table, name, raw, mapping)
        if mapped is _MISSING:
            return None
        columns.append(name)
        values.append(_adapt(table, name, mapped))
    if not columns:
        return None
    return columns, values


def _chunks(rows: list[dict[str, object]], size: int) -> list[list[dict[str, object]]]:
    return [rows[index:index + size] for index in range(0, len(rows), size)]


def _adapt(table: str, column: str, raw: object) -> object:
    if raw is None:
        return None
    if column in _BOOL:
        return bool(raw)
    if column in _JSON:
        from psycopg.types.json import Json

        if isinstance(raw, str):
            return Json(json.loads(raw))
        return Json(raw)
    if column in _DATES.get(table, frozenset()):
        if isinstance(raw, str):
            return date.fromisoformat(raw[:10])
        return raw
    if column in _TIMES and isinstance(raw, str):
        value = datetime.fromisoformat(raw)
        if value.tzinfo is None or value.utcoffset() is None:
            return value.replace(tzinfo=UTC)
        return value
    return raw


def _plain(name: str) -> bool:
    return name.isidentifier() and name == name.lower()


def _rollback(conn: Any) -> None:
    rollback = getattr(conn, "rollback", None)
    if rollback is not None:
        try:
            rollback()
        except Exception:
            return
