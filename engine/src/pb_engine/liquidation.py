"""Liquidation price calculation and stop-inside-liquidation check.

Uses EXACT Hyperliquid formula (see docs: trading/liquidations section).
Not the simplified shortcut. Both isolated and cross margin supported.

LIVE MARGIN MODE: CROSS (Hyperliquid default)
Evidence: engine/tests/test_no_order_path.py:44 — the isolated margin API call is BANNED.
The engine never sets isolated margin, so accounts use Hyperliquid's default: cross margin.

Formula: liq_price = price - side * margin_available / position_size / (1 - l * side)
where:
  side = +1 for long, -1 for short
  l = 1 / MAINTENANCE_LEVERAGE = 1 / (2 * maxLeverage)
  
  For cross margin (LIVE MODE):
    margin_available = account_value - sum(maintenance_margin_required for all positions)
    
  For isolated margin (optional, not live):
    margin_available = isolated_margin - maintenance_margin_required
    
  Liquidation uses MARK price (not last trade price).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from pb_engine.rules import get_value


@dataclass(frozen=True)
class LiquidationCheck:
    """Result of liquidation price check."""
    
    accepted: bool
    liquidation_price: float | None
    stop_inside_liq: bool
    buffer_distance: float
    reason: str | None
    fired_rules: tuple[FiredRule, ...]


@dataclass(frozen=True)
class FiredRule:
    """Traceability: which rule fired with what inputs."""
    
    rule_id: str
    version: int
    value_used: float
    inputs: dict[str, object]
    as_of: str  # ISO timestamp


def calculate_liquidation_price_cross(
    *,
    side: str,
    entry_price: float,
    position_size: float,  # in coin units
    account_value: float,  # total account equity (unrealized P&L included)
    total_maintenance_margin: float,  # sum across all positions
    max_leverage: int,  # from Hyperliquid meta API
    as_of: datetime,
) -> float:
    """
    EXACT Hyperliquid cross margin liquidation formula (LIVE MODE).
    
    Formula: liq_price = price - side * margin_available / position_size / (1 - l * side)
    
    where:
      side = +1 long, -1 short
      l = 1 / MAINTENANCE_LEVERAGE = 1 / (2 * maxLeverage)
      margin_available = account_value - total_maintenance_margin (across all positions)
      
    Source: Hyperliquid docs, trading/liquidations section
    Evidence: engine/tests/test_no_order_path.py:44 — isolated margin API is BANNED (never called)
    """
    if side not in ("long", "short"):
        raise ValueError(f"side must be 'long' or 'short', got {side}")
    if position_size <= 0:
        raise ValueError(f"position_size must be > 0, got {position_size}")
    if max_leverage <= 0:
        raise ValueError(f"max_leverage must be > 0, got {max_leverage}")
    
    side_num = 1.0 if side == "long" else -1.0
    
    # Maintenance leverage = 2 * maxLeverage
    maintenance_leverage = 2.0 * max_leverage
    maintenance_fraction = 1.0 / maintenance_leverage

    # Margin available = account_value - total_maintenance_margin
    margin_available = account_value - total_maintenance_margin

    # Liquidation price = price - side * margin_available / position_size / (1 - l * side)
    denominator = 1.0 - maintenance_fraction * side_num
    if abs(denominator) < 1e-10:
        raise ValueError(f"Denominator too small: {denominator}")
    
    liq_price = entry_price - side_num * margin_available / position_size / denominator
    
    return liq_price


def calculate_liquidation_price_isolated(
    *,
    side: str,
    entry_price: float,
    position_size: float,  # in coin units
    isolated_margin: float,  # USD margin for this position
    max_leverage: int,  # from Hyperliquid meta API
    as_of: datetime,
) -> float:
    """
    EXACT Hyperliquid isolated margin liquidation formula (optional, not live).
    
    Formula: liq_price = price - side * margin_available / position_size / (1 - l * side)
    
    where:
      side = +1 long, -1 short
      l = 1 / MAINTENANCE_LEVERAGE = 1 / (2 * maxLeverage)
      maintenance_margin_required = position_notional * l
      margin_available = isolated_margin - maintenance_margin_required
      
    Source: Hyperliquid docs, trading/liquidations section
    """
    if side not in ("long", "short"):
        raise ValueError(f"side must be 'long' or 'short', got {side}")
    if position_size <= 0:
        raise ValueError(f"position_size must be > 0, got {position_size}")
    if max_leverage <= 0:
        raise ValueError(f"max_leverage must be > 0, got {max_leverage}")
    
    side_num = 1.0 if side == "long" else -1.0
    
    # Maintenance leverage = 2 * maxLeverage
    maintenance_leverage = 2.0 * max_leverage
    maintenance_fraction = 1.0 / maintenance_leverage

    # Position notional = entry_price * position_size
    position_notional = entry_price * position_size

    # Maintenance margin required = position_notional * l
    maintenance_margin_required = position_notional * maintenance_fraction
    
    # Margin available = isolated_margin - maintenance_margin_required
    margin_available = isolated_margin - maintenance_margin_required
    
    # Liquidation price = price - side * margin_available / position_size / (1 - l * side)
    denominator = 1.0 - maintenance_fraction * side_num
    if abs(denominator) < 1e-10:
        raise ValueError(f"Denominator too small: {denominator}")
    
    liq_price = entry_price - side_num * margin_available / position_size / denominator
    
    return liq_price


def calculate_liquidation_price_simplified(
    *,
    side: str,
    entry_price: float,
    leverage: float,
    max_leverage: int,
) -> float:
    """
    SIMPLIFIED liquidation formula (approximation, not exact).
    
    For longs:  liq_price = entry * (1 - 1/leverage + 1/(2*maxLeverage))
    For shorts: liq_price = entry * (1 + 1/leverage - 1/(2*maxLeverage))
    
    This is accurate only when isolated_margin = position_notional / leverage exactly.
    Use calculate_liquidation_price_exact() for production.
    """
    if side not in ("long", "short"):
        raise ValueError(f"side must be 'long' or 'short', got {side}")
    
    mmr = 1.0 / (2.0 * max_leverage)
    
    if side == "long":
        return entry_price * (1.0 - 1.0/leverage + mmr)
    else:
        return entry_price * (1.0 + 1.0/leverage - mmr)


def stricter_liquidation_price(
    side: str,
    liq_cross: float,
    liq_isolated: float,
) -> tuple[float, str]:
    """Pick the liquidation closer to entry.

    Long liquidation sits below entry, so the higher price is closer.
    Short liquidation sits above entry, so the lower price is closer.
    Ties keep the cross label; the price is the same either way.
    """

    if side == "long":
        if liq_cross >= liq_isolated:
            return liq_cross, "cross"
        return liq_isolated, "isolated"
    if side == "short":
        if liq_cross <= liq_isolated:
            return liq_cross, "cross"
        return liq_isolated, "isolated"
    raise ValueError(f"side must be 'long' or 'short', got {side}")


def check_stop_inside_liquidation_both_modes(
    *,
    side: str,
    entry_price: float,
    position_size: float,
    stop_price: float,
    account_value: float,
    total_maintenance_margin: float,
    max_leverage: int,
    now: datetime,
) -> LiquidationCheck:
    """
    MARGIN_MODE_POLICY: check_both_use_stricter (spec 2026-12-05, pending testnet).
    
    Engine has no exchange order path (paper-only per test_no_order_path.py).
    Without testnet/live confirmation of margin mode, we enforce safety:
    compute BOTH isolated and cross margin liquidation, use whichever is CLOSER to entry (stricter).
    
    Returns rejection if stop is outside stricter_liq ± buffer.
    """
    # Cross margin (account-level)
    liq_cross = calculate_liquidation_price_cross(
        side=side,
        entry_price=entry_price,
        position_size=position_size,
        account_value=account_value,
        total_maintenance_margin=total_maintenance_margin,
        max_leverage=max_leverage,
        as_of=now,
    )
    
    # Isolated margin at the desk's 2x lock: margin posted = notional / LEVERAGE_CAP.
    # That is the least margin the cap allows for this notional, so it is the
    # closer (stricter) isolated liquidation. It is not the whole account.
    position_notional = entry_price * position_size
    isolated_margin = position_notional / get_value("LEVERAGE_CAP")

    liq_isolated = calculate_liquidation_price_isolated(
        side=side,
        entry_price=entry_price,
        position_size=position_size,
        isolated_margin=isolated_margin,
        max_leverage=max_leverage,
        as_of=now,
    )

    stricter_liq, mode_used = stricter_liquidation_price(side, liq_cross, liq_isolated)
    
    # Now check stop against stricter liquidation
    return check_stop_inside_liquidation(
        side=side,
        stop_price=stop_price,
        liquidation_price=stricter_liq,
        now=now,
        margin_mode_used=mode_used,
    )


def check_stop_inside_liquidation(
    *,
    side: str,
    stop_price: float,
    liquidation_price: float,
    now: datetime,
    margin_mode_used: str = "unknown",
) -> LiquidationCheck:
    """
    Check if stop is inside liquidation price with buffer.
    
    Rule STOP_LIQ_BUFFER (approved 2026-12-05): 0.5% buffer inside liquidation.
    
    For longs:  stop_price >= liq_price * (1 + STOP_LIQ_BUFFER)
    For shorts: stop_price <= liq_price * (1 - STOP_LIQ_BUFFER)
    
    Returns: LiquidationCheck with accepted=True if inside buffer, False if outside.
    """
    if side not in ("long", "short"):
        raise ValueError(f"side must be 'long' or 'short', got {side}")
    
    buffer = get_value("STOP_LIQ_BUFFER")
    buffer_rule = {
        "rule_id": "STOP_LIQ_BUFFER",
        "version": 1,
        "value_used": buffer,
        "inputs": {
            "side": side,
            "stop_price": stop_price,
            "liquidation_price": liquidation_price,
            "margin_mode_used": margin_mode_used,
        },
        "as_of": now.isoformat(),
    }
    
    if side == "long":
        required_stop = liquidation_price * (1.0 + buffer)
        inside = stop_price >= required_stop
        distance = stop_price - required_stop if inside else required_stop - stop_price
    else:
        required_stop = liquidation_price * (1.0 - buffer)
        inside = stop_price <= required_stop
        distance = required_stop - stop_price if inside else stop_price - required_stop
    
    fired = FiredRule(**buffer_rule)
    
    if inside:
        return LiquidationCheck(
            accepted=True,
            liquidation_price=liquidation_price,
            stop_inside_liq=True,
            buffer_distance=distance,
            reason=None,
            fired_rules=(fired,),
        )
    else:
        return LiquidationCheck(
            accepted=False,
            liquidation_price=liquidation_price,
            stop_inside_liq=False,
            buffer_distance=distance,
            reason="stop_outside_liquidation",
            fired_rules=(fired,),
        )


def confidence_weight(signal_confidence: float, gate_accept_threshold: float = 0.5) -> float:
    """
    Confidence mapping (approved 2026-12-05): weight = signal_confidence (linear).
    
    Signals below gate_accept_threshold are skipped before sizing reaches here.
    For accepted signals: weight = confidence directly (0.6 → 60% size, 0.9 → 90% size).
    
    Rule: CONFIDENCE_TO_WEIGHT_MAPPING
    Formula: "weight = signal_confidence"
    """
    if not isinstance(signal_confidence, (int, float)):
        raise TypeError("signal_confidence must be a number")
    if not 0 <= signal_confidence <= 1:
        raise ValueError("signal_confidence must be in [0, 1]")
    if signal_confidence < gate_accept_threshold:
        raise ValueError(
            f"signal confidence {signal_confidence} < gate threshold {gate_accept_threshold}, "
            "should be filtered before sizing"
        )
    return signal_confidence
