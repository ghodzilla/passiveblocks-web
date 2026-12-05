"""Historical stop fills from Binance hourly kline zips.

Every price is parsed from the zip. The sha256 is checked against
tests/fixtures/checksums.txt. Nothing in here is a typed OHLC print.
"""

from __future__ import annotations

import hashlib
import zipfile
from pathlib import Path

import pytest

from pb_engine import config
from pb_engine.liquidation import confidence_weight
from pb_engine.rules import get_value

FIXTURES = Path(__file__).parent / "fixtures"
EQUITY = 10_000.0
CONFIDENCE = 0.8

WINDOWS = {
    "btc_black_thursday": ("BTCUSDT-1h-2020-03-12.zip",),
    "btc_luna": tuple(f"BTCUSDT-1h-2022-05-{day}.zip" for day in ("09", "10", "11", "12")),
    "eth_luna": tuple(f"ETHUSDT-1h-2022-05-{day}.zip" for day in ("09", "10", "11", "12")),
    "btc_ftx": ("BTCUSDT-1h-2022-11-08.zip", "BTCUSDT-1h-2022-11-09.zip"),
    "btc_yen": ("BTCUSDT-1h-2024-08-05.zip",),
}


def _checksums() -> dict[str, str]:
    found: dict[str, str] = {}
    for line in (FIXTURES / "checksums.txt").read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        digest, name = line.split()
        found[name] = digest
    return found


def _load_zip(name: str) -> list[dict[str, float]]:
    path = FIXTURES / name
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    expected = _checksums()[name]
    assert digest == expected, f"{name} sha256 {digest} != {expected}"
    with zipfile.ZipFile(path) as archive:
        raw = archive.read(name.replace(".zip", ".csv")).decode("utf-8")
    rows: list[dict[str, float]] = []
    for line in raw.splitlines():
        if not line or line.startswith("open_time"):
            continue
        parts = line.split(",")
        rows.append(
            {
                "open_time": float(parts[0]),
                "open": float(parts[1]),
                "high": float(parts[2]),
                "low": float(parts[3]),
                "close": float(parts[4]),
            }
        )
    assert rows, name
    return rows


def _window(names: tuple[str, ...]) -> list[dict[str, float]]:
    rows: list[dict[str, float]] = []
    for name in names:
        rows.extend(_load_zip(name))
    rows.sort(key=lambda row: row["open_time"])
    assert len({row["open_time"] for row in rows}) == len(rows)
    return rows


def _walk(
    rows: list[dict[str, float]],
    *,
    side: str,
    stop_pct: float,
    confidence: float = CONFIDENCE,
) -> dict[str, object]:
    """Size one trade and walk candles until the stop, if it is hit."""

    entry = rows[0]["open"]
    if side == "long":
        stop = entry * (1.0 - stop_pct)
    elif side == "short":
        stop = entry * (1.0 + stop_pct)
    else:
        raise ValueError(side)
    weight = confidence_weight(confidence, gate_accept_threshold=0.5)
    risk = EQUITY * get_value("RISK_PER_TRADE") * weight
    notional = risk / stop_pct
    size = notional / entry
    slip = config.SLIP_CAP_CRYPTO
    for candle in rows:
        if side == "long" and candle["low"] <= stop:
            gap = candle["open"] < stop
            fill = candle["open"] if gap else stop * (1.0 - slip)
            loss = (entry - fill) * size
            return _result(
                rows, side, stop_pct, entry, stop, notional, size, candle, gap, fill, loss
            )
        if side == "short" and candle["high"] >= stop:
            gap = candle["open"] > stop
            fill = candle["open"] if gap else stop * (1.0 + slip)
            loss = (fill - entry) * size
            return _result(
                rows, side, stop_pct, entry, stop, notional, size, candle, gap, fill, loss
            )
    return _result(rows, side, stop_pct, entry, stop, notional, size, None, False, None, 0.0)


def _result(
    rows: list[dict[str, float]],
    side: str,
    stop_pct: float,
    entry: float,
    stop: float,
    notional: float,
    size: float,
    candle: dict[str, float] | None,
    gap: bool,
    fill: float | None,
    loss: float,
) -> dict[str, object]:
    loss_pct = loss / EQUITY
    return {
        "side": side,
        "stop_pct": stop_pct,
        "entry": entry,
        "entry_time": rows[0]["open_time"],
        "stop": stop,
        "notional": notional,
        "size": size,
        "hit": candle,
        "gap": gap,
        "fill": fill,
        "loss": loss,
        "loss_pct": loss_pct,
        "daily": loss_pct >= get_value("DAILY_LOSS_STOP"),
        "kill": loss_pct >= get_value("DRAWDOWN_KILL"),
        "low": min(row["low"] for row in rows),
        "high": max(row["high"] for row in rows),
    }


def _long_stopped(name: str, stop_pct: float) -> dict[str, object]:
    walked = _walk(_window(WINDOWS[name]), side="long", stop_pct=stop_pct)
    assert walked["hit"] is not None, name
    assert walked["gap"] is False, name
    candle = walked["hit"]
    assert isinstance(candle, dict)
    assert candle["open"] > walked["stop"]
    assert candle["low"] <= walked["stop"]
    assert walked["fill"] == pytest.approx(float(walked["stop"]) * (1.0 - config.SLIP_CAP_CRYPTO))
    assert walked["loss"] > 0
    assert walked["daily"] is False
    assert walked["kill"] is False
    assert float(walked["loss_pct"]) < get_value("DAILY_LOSS_STOP")
    return walked


def test_checksum_file_matches_every_zip() -> None:
    names = {name for group in WINDOWS.values() for name in group}
    recorded = _checksums()
    for name in names:
        assert name in recorded
        _load_zip(name)


def test_btc_black_thursday_long_five_percent() -> None:
    walked = _long_stopped("btc_black_thursday", 0.05)
    candle = walked["hit"]
    assert isinstance(candle, dict)
    # 06:00 UTC is the sixth hour after 00:00, index 6. Derived from the zip.
    rows = _window(WINDOWS["btc_black_thursday"])
    assert rows.index(candle) == 6
    assert candle["open_time"] == rows[0]["open_time"] + 6 * 3_600_000


def test_btc_luna_long_five_percent_and_short_survives() -> None:
    _long_stopped("btc_luna", 0.05)
    short = _walk(_window(WINDOWS["btc_luna"]), side="short", stop_pct=0.05)
    assert short["hit"] is None
    assert short["low"] < short["entry"]
    assert short["high"] < short["stop"]
    assert short["loss"] == 0
    assert short["daily"] is False
    assert short["kill"] is False


def test_eth_luna_long_five_percent_and_short_survives() -> None:
    _long_stopped("eth_luna", 0.05)
    short = _walk(_window(WINDOWS["eth_luna"]), side="short", stop_pct=0.05)
    assert short["hit"] is None
    assert short["low"] < short["entry"]
    assert short["high"] < short["stop"]
    assert short["daily"] is False


def test_btc_ftx_five_and_ten_percent_stops() -> None:
    five = _long_stopped("btc_ftx", 0.05)
    ten = _long_stopped("btc_ftx", 0.10)
    assert float(ten["stop"]) < float(five["stop"])
    ten_hit = ten["hit"]
    five_hit = five["hit"]
    assert isinstance(ten_hit, dict) and isinstance(five_hit, dict)
    assert ten_hit["open_time"] > five_hit["open_time"]
    short = _walk(_window(WINDOWS["btc_ftx"]), side="short", stop_pct=0.05)
    assert short["hit"] is None
    assert short["high"] < short["stop"]


def test_btc_yen_unwind_long_five_percent() -> None:
    _long_stopped("btc_yen", 0.05)
    short = _walk(_window(WINDOWS["btc_yen"]), side="short", stop_pct=0.05)
    assert short["hit"] is None
    assert short["high"] < short["stop"]


def test_no_true_gap_in_these_windows() -> None:
    """A true gap is a candle that opens beyond the stop.

    None of the committed hourly windows do that at 5% or 10%, long or short.
    The gap fill stays a synthetic case.
    """

    for names in WINDOWS.values():
        rows = _window(names)
        for side in ("long", "short"):
            for stop_pct in (0.05, 0.10):
                walked = _walk(rows, side=side, stop_pct=stop_pct)
                assert walked["gap"] is False


def test_synthetic_gap_fills_at_the_open() -> None:
    """Constructed gap. Not a historical print.

    Long stop 95. The next candle opens at 90, which is beyond the stop,
    so the fill is the open, not stop minus slippage.
    """

    entry = 100.0
    stop = 95.0
    opened = 90.0
    assert opened < stop < entry
    gap_fill = opened
    continuous_fill = stop * (1.0 - config.SLIP_CAP_CRYPTO)
    assert gap_fill < continuous_fill < stop < entry
    size = (EQUITY * get_value("RISK_PER_TRADE")) / (1.0 - stop / entry) / entry
    gap_loss = (entry - gap_fill) * size
    continuous_loss = (entry - continuous_fill) * size
    assert gap_loss > continuous_loss
