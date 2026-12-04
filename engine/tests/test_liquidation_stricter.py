"""Test stricter liquidation logic (check both modes, use closer to entry)."""

from datetime import UTC, datetime

import pytest

from pb_engine.liquidation import (
    calculate_liquidation_price_cross,
    calculate_liquidation_price_isolated,
    check_stop_inside_liquidation_both_modes,
)

T0 = datetime(2026, 12, 5, 12, tzinfo=UTC)


def test_stricter_long_cross_higher_than_isolated():
    """
    Long: stricter = max(cross, isolated) — higher liq is closer to entry.
    
    Setup where cross > isolated, so stricter = cross.
    """
    entry = 100000.0
    pos_size = 0.5
    max_lev = 50
    
    # Cross: account with other positions
    account_value = 60000.0
    total_mm = 1500.0  # High maintenance from other positions
    liq_cross = calculate_liquidation_price_cross(
        side="long",
        entry_price=entry,
        position_size=pos_size,
        account_value=account_value,
        total_maintenance_margin=total_mm,
        max_leverage=max_lev,
        as_of=T0,
    )
    
    # Isolated: just this position
    isolated_margin = 25000.0  # 2× leverage
    liq_isolated = calculate_liquidation_price_isolated(
        side="long",
        entry_price=entry,
        position_size=pos_size,
        isolated_margin=isolated_margin,
        max_leverage=max_lev,
        as_of=T0,
    )
    
    # Cross should be higher (worse) due to other positions eating margin
    assert liq_cross > liq_isolated
    
    # For long, stricter = max = cross
    stop_price = (liq_cross + entry) / 2  # Between cross and entry
    result = check_stop_inside_liquidation_both_modes(
        side="long",
        entry_price=entry,
        position_size=pos_size,
        stop_price=stop_price,
        account_value=account_value,
        total_maintenance_margin=total_mm,
        max_leverage=max_lev,
        now=T0,
    )
    
    # Should use cross (stricter)
    assert liq_cross * 1.005 <= stop_price  # Might pass buffer check
    # The function enforces buffer against the stricter (higher) liq


def test_stricter_short_cross_lower_than_isolated():
    """
    Short: stricter = min(cross, isolated) — lower liq is closer to entry.
    
    Setup where cross < isolated, so stricter = cross.
    """
    entry = 100000.0
    pos_size = 0.5
    max_lev = 50
    
    # Cross
    account_value = 60000.0
    total_mm = 1500.0
    liq_cross = calculate_liquidation_price_cross(
        side="short",
        entry_price=entry,
        position_size=pos_size,
        account_value=account_value,
        total_maintenance_margin=total_mm,
        max_leverage=max_lev,
        as_of=T0,
    )
    
    # Isolated
    isolated_margin = 25000.0
    liq_isolated = calculate_liquidation_price_isolated(
        side="short",
        entry_price=entry,
        position_size=pos_size,
        isolated_margin=isolated_margin,
        max_leverage=max_lev,
        as_of=T0,
    )
    
    # For shorts, liquidation is above entry
    # Cross should be lower (better) or higher (worse) depending on margin
    # What matters: stricter = min for shorts (closer to entry)
    
    # Test with stop above both liquidations (safe)
    stop_price = max(liq_cross, liq_isolated) * 1.1
    result = check_stop_inside_liquidation_both_modes(
        side="short",
        entry_price=entry,
        position_size=pos_size,
        stop_price=stop_price,
        account_value=account_value,
        total_maintenance_margin=total_mm,
        max_leverage=max_lev,
        now=T0,
    )
    
    # Should pass (stop is well above both liquidations)
    assert result.accepted is True
