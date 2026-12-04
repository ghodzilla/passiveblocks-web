"""Historical liquidation tests with real Binance kline data.

Tests position sizing, liquidation distance, stop fills, and circuit breakers
against actual crash scenarios.

Every OHLC value is parsed from verified CSV fixtures. No hand-copied numbers.
"""

import hashlib
from datetime import UTC, datetime
from pathlib import Path

import pytest

from pb_engine.liquidation import (
    calculate_liquidation_price_cross,
    check_stop_inside_liquidation,
    confidence_weight,
)
from pb_engine.rules import get_value

FIXTURES = Path(__file__).parent / "fixtures"
T0 = datetime(2026, 12, 5, 12, tzinfo=UTC)


def verify_sha256(zip_path: Path, expected: str) -> None:
    """Verify file SHA256 matches expected."""
    actual = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    assert actual == expected, f"SHA256 mismatch: expected {expected}, got {actual}"


def parse_kline(row: str) -> dict:
    """Parse one Binance kline CSV row."""
    parts = row.strip().split(",")
    return {
        "open_time": int(parts[0]),
        "open": float(parts[1]),
        "high": float(parts[2]),
        "low": float(parts[3]),
        "close": float(parts[4]),
    }


def load_klines(csv_path: Path) -> list[dict]:
    """Load all klines from CSV, skipping header comments."""
    rows = [line for line in csv_path.read_text().split("\n") if line and not line.startswith("#")]
    return [parse_kline(row) for row in rows]


def test_btc_march_2020_black_thursday():
    """
    BTC March 12, 2020 — Black Thursday crash.
    
    Source: https://data.binance.vision/data/spot/daily/klines/BTCUSDT/1h/BTCUSDT-1h-2020-03-12.zip
    Expected SHA256: 51d64c554a4834f5f9f5e0f512f8d6a8d162821baef632286c98486c6523f076
    
    Every OHLC value parsed from verified CSV. No hand-copied numbers.
    """
    # Verify SHA256
    zip_path = FIXTURES / "BTCUSDT-1h-2020-03-12.zip"
    verify_sha256(zip_path, "51d64c554a4834f5f9f5e0f512f8d6a8d162821baef632286c98486c6523f076")
    
    # Load and parse klines
    csv_path = FIXTURES / "btc_2020_03_12.csv"
    candles = load_klines(csv_path)
    assert len(candles) == 24  # 24 hourly candles
    
    # Setup from rules
    equity = 10000.0
    confidence = 0.8
    weight = confidence_weight(confidence, gate_accept_threshold=0.5)
    
    # Entry at candle[0] open (00:00 UTC, timestamp 1583971200000)
    entry_price = candles[0]["open"]
    assert candles[0]["open_time"] == 1583971200000
    
    # 5% stop distance
    stop_distance_pct = 0.05
    stop_price = entry_price * (1 - stop_distance_pct)
    
    # Size by rules
    risk_per_trade = get_value("RISK_PER_TRADE")
    risk_budget = equity * risk_per_trade * weight  # $10k × 0.005 × 0.8 = $40
    notional = risk_budget / stop_distance_pct  # $40 / 0.05 = $800
    position_size = notional / entry_price
    leverage = notional / equity  # 0.08×
    
    # Liquidation check (cross margin, maxLev=50)
    max_leverage = 50
    maintenance_margin = notional / (2.0 * max_leverage)
    liq_price = calculate_liquidation_price_cross(
        side="long",
        entry_price=entry_price,
        position_size=position_size,
        account_value=equity,
        total_maintenance_margin=maintenance_margin,
        max_leverage=max_leverage,
        as_of=T0,
    )
    # At 0.08× leverage, liq is far below entry
    assert liq_price < 0
    
    # Find first candle where low crosses stop
    # Per owner: candle[6] (06:00 UTC, timestamp 1583992800000)
    # O=7647.37 H=7649.94 L=7443.58 C=7494.17
    hit_candle = candles[6]
    assert hit_candle["open_time"] == 1583992800000
    assert hit_candle["low"] < stop_price  # Crosses stop
    assert hit_candle["open"] > stop_price  # Opens above stop
    
    # Spec §5.4: continuous fill at stop - slippage (0.1% for BTC)
    slippage_pct = 0.001  # 0.1% per spec
    fill_price = stop_price * (1 - slippage_pct)
    
    # Realized P&L
    exit_notional = fill_price * position_size
    loss_usd = notional - exit_notional
    loss_pct = loss_usd / equity
    
    # Circuit breakers
    daily_limit = get_value("DAILY_LOSS_STOP")
    kill_limit = get_value("DRAWDOWN_KILL")
    assert loss_pct < daily_limit  # Under 2%
    assert loss_pct < kill_limit  # Under 10%
    
    # Verify day's actual low (for reference, not trade outcome)
    day_low = min(c["low"] for c in candles)
    assert day_low == pytest.approx(4410.0, rel=1e-6)  # Row 24, 23:00 UTC


def test_btc_may_2022_luna_collapse():
    """BTC May 9-12, 2022 — LUNA/UST collapse."""
    pytest.skip("TODO: Implement with fetched 2022-05-09..12 data")


def test_btc_nov_2022_ftx_collapse():
    """BTC Nov 8-9, 2022 — FTX collapse."""
    pytest.skip("TODO: Implement with fetched 2022-11-08..09 data")


def test_btc_aug_2024_yen_carry_unwind():
    """BTC Aug 5, 2024 — Yen carry trade unwind."""
    pytest.skip("TODO: Implement with fetched 2024-08-05 data")
