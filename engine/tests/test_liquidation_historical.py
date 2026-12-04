"""Historical liquidation tests with real Binance kline data.

Tests position sizing, liquidation distance, stop fills, and circuit breakers
against actual crash scenarios.
"""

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


def test_btc_march_2020_black_thursday():
    """
    BTC March 12, 2020 — Black Thursday crash from $7,934 → $5,000 low.
    
    Source: data.binance.vision/data/spot/daily/klines/BTCUSDT/1h/BTCUSDT-1h-2020-03-12.zip
    SHA256: 51d64c554a4834f5f9f5e0f512f8d6a8d162821baef632286c98486c6523f076
    
    Setup:
      Equity: $10,000
      Signal confidence: 0.8 → 80% weight
      Entry: $7,934 (candle 00:00 open)
      Stop distance: 5% = $396.70 → stop at $7,537.30
      Risk: $10,000 × 0.005 × 0.8 = $40
      Notional: $40 / 0.05 = $800
      Position size: $800 / $7,934 = 0.1008 BTC
      Leverage: $800 / $10,000 = 0.08× (well under 2×)
      
    Cross margin liquidation (maxLev=50):
      account_value = $10,000
      position_notional = $800
      l = 1/100 = 0.01
      maintenance_margin = $800 × 0.01 = $8
      margin_available = $10,000 - $8 = $9,992
      liq_price = $7,934 - 1 × $9,992 / 0.1008 / 0.99
                = $7,934 - $100,323
                = cannot liquidate (liq below zero)
      
    Stop buffer check:
      With such low leverage (0.08×), liquidation is not a constraint.
      Stop at $7,537 is safe.
      
    Actual price action:
      01:00: L=$7,685 (stop not hit)
      02:00: L=$7,558 (stop not hit)
      03:00: L=$7,340 (stop not hit)
      04:00: L=$5,555.56 (gap through stop!)
      05:00: L=$5,000 (continued crash)
      
    Fill model (spec §5.4):
      Stop at $7,537.30, but 04:00 opens at $7,467.17 (below stop).
      Gap scenario: fill at open $7,467.17.
      
    Realized loss:
      Entry: $7,934 × 0.1008 = $800
      Exit: $7,467.17 × 0.1008 = $752.69
      Loss: $800 - $752.69 = $47.31
      Loss %: $47.31 / $10,000 = 0.47% (under 2% daily limit)
      
    Circuit breakers:
      Daily loss: 0.47% < 2% ✗ not tripped
      Drawdown kill: 0.47% < 10% ✗ not tripped
    """
    data_path = FIXTURES / "btc_2020_03_12.csv"
    rows = [line for line in data_path.read_text().split("\n") if line and not line.startswith("#")]
    candles = [parse_kline(row) for row in rows]
    
    # Setup
    equity = 10000.0
    confidence = 0.8
    weight = confidence_weight(confidence, gate_accept_threshold=0.5)
    assert weight == 0.8
    
    entry_price = candles[0]["open"]  # $7,934.58
    assert entry_price == pytest.approx(7934.58, rel=1e-6)
    
    stop_distance_pct = 0.05
    stop_price = entry_price * (1 - stop_distance_pct)
    assert stop_price == pytest.approx(7537.85, rel=1e-4)
    
    risk_per_trade = get_value("RISK_PER_TRADE")
    risk_budget = equity * risk_per_trade * weight
    assert risk_budget == pytest.approx(40.0, rel=1e-6)
    
    notional = risk_budget / stop_distance_pct
    assert notional == pytest.approx(800.0, rel=1e-6)
    
    position_size = notional / entry_price
    assert position_size == pytest.approx(0.1008, rel=1e-3)
    
    leverage = notional / equity
    assert leverage == pytest.approx(0.08, rel=1e-6)
    assert leverage < 2.0  # Well under cap
    
    # Liquidation check (cross margin)
    max_leverage = 50
    l = 1.0 / (2.0 * max_leverage)
    maintenance_margin = notional * l
    assert maintenance_margin == pytest.approx(8.0, rel=1e-6)
    
    margin_available = equity - maintenance_margin
    liq_price = calculate_liquidation_price_cross(
        side="long",
        entry_price=entry_price,
        position_size=position_size,
        account_value=equity,
        total_maintenance_margin=maintenance_margin,
        max_leverage=max_leverage,
        as_of=T0,
    )
    # At 0.08× leverage, liquidation price is far below entry (nearly impossible)
    assert liq_price < 0  # Cannot liquidate
    
    # Stop buffer check passes (liquidation not a constraint)
    result = check_stop_inside_liquidation(
        side="long",
        stop_price=stop_price,
        liquidation_price=max(liq_price, 0),  # Treat negative as zero
        now=T0,
    )
    assert result.accepted is True
    
    # Actual fill: gap through stop at candle[4] open
    gap_candle = candles[4]
    assert gap_candle["open"] == pytest.approx(7467.17, rel=1e-6)
    assert gap_candle["low"] == pytest.approx(5555.56, rel=1e-6)
    
    fill_price = gap_candle["open"]  # Spec §5.4: gap fill at next candle open
    assert fill_price < stop_price  # Confirmed gap
    
    exit_notional = fill_price * position_size
    loss_usd = notional - exit_notional
    assert loss_usd == pytest.approx(47.0, rel=0.05)  # ~$47
    
    loss_pct = loss_usd / equity
    assert loss_pct == pytest.approx(0.0047, rel=1e-2)  # 0.47%
    
    # Circuit breakers not tripped
    assert loss_pct < get_value("DAILY_LOSS_STOP")  # < 2%
    assert loss_pct < get_value("DRAWDOWN_KILL")  # < 10%


def test_btc_may_2022_luna_collapse():
    """
    BTC May 9, 2022 — LUNA/UST collapse, BTC $35,000 → $30,000.
    
    Source: BTCUSDT-1h-2022-05-09.zip
    
    Lower volatility than March 2020, clean stop fill expected.
    """
    # TODO: Implement with real 2022-05-09 data
    pytest.skip("TODO: implement LUNA collapse test")


def test_btc_nov_2022_ftx_collapse():
    """
    BTC Nov 8, 2022 — FTX collapse, BTC $20,500 → $17,500.
    
    Source: BTCUSDT-1h-2022-11-08.zip
    """
    pytest.skip("TODO: implement FTX collapse test")


def test_btc_aug_2024_yen_carry_unwind():
    """
    BTC Aug 5, 2024 — Yen carry trade unwind, BTC $62,000 → $49,000.
    
    Source: BTCUSDT-1h-2024-08-05.zip
    """
    pytest.skip("TODO: implement yen carry test")
