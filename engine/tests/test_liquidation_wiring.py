"""Test liquidation check is wired into actual trade execution."""

from datetime import UTC, datetime

import pytest

from pb_engine.risk import initial_state, size_position

T0 = datetime(2026, 12, 5, 12, tzinfo=UTC)


def test_size_position_scales_by_confidence_weight():
    """
    Confidence weight scales position size linearly.
    
    Rule CONFIDENCE_TO_WEIGHT_MAPPING (approved 2026-12-05):
    weight = signal_confidence (linear)
    """
    state = initial_state(10000.0, T0)
    
    # Baseline: 100% confidence → 100% size
    sized_100 = size_position(
        equity=10000.0,
        stop_distance_pct=0.05,
        market="BTC",
        side="long",
        cluster="crypto",
        open_positions=(),
        weight=1.0,
        risk_state=state,
    )
    assert sized_100.accepted is True
    baseline = sized_100.notional_usd
    
    # 70% confidence → 70% size
    sized_70 = size_position(
        equity=10000.0,
        stop_distance_pct=0.05,
        market="BTC",
        side="long",
        cluster="crypto",
        open_positions=(),
        weight=0.7,
        risk_state=state,
    )
    assert sized_70.accepted is True
    assert sized_70.notional_usd == pytest.approx(baseline * 0.7, rel=1e-6)
    
    # 50% confidence → 50% size
    sized_50 = size_position(
        equity=10000.0,
        stop_distance_pct=0.05,
        market="BTC",
        side="long",
        cluster="crypto",
        open_positions=(),
        weight=0.5,
        risk_state=state,
    )
    assert sized_50.accepted is True
    assert sized_50.notional_usd == pytest.approx(baseline * 0.5, rel=1e-6)


def test_confidence_weight_at_different_equity_levels():
    """Confidence scaling works regardless of equity level."""
    for equity in [1000.0, 10000.0, 100000.0]:
        state = initial_state(equity, T0)
        
        sized_100 = size_position(
            equity=equity,
            stop_distance_pct=0.05,
            market="BTC",
            side="long",
            cluster="crypto",
            open_positions=(),
            weight=1.0,
            risk_state=state,
        )
        
        sized_60 = size_position(
            equity=equity,
            stop_distance_pct=0.05,
            market="BTC",
            side="long",
            cluster="crypto",
            open_positions=(),
            weight=0.6,
            risk_state=state,
        )
        
        assert sized_100.accepted is True
        assert sized_60.accepted is True
        assert sized_60.notional_usd == pytest.approx(sized_100.notional_usd * 0.6, rel=1e-6)


