"""Test liquidation price calculation and stop-inside-liq check.

Uses EXACT Hyperliquid formula vs simplified shortcut.
Proves the difference with hand calculations in comments.
"""

from datetime import UTC, datetime

import pytest

from pb_engine.liquidation import (
    calculate_liquidation_price_cross,
    calculate_liquidation_price_isolated,
    calculate_liquidation_price_simplified,
    check_stop_inside_liquidation,
    confidence_weight,
)
from pb_engine.rules import get_value

T0 = datetime(2026, 12, 5, 12, tzinfo=UTC)


def test_exact_vs_simplified_liquidation_btc_2x_isolated():
    """
    BTC 2× isolated long at $100,000 with maxLev=50.
    
    NOTE: Isolated margin is NOT live mode (engine never calls updateIsolatedMargin).
    This test proves exact vs simplified difference. Live mode is cross margin.
    
    Exact formula:
      position: 1 BTC @ $100k
      isolated_margin = $50,000 (for 2× leverage: $100k / 2)
      max_leverage = 50
      MAINTENANCE_LEVERAGE = 2 × 50 = 100
      l = 1/100 = 0.01
      maintenance_margin_required = $100,000 × 0.01 = $1,000
      margin_available = $50,000 - $1,000 = $49,000
      side = +1 (long)
      denominator = 1 - 0.01 × 1 = 0.99
      liq_price = $100,000 - 1 × $49,000 / 1 / 0.99 = $100,000 - $49,494.95 = $50,505.05
    
    Simplified formula:
      liq_price = $100,000 × (1 - 1/2 + 0.01) = $100,000 × 0.51 = $51,000
    
    Difference: $51,000 - $50,505.05 = $494.95 (about 1%)
    For longs, simplified gives HIGHER liq price → MORE conservative (liquidates later).
    """
    # Exact isolated
    exact = calculate_liquidation_price_isolated(
        side="long",
        entry_price=100000,
        position_size=1.0,
        isolated_margin=50000,
        max_leverage=50,
        as_of=T0,
    )
    assert exact == pytest.approx(50505.05, rel=1e-4)
    
    # Simplified
    simplified = calculate_liquidation_price_simplified(
        side="long",
        entry_price=100000,
        leverage=2.0,
        max_leverage=50,
    )
    assert simplified == pytest.approx(51000, rel=1e-6)
    
    # For longs: simplified > exact (more conservative)
    assert simplified > exact
    diff = simplified - exact
    assert diff == pytest.approx(494.95, rel=1e-3)


def test_exact_liquidation_btc_2x_short_isolated():
    """
    BTC 2× isolated short at $100,000 with maxLev=50.
    
    Exact formula (short, side=-1):
      isolated_margin = $50,000
      l = 0.01
      maintenance_margin_required = $1,000
      margin_available = $49,000
      denominator = 1 - 0.01 × (-1) = 1.01
      liq_price = $100,000 - (-1) × $49,000 / 1 / 1.01
                = $100,000 + $48,514.85 = $148,514.85
    
    Simplified:
      liq_price = $100,000 × (1 + 1/2 - 0.01) = $149,000
    
    Difference: $149,000 - $148,514.85 = $485.15
    For shorts, simplified gives HIGHER liq price → LESS conservative (liquidates earlier).
    """
    exact = calculate_liquidation_price_isolated(
        side="short",
        entry_price=100000,
        position_size=1.0,
        isolated_margin=50000,
        max_leverage=50,
        as_of=T0,
    )
    assert exact == pytest.approx(148514.85, rel=1e-4)
    
    simplified = calculate_liquidation_price_simplified(
        side="short",
        entry_price=100000,
        leverage=2.0,
        max_leverage=50,
    )
    assert simplified == pytest.approx(149000, rel=1e-6)
    
    # For shorts: simplified > exact (less conservative)
    assert simplified > exact
    diff = simplified - exact
    assert diff == pytest.approx(485.15, rel=1e-3)


def test_stop_inside_liquidation_long_at_buffer():
    """Long: stop must be >= liq * 1.005 (0.5% buffer)."""
    liq = 50505.05
    buffer = get_value("STOP_LIQ_BUFFER")
    assert buffer == 0.005
    
    required = liq * (1 + buffer)
    assert required == pytest.approx(50757.58, rel=1e-6)
    
    # Exactly at buffer
    result = check_stop_inside_liquidation(
        side="long",
        stop_price=50757.58,
        liquidation_price=liq,
        now=T0,
    )
    assert result.accepted is True
    assert result.stop_inside_liq is True
    
    # 1 tick inside (safe)
    result = check_stop_inside_liquidation(
        side="long",
        stop_price=50758,
        liquidation_price=liq,
        now=T0,
    )
    assert result.accepted is True
    
    # 1 tick outside (reject)
    result = check_stop_inside_liquidation(
        side="long",
        stop_price=50757,
        liquidation_price=liq,
        now=T0,
    )
    assert result.accepted is False
    assert result.reason == "stop_outside_liquidation"


def test_stop_inside_liquidation_short_at_buffer():
    """Short: stop must be <= liq * 0.995."""
    liq = 148514.85
    buffer = 0.005
    
    required = liq * (1 - buffer)
    assert required == pytest.approx(147772.27, rel=1e-6)
    
    # Exactly at buffer
    result = check_stop_inside_liquidation(
        side="short",
        stop_price=147772.27,
        liquidation_price=liq,
        now=T0,
    )
    assert result.accepted is True
    
    # 1 tick inside (safe)
    result = check_stop_inside_liquidation(
        side="short",
        stop_price=147772,
        liquidation_price=liq,
        now=T0,
    )
    assert result.accepted is True
    
    # 1 tick outside (reject)
    result = check_stop_inside_liquidation(
        side="short",
        stop_price=147773,
        liquidation_price=liq,
        now=T0,
    )
    assert result.accepted is False


def test_confidence_weight_linear():
    """Confidence mapping: weight = signal_confidence (linear)."""
    # At gate threshold (0.5), weight = 0.5
    assert confidence_weight(0.5, gate_accept_threshold=0.5) == 0.5
    
    # 70% conf → 70% size
    assert confidence_weight(0.7) == 0.7
    
    # 90% conf → 90% size
    assert confidence_weight(0.9) == 0.9
    
    # 100% conf → 100% size
    assert confidence_weight(1.0) == 1.0
    
    # Below threshold → error (should be filtered by gate)
    with pytest.raises(ValueError, match="should be filtered before sizing"):
        confidence_weight(0.4, gate_accept_threshold=0.5)


def test_liquidation_low_leverage_asset():
    """Asset with maxLev=20 (MMR=2.5%) at 2× leverage."""
    # Long
    exact = calculate_liquidation_price_isolated(
        side="long",
        entry_price=200,
        position_size=10.0,
        isolated_margin=1000,  # 2× leverage: $2000 / 2
        max_leverage=20,
        as_of=T0,
    )
    # maintenance_margin = $2000 × 0.025 = $50
    # margin_available = $1000 - $50 = $950
    # l = 1/40 = 0.025
    # denom = 1 - 0.025 = 0.975
    # liq = $200 - 1 × $950 / 10 / 0.975 = $200 - $97.44 = $102.56
    assert exact == pytest.approx(102.56, rel=1e-3)
    
    simplified = calculate_liquidation_price_simplified(
        side="long",
        entry_price=200,
        leverage=2.0,
        max_leverage=20,
    )
    # $200 × (1 - 1/2 + 0.025) = $200 × 0.525 = $105
    assert simplified == pytest.approx(105, rel=1e-6)
    
    # Difference: $105 - $102.56 = $2.44 (2.4%)
    assert simplified - exact == pytest.approx(2.44, rel=1e-2)


# Historical test cases would go here with real Binance kline data
# Example structure:
#
# def test_btc_march_2020_crash():
#     """
#     BTC crash 12 Mar 2020 from Binance klines.
#     Source: https://data.binance.vision/data/spot/daily/klines/BTCUSDT/1h/BTCUSDT-1h-2020-03-12.zip
#     
#     Actual OHLC (verify with fetched data):
#       2020-03-12 12:00 UTC: O=7900, H=7950, L=3800, C=5200
#     
#     Setup: BTC long $1,000 @ $7,900, stop $7,505 (5%), isolated margin $500 (2× lev), maxLev=50
#     
#     Liquidation price (exact):
#       ... calculation here ...
#     
#     Outcome:
#       Candle drops to L=3800, far below both stop and liq
#       Stop should trigger intraday at $7,505 ± slip
#       If gap, fill at candle open next hour
#       Loss = ...
#     """
#     # Implementation would fetch/commit real Binance data
#     pytest.skip("Historical Binance data not yet committed")


def test_rules_registry_values():
    """Verify new approved rules are in registry."""
    from pb_engine.rules import get_rule
    
    buffer = get_rule("STOP_LIQ_BUFFER")
    assert buffer.value == 0.005
    assert buffer.source == "owner_decision:2026-12-05:pritesh"
    assert str(buffer.effective_from) == "2026-12-05"
    
    threshold = get_rule("REGIME_RED_CONF_THRESHOLD")
    assert threshold.value == 0.7
    
    mult = get_rule("REGIME_RED_LOW_CONF_MULT")
    assert mult.value == 0.5
    
    grace = get_rule("REGIME_GRACE_PERIOD")
    assert grace.value == 86400.0
