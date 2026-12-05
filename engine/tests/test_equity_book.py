"""Official equity counts each gated fill once."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from pb_engine.cycle import run_once_replay
from pb_engine.live import advance_open
from pb_engine.market_data.replay import Tape
from pb_engine.market_data.types import Candle
from pb_engine.marks import read_marks
from pb_engine.models import Equity, PricePrint, ShadowTrade, Signal, Strategy, TradePlan
from pb_engine.pnl import START_USDC, closed_pnl, fees_with_exit, marked_book, within_cent
from pb_engine.pnl import _amount as pnl_amount
from pb_engine.rebuild_equity import (
    NEON_BACKUP,
    EquityTick,
    apply_neon,
    apply_sqlite,
    backup_sqlite,
    format_report,
    load_neon,
    load_sqlite,
    main,
    recompute,
    report_for,
)
from pb_engine.rebuild_equity import _amount as equity_amount
from pb_engine.store import Store

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "mainnet"
OPENED = datetime(2026, 11, 28, 1, 0, tzinfo=UTC)
NOW = OPENED + timedelta(hours=2)


def test_replay_equity_is_the_gated_book_only(tmp_path: Path) -> None:
    db = tmp_path / "replay.sqlite3"
    result = run_once_replay(FIXTURES, db)
    with Store(db) as store:
        ticks, closes = load_sqlite(store)
        ungated = store.read(
            "SELECT COUNT(*) AS n FROM hl_shadow_trade "
            "WHERE book = 'ungated' AND exit_px IS NOT NULL"
        )
    book = START_USDC + sum(item.pnl for item in closes)
    assert abs(result.equity - book) < 0.01
    assert recompute(ticks, closes)[-1].shadow_equity == pytest.approx(book)
    assert int(ungated[0]["n"]) >= 1


def test_advance_open_closes_both_copies_and_counts_the_gated_pnl_once(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    store = _open_pair(tmp_path / "pair.sqlite3")
    tape = _stop_tape()
    added = advance_open(store, tape, NOW)
    fees = fees_with_exit(100.0, 110.0, 2.0, 0.09)
    once = closed_pnl("short", 100.0, 110.0, 2.0, fees, 0.0)
    assert added == pytest.approx(once)
    assert added != pytest.approx(once * 2)
    rows = store.read(
        "SELECT book, exit_px, fees FROM hl_shadow_trade ORDER BY book"
    )
    assert [row["book"] for row in rows] == ["gated", "ungated"]
    assert all(row["exit_px"] == 110.0 for row in rows)
    assert rows[0]["fees"] == pytest.approx(fees)

    fresh = _open_pair(tmp_path / "race.sqlite3")
    original = fresh.finish_shadow
    calls = {"n": 0}

    def fail_on_second(*args: object, **kwargs: object) -> bool:
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("second copy failed")
        return original(*args, **kwargs)

    monkeypatch.setattr(fresh, "finish_shadow", fail_on_second)
    with pytest.raises(RuntimeError, match="second copy"):
        advance_open(fresh, tape, NOW)
    still_open = fresh.read("SELECT COUNT(*) AS n FROM hl_shadow_trade WHERE exit_px IS NULL")
    assert int(still_open[0]["n"]) == 2
    fresh.close()
    store.close()


def test_short_pnl_sign_fee_and_unknown_side() -> None:
    assert closed_pnl("long", 100.0, 110.0, 2.0, 0.0, 0.0) == 20.0
    assert closed_pnl("short", 100.0, 90.0, 2.0, 1.0, 0.5) == pytest.approx(18.5)
    assert closed_pnl("short", 100.0, 110.0, 2.0, 0.0, 0.0) == -20.0
    assert closed_pnl("", 100.0, 110.0, 2.0, 0.0, 0.0) == 0.0
    assert closed_pnl("short", 100.0, 90.0, 0.0, 1.0, 0.0) == 0.0
    assert fees_with_exit(100.0, 110.0, 2.0, 0.09) == pytest.approx(0.189)
    assert within_cent(marked_book(982.04, 1.5), 983.54)
    assert not within_cent(marked_book(982.04, 1.5), 1000 + 2 * -17.96 + 1.5)


@pytest.mark.parametrize("read", [pnl_amount, equity_amount])
@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (Decimal("12.5"), 12.5),
        ("12.5", 12.5),
        (4, 4.0),
        (1.25, 1.25),
        (None, 0.0),
        (True, 0.0),
        (False, 0.0),
        ("nope", 0.0),
        (object(), 0.0),
    ],
)
def test_amount_accepts_decimal_and_numeric_strings(
    read: Callable[[object], float],
    raw: object,
    expected: float,
) -> None:
    assert read(raw) == expected


def test_closed_pnl_with_decimals_matches_floats() -> None:
    decimals = closed_pnl(
        "short",
        Decimal("100"),
        Decimal("90"),
        Decimal("2"),
        Decimal("1"),
        Decimal("0.5"),
    )
    floats = closed_pnl("short", 100.0, 90.0, 2.0, 1.0, 0.5)
    assert decimals == floats


def test_marked_book_matches_gated_realised_plus_open_marks(tmp_path: Path) -> None:
    store = Store(tmp_path / "marks.sqlite3")
    strategy = store.add(
        Strategy(
            name="tsmom_4h",
            version="1",
            asset_class="crypto",
            params={"hold_hours": 24},
            params_hash="x",
            status="shadow",
            weight=1.0,
        )
    )
    closed = _signal(store, strategy.id or 0, "short")
    store.add(
        TradePlan(
            signal_id=closed.id or 0,
            market="BTC",
            side="short",
            entry_px=100.0,
            stop_px=110.0,
            target_px=90.0,
            size=1.0,
            created_at=OPENED,
        )
    )
    store.add(
        ShadowTrade(
            signal_id=closed.id or 0,
            source="shadow",
            book="gated",
            entry_px=100.0,
            exit_px=100.0,
            fees=10.0,
            funding=0.0,
            realised_r=-1.0,
            hold_seconds=3600,
            exit_reason="stop",
        )
    )
    store.add(
        ShadowTrade(
            signal_id=closed.id or 0,
            source="shadow",
            book="ungated",
            entry_px=100.0,
            exit_px=100.0,
            fees=10.0,
            funding=0.0,
            realised_r=-1.0,
            hold_seconds=3600,
            exit_reason="stop",
        )
    )
    opened = _signal(store, strategy.id or 0, "short")
    store.add(
        TradePlan(
            signal_id=opened.id or 0,
            market="BTC",
            side="short",
            entry_px=100.0,
            stop_px=110.0,
            target_px=90.0,
            size=2.0,
            created_at=OPENED,
        )
    )
    store.add(
        ShadowTrade(
            signal_id=opened.id or 0,
            source="shadow",
            book="gated",
            entry_px=100.0,
            fees=0.09,
            funding=0.0,
        )
    )
    store.add(Equity(ts=NOW, shadow_equity=990.0))
    store.add(PricePrint(ts=NOW - timedelta(seconds=30), market="BTC", mid=97.0))
    view = read_marks(store, NOW)
    realised = -10.0
    mark = 6.0
    assert view["marked_equity_usdc"] == pytest.approx(990.0 + mark)
    assert within_cent(
        float(view["marked_equity_usdc"]),
        marked_book(START_USDC + realised, mark),
    )
    store.close()


def test_rebuild_is_idempotent_and_dry_run_writes_nothing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    db = tmp_path / "book.sqlite3"
    store = _closed_book(db)
    before, closes = load_sqlite(store)
    updated = recompute(before, closes)
    assert updated[-1].shadow_equity == pytest.approx(982.04)
    assert updated[0].shadow_equity == pytest.approx(1000.0)
    again = recompute(updated, closes)
    assert [item.shadow_equity for item in again] == [item.shadow_equity for item in updated]
    report = report_for("sqlite", before, updated, closes)
    assert "before=800.00" in format_report(report, dry_run=True)
    assert "after=982.04" in format_report(report, dry_run=True)
    assert apply_sqlite(store, updated, dry_run=True) is None
    assert store.latest_equity() == 800.0
    store.close()

    monkeypatch.delenv("HL_DATABASE_URL", raising=False)
    assert main(["--dry-run", "--db", str(db)]) == 0
    dry = capsys.readouterr().out
    assert "dry_run=true" in dry
    assert "after=982.04" in dry
    assert "neon=skipped" in dry
    assert not list(tmp_path.glob("*.bak-20261206"))
    with Store(db) as untouched:
        assert untouched.latest_equity() == 800.0

    assert main(["--db", str(db)]) == 0
    real = capsys.readouterr().out
    assert "dry_run=false" in real
    assert "sqlite_backup=" in real
    backup = Path(str(db) + ".bak-20261206")
    assert backup.is_file()
    saved = backup.read_bytes()
    with Store(db) as rebuilt:
        assert rebuilt.latest_equity() == pytest.approx(982.04)
        ticks, closes = load_sqlite(rebuilt)
        assert recompute(ticks, closes)[-1].shadow_equity == pytest.approx(982.04)
    assert main(["--db", str(db)]) == 0
    assert backup.read_bytes() == saved
    assert "secret" not in capsys.readouterr().out


def test_neon_backup_is_created_once_and_errors_are_redacted(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    conn = _Neon()
    updates = [EquityTick(1, NOW, 982.04)]
    assert apply_neon(conn, updates, dry_run=True) == "skipped"
    assert conn.committed is False
    assert not any(NEON_BACKUP in sql for sql, _params in conn.calls)
    state = apply_neon(conn, updates, dry_run=False)
    assert state == "created"
    assert any(sql.startswith(f"CREATE TABLE hl.{NEON_BACKUP}") for sql, _params in conn.calls)
    assert conn.committed is True
    state_again = apply_neon(conn, updates, dry_run=False)
    assert state_again == "kept"
    creates = [sql for sql, _params in conn.calls if sql.startswith("CREATE TABLE")]
    assert len(creates) == 1

    db = tmp_path / "redact.sqlite3"
    _closed_book(db).close()
    monkeypatch.setenv("HL_DATABASE_URL", "postgres://role:secret@db.example/regime")

    def explode(url: str) -> object:
        raise RuntimeError(url)

    monkeypatch.setattr("pb_engine.rebuild_equity._connect", explode)
    assert main(["--db", str(db)]) == 1
    err = capsys.readouterr().err
    assert "secret" not in err
    assert "redacted" in err


def test_decimal_neon_dry_run_matches_the_float_book(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    db = tmp_path / "decimal.sqlite3"
    store = _fee_book(db)
    float_ticks, float_closes = load_sqlite(store)
    float_book = recompute(float_ticks, float_closes)
    store.close()

    conn = _DecimalNeon()
    monkeypatch.setenv("HL_DATABASE_URL", "postgres://role:secret@db.example/regime")
    monkeypatch.setattr("pb_engine.rebuild_equity._connect", lambda _url: conn)
    decimal_ticks, decimal_closes = load_neon(conn)
    decimal_book = recompute(decimal_ticks, decimal_closes)
    assert [tick.shadow_equity for tick in decimal_book] == [
        tick.shadow_equity for tick in float_book
    ]
    assert decimal_book[-1].shadow_equity == 978.5

    assert main(["--dry-run", "--db", str(db)]) == 0
    out = capsys.readouterr().out
    assert "sqlite before=800.00 after=978.50" in out
    assert "neon before=800.00 after=978.50" in out
    assert "realised_book=978.50" in out
    assert "dry_run=true" in out
    assert conn.committed is False
    assert "secret" not in out
    assert not list(tmp_path.glob("*.bak-20261206"))
    with Store(db) as fresh:
        assert fresh.latest_equity() == 800.0


def test_sqlite_backup_is_kept(tmp_path: Path) -> None:
    db = tmp_path / "keep.sqlite3"
    db.write_bytes(b"original")
    first = backup_sqlite(str(db))
    db.write_bytes(b"changed")
    second = backup_sqlite(str(db))
    assert first == second
    assert Path(str(first)).read_bytes() == b"original"


def _open_pair(path: Path) -> Store:
    store = Store(path)
    strategy = store.add(
        Strategy(
            name="tsmom_4h",
            version="1",
            asset_class="crypto",
            params={"hold_hours": 24},
            params_hash="x",
            status="shadow",
            weight=1.0,
        )
    )
    signal = _signal(store, strategy.id or 0, "short")
    store.add(
        TradePlan(
            signal_id=signal.id or 0,
            market="BTC",
            side="short",
            entry_px=100.0,
            stop_px=110.0,
            target_px=90.0,
            size=2.0,
            created_at=OPENED,
        )
    )
    for book in ("gated", "ungated"):
        store.add(
            ShadowTrade(
                signal_id=signal.id or 0,
                source="shadow",
                book=book,
                entry_px=100.0,
                fees=0.09,
                funding=0.0,
            )
        )
    return store


def _fee_book(path: Path) -> Store:
    """One gated short whose fee and funding are not zero."""

    store = Store(path)
    strategy = store.add(
        Strategy(
            name="tsmom_4h",
            version="1",
            asset_class="crypto",
            params={"hold_hours": 24},
            params_hash="x",
            status="shadow",
            weight=1.0,
        )
    )
    signal = _signal(store, strategy.id or 0, "short")
    store.add(
        TradePlan(
            signal_id=signal.id or 0,
            market="BTC",
            side="short",
            entry_px=100.0,
            stop_px=110.0,
            target_px=90.0,
            size=2.0,
            created_at=OPENED,
        )
    )
    store.add(
        ShadowTrade(
            signal_id=signal.id or 0,
            source="shadow",
            book="gated",
            entry_px=100.0,
            exit_px=110.0,
            fees=1.0,
            funding=0.5,
            realised_r=-1.0,
            hold_seconds=3600,
            exit_reason="stop",
        )
    )
    store.add(Equity(ts=OPENED, shadow_equity=900.0))
    store.add(Equity(ts=OPENED + timedelta(hours=2), shadow_equity=800.0))
    return store


def _closed_book(path: Path) -> Store:
    store = Store(path)
    strategy = store.add(
        Strategy(
            name="tsmom_4h",
            version="1",
            asset_class="crypto",
            params={"hold_hours": 24},
            params_hash="x",
            status="shadow",
            weight=1.0,
        )
    )
    signal = _signal(store, strategy.id or 0, "short")
    store.add(
        TradePlan(
            signal_id=signal.id or 0,
            market="BTC",
            side="short",
            entry_px=100.0,
            stop_px=110.0,
            target_px=90.0,
            size=1.796,
            created_at=OPENED,
        )
    )
    for book in ("gated", "ungated"):
        store.add(
            ShadowTrade(
                signal_id=signal.id or 0,
                source="shadow",
                book=book,
                entry_px=100.0,
                exit_px=110.0,
                fees=0.0,
                funding=0.0,
                realised_r=-1.0,
                hold_seconds=3600,
                exit_reason="stop",
            )
        )
    store.add(Equity(ts=OPENED, shadow_equity=900.0))
    store.add(Equity(ts=OPENED + timedelta(hours=2), shadow_equity=800.0))
    return store


def _signal(store: Store, strategy_id: int, side: str) -> Signal:
    return store.add(
        Signal(
            ts=OPENED,
            strategy_id=strategy_id,
            market="BTC",
            side=side,
            entry_px=100.0,
            stop_px=110.0,
            target_px=90.0,
            pred_edge_r=0.2,
            pred_win_prob=0.5,
            pred_fee_bps=4.5,
            pred_slippage_bps=1.0,
            pred_funding_bps=0.0,
            edge_lcb_r=0.1,
            weight=1.0,
            decision="trade",
            features={},
        )
    )


def _stop_tape() -> Tape:
    bar = OPENED + timedelta(hours=1)
    millis = int(bar.timestamp() * 1000)
    return Tape(
        captured_at=NOW,
        dex_index={},
        meta=(),
        ctxs=(),
        mids={"BTC": 110.0},
        books=(),
        candles=(
            Candle("BTC", "1h", millis, millis + 3_600_000, 100.0, 112.0, 99.0, 111.0, 1.0, 1),
        ),
        funding=(),
    )


class _DecimalNeon:
    """Rows shaped like Neon: NUMERIC columns come back as Decimal."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[object, ...]]] = []
        self.committed = False
        self.rolled = False
        self._sql = ""

    def execute(self, sql: str, params: tuple[object, ...] = ()) -> _DecimalNeon:
        self.calls.append((sql, params))
        self._sql = sql
        return self

    @property
    def description(self) -> list[tuple[str]]:
        if "hl_shadow_trade" in self._sql:
            return [
                ("side",),
                ("entry_px",),
                ("exit_px",),
                ("fees",),
                ("funding",),
                ("entry_ts",),
                ("hold_seconds",),
                ("size",),
            ]
        return [("id",), ("ts",), ("shadow_equity",)]

    def fetchall(self) -> list[tuple[object, ...]]:
        if "hl_shadow_trade" in self._sql:
            return [
                (
                    "short",
                    Decimal("100"),
                    Decimal("110"),
                    Decimal("1"),
                    Decimal("0.5"),
                    OPENED,
                    3600,
                    Decimal("2"),
                )
            ]
        return [
            (1, OPENED, Decimal("900")),
            (2, OPENED + timedelta(hours=2), Decimal("800")),
        ]

    def commit(self) -> None:
        self.committed = True

    def rollback(self) -> None:
        self.rolled = True

    def close(self) -> None:
        return None


class _Neon:
    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[object, ...]]] = []
        self.committed = False
        self.rolled = False

    def execute(self, sql: str, params: tuple[object, ...] = ()) -> _Neon:
        self.calls.append((sql, params))
        named = "information_schema.tables" in sql and NEON_BACKUP in params
        self._one = ("yes",) if named and self.committed else None
        return self

    def fetchone(self) -> tuple[object, ...] | None:
        return self._one

    def commit(self) -> None:
        self.committed = True

    def rollback(self) -> None:
        self.rolled = True

    def close(self) -> None:
        return None

