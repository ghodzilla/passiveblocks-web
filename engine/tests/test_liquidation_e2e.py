"""Liquidation check through cycle._screen, with a minimal tape."""

from __future__ import annotations

import json
from datetime import UTC, datetime

from pb_engine.cycle import _screen
from pb_engine.market_data.replay import Tape
from pb_engine.market_data.types import PerpCtx, PerpMeta
from pb_engine.risk import initial_state
from pb_engine.strategies.types import Candidate

WHEN = datetime(2024, 1, 2, 16, tzinfo=UTC)


def _tape(max_leverage: int) -> Tape:
    meta = PerpMeta(
        name="BTC",
        dex="",
        index=0,
        asset_id=0,
        sz_decimals=5,
        venue_max_leverage=max_leverage,
        growth_mode=False,
        deployer_fee_scale=1.0,
    )
    ctx = PerpCtx(
        name="BTC",
        mark_px=50_000.0,
        mid_px=50_000.0,
        oracle_px=50_000.0,
        funding=0.0,
        open_interest=None,
        day_notional_volume=None,
        premium=None,
        impact_bid=None,
        impact_ask=None,
    )
    return Tape(
        captured_at=WHEN,
        dex_index={},
        meta=(meta,),
        ctxs=(ctx,),
        mids={"BTC": 50_000.0},
        books=(),
        candles=(),
        funding=(),
    )


def _candidate(stop: float) -> Candidate:
    return Candidate(
        strategy="trend_donchian_4h",
        market="BTC",
        side="long",
        entry=50_000.0,
        stop=stop,
        target=55_000.0,
        pred_edge_r=1.0,
        hold_hours=4.0,
        features={},
        baseline=False,
        weight=1.0,
    )


def _screen_of(candidate: Candidate, tape: Tape) -> tuple[str | None, float | None, bool]:
    return _screen(
        candidate,
        clock=WHEN,
        tape=tape,
        fresh=True,
        fee_rate=0.00045,
        funding_rate=0.0,
        equity=10_000.0,
        state=initial_state(10_000.0, WHEN),
        open_positions=(),
        accepted=0,
    )


def test_screen_rejects_a_stop_beyond_liquidation() -> None:
    """60% stop sits below the 2x isolated liquidation plus the 0.5% buffer."""

    candidate = _candidate(20_000.0)
    reason, notional, slot = _screen_of(candidate, _tape(50))
    assert reason == "stop_outside_liquidation"
    assert slot is False
    fired = json.loads(str(candidate.features["fired_rules"]))
    assert fired[0]["ruleId"] == "STOP_LIQ_BUFFER"
    assert fired[0]["version"] == 1
    assert fired[0]["inputs"]["side"] == "long"
    assert notional == 11.0


def test_screen_accepts_a_stop_inside_liquidation() -> None:
    """5% stop is far above the 2x isolated liquidation."""

    candidate = _candidate(47_500.0)
    reason, notional, slot = _screen_of(candidate, _tape(50))
    assert reason is None
    assert slot is True
    assert notional == 1_000.0
    fired = json.loads(str(candidate.features["fired_rules"]))
    assert fired[0]["ruleId"] == "STOP_LIQ_BUFFER"
    assert fired[0]["version"] == 1
    assert fired[0]["inputs"]["margin_mode_used"] == "isolated"
