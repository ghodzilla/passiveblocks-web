"""Mark-to-market maths, the Sydney day, and the price tape."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from pb_engine.marks import (
    change_24h,
    price_is_stale,
    read_marks,
    return_pct,
    sparkline,
    unrealised,
)
from pb_engine.models import Equity, PricePrint, ShadowTrade, Signal, Strategy, TradePlan
from pb_engine.store import Store

NOW = datetime(2026, 11, 30, 18, 48, tzinfo=UTC)


def test_unrealised_uses_side_size_entry_and_mid() -> None:
    assert unrealised("long", 100.0, 2.0, 101.5) == 3.0
    assert unrealised("short", 100.0, 2.0, 97.0) == 6.0
    assert unrealised("short", 100.0, 2.0, 104.0) == -8.0
    assert return_pct("short", 100.0, 97.0) == 0.03
    assert unrealised("long", 0.0, 2.0, 10.0) == 0.0


def test_a_price_older_than_two_minutes_is_stale_and_not_replaced() -> None:
    fresh = NOW - timedelta(seconds=90)
    old = NOW - timedelta(minutes=3)
    assert price_is_stale(fresh, NOW) is False
    assert price_is_stale(old, NOW) is True
    view = read_marks(_book(old_mid_at=old, mid=97.0), NOW)
    row = view["positions"][0]
    assert row["stale"] is True
    assert row["mid"] == 97.0
    assert row["unrealised_usdc"] is None
    assert view["today_complete"] is False
    assert view["marked_equity_usdc"] is None
    assert view["today_usdc"] == 0.0


def test_today_pnl_uses_sydney_midnight_and_a_fresh_mid() -> None:
    view = read_marks(_book(old_mid_at=NOW - timedelta(seconds=30), mid=97.0), NOW)
    assert view["today_complete"] is True
    assert view["realized_today_usdc"] == 0.0
    assert view["unrealised_usdc"] == 6.0
    assert view["today_usdc"] == 6.0
    assert view["today_pct"] == 0.006
    assert view["marked_equity_usdc"] == 1006.0
    assert view["since_start_usdc"] == 6.0
    price = next(item for item in view["prices"] if item["market"] == "BTC")
    assert price["stale"] is False
    assert price["history"] == "building"
    assert price["change_24h"] is None
    assert price["spark"] == []


def test_change_and_spark_wait_for_a_full_day() -> None:
    start = NOW - timedelta(hours=24, minutes=5)
    points = [(start + timedelta(minutes=30 * step), 100.0 + step) for step in range(50)]
    assert change_24h(points[:3], NOW) is None
    assert sparkline(points[:3], NOW) is None
    move = change_24h(points, NOW)
    assert move is not None and move > 0
    spark = sparkline(points, NOW)
    assert spark is not None and len(spark) >= 2
    assert spark[-1] >= spark[0]


def test_tape_keeps_one_row_per_minute_and_drops_old_rows(tmp_path: Path) -> None:
    store = Store(tmp_path / "tape.sqlite3")
    first = store.record_mids({"BTC": 100.0, "ETH": 10.0, "SOL": 1.0, "DOGE": 0.1}, NOW)
    again = store.record_mids({"BTC": 101.0, "ETH": 10.0, "SOL": 1.0}, NOW)
    later = store.record_mids(
        {"BTC": 102.0, "ETH": 11.0, "SOL": 1.1},
        NOW + timedelta(minutes=1),
    )
    assert (first, again, later) == (3, 0, 3)
    store.add(PricePrint(ts=NOW - timedelta(days=9), market="BTC", mid=1.0))
    removed = store.prune_prices(NOW)
    assert removed == 1
    rows = store.read("SELECT market, mid FROM hl_price WHERE market = 'BTC' ORDER BY ts")
    assert [row["mid"] for row in rows] == [100.0, 102.0]
    store.close()


def test_mirror_skips_a_missing_price_table_and_batches_when_it_exists(tmp_path: Path) -> None:
    from pb_engine.neon_sync import mirror

    store = Store(tmp_path / "mirror.sqlite3")
    store.record_mids({"BTC": 100.0, "ETH": 10.0, "SOL": 1.0}, NOW)
    store.add(Equity(ts=NOW, shadow_equity=1000.0))
    url = "postgresql://role:secret@example.invalid/regime"
    missing = _Sink()
    mirror(store, url, connect=lambda _url: missing)
    assert [sql for sql in missing.sql if "hl.hl_price" in sql] == []
    assert any("hl.hl_equity" in sql for sql in missing.sql)
    assert all("secret" not in sql for sql in missing.sql)

    present = _Sink(price_table=True)
    mirror(store, url, connect=lambda _url: present)
    prices = [sql for sql in present.sql if "INSERT INTO hl.hl_price" in sql]
    assert len(prices) == 1
    assert prices[0].count("(%s, %s, %s)") == 3
    assert all("secret" not in sql for sql in present.sql)


class _Sink:
    def __init__(self, price_table: bool = False) -> None:
        self.sql: list[str] = []
        self._rows: list[tuple[int]] = []
        self._next = 1
        self._price_table = price_table

    def execute(self, sql: str, params: object = None) -> _Sink:
        del params
        self.sql.append(sql)
        self._rows = []
        if "information_schema" in sql and self._price_table:
            self._rows = [(1,)]
            return self
        if "RETURNING" in sql:
            values = sql.split("RETURNING", 1)[0].split("VALUES", 1)[1]
            values = values.split("ON CONFLICT", 1)[0]
            for _ in range(values.count("(")):
                self._rows.append((self._next,))
                self._next += 1
        return self

    def fetchone(self) -> tuple[int] | None:
        return self._rows[0] if self._rows else None

    def fetchall(self) -> list[tuple[int]]:
        return list(self._rows)

    def commit(self) -> None:
        return None

    def rollback(self) -> None:
        return None

    def close(self) -> None:
        return None


def _book(old_mid_at: datetime, mid: float) -> Store:
    store = Store(":memory:")
    opened = datetime(2026, 11, 28, 1, 0, tzinfo=UTC)
    before = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)
    midnight_price = datetime(2026, 11, 30, 12, 59, tzinfo=UTC)
    strategy = store.add(
        Strategy(
            name="tsmom_4h",
            version="1",
            asset_class="crypto",
            params={},
            params_hash="x",
            status="shadow",
            weight=1.0,
        )
    )
    signal = store.add(
        Signal(
            ts=opened,
            strategy_id=strategy.id or 0,
            market="BTC",
            side="short",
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
    store.add(
        TradePlan(
            signal_id=signal.id or 0,
            market="BTC",
            side="short",
            entry_px=100.0,
            stop_px=110.0,
            target_px=90.0,
            size=2.0,
            created_at=opened,
        )
    )
    store.add(
        ShadowTrade(
            signal_id=signal.id or 0,
            source="shadow",
            book="gated",
            entry_px=100.0,
        )
    )
    store.add(Equity(ts=before, shadow_equity=1000.0))
    store.add(Equity(ts=NOW, shadow_equity=1000.0))
    store.record_mids({"BTC": 100.0, "ETH": 10.0, "SOL": 1.0}, midnight_price)
    bucket = old_mid_at.astimezone(UTC).replace(second=0, microsecond=0)
    store.add(PricePrint(ts=bucket, market="BTC", mid=mid))
    return store
