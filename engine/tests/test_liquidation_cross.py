"""Test CROSS MARGIN liquidation (LIVE MODE).

Evidence: engine/tests/test_no_order_path.py:44 — updateIsolatedMargin is BANNED.
The engine never sets isolated margin, so all positions use Hyperliquid's default: cross margin.
"""

from datetime import UTC, datetime

import pytest

from pb_engine.liquidation import calculate_liquidation_price_cross

T0 = datetime(2026, 12, 5, 12, tzinfo=UTC)


def test_cross_margin_single_position_btc_2x():
    """
    Cross margin, single position: BTC long 1 BTC @ $100k, 2× leverage.
    
    Account value: $100,000 (all in this position)
    Position notional: $100,000
    maxLeverage: 50
    l = 1/100 = 0.01
    maintenance_margin_required = $100,000 × 0.01 = $1,000
    margin_available = $100,000 - $1,000 = $99,000
    
    liq_price = $100,000 - 1 × $99,000 / 1 / 0.99
              = $100,000 - $100,000
              = $0 (essentially cannot liquidate at 1× leverage in cross)
    
    With 2× leverage (50% of equity as margin):
    If account_value = $50,000 (equity allocated):
      margin_available = $50,000 - $1,000 = $49,000
      liq_price = $100,000 - $49,000 / 1 / 0.99 = $50,505.05
    """
    liq = calculate_liquidation_price_cross(
        side="long",
        entry_price=100000,
        position_size=1.0,
        account_value=50000,  # 2× leverage means 50% equity
        total_maintenance_margin=1000,
        max_leverage=50,
        as_of=T0,
    )
    assert liq == pytest.approx(50505.05, rel=1e-4)


def test_cross_margin_multiple_positions():
    """
    Cross margin with multiple positions.
    
    Position 1: BTC long 0.5 BTC @ $100k = $50k notional
    Position 2: ETH long 10 ETH @ $3k = $30k notional
    Total notional: $80k
    
    Account value: $40k (2× leverage)
    maxLeverage: 50 for both
    l = 0.01
    
    BTC maintenance: $50k × 0.01 = $500
    ETH maintenance: $30k × 0.01 = $300
    Total maintenance: $800
    
    Margin available: $40,000 - $800 = $39,200
    
    BTC liquidation price (if ETH held constant):
      liq = $100,000 - 1 × $39,200 / 0.5 / 0.99
          = $100,000 - $79,191.92
          = $20,808.08
    """
    liq_btc = calculate_liquidation_price_cross(
        side="long",
        entry_price=100000,
        position_size=0.5,
        account_value=40000,
        total_maintenance_margin=800,  # Across both positions
        max_leverage=50,
        as_of=T0,
    )
    assert liq_btc == pytest.approx(20808.08, rel=1e-4)


def test_cross_margin_short():
    """Cross margin short position."""
    liq = calculate_liquidation_price_cross(
        side="short",
        entry_price=100000,
        position_size=1.0,
        account_value=50000,
        total_maintenance_margin=1000,
        max_leverage=50,
        as_of=T0,
    )
    # denominator = 1 - 0.01 × (-1) = 1.01
    # liq = $100,000 - (-1) × $49,000 / 1 / 1.01 = $148,514.85
    assert liq == pytest.approx(148514.85, rel=1e-4)
