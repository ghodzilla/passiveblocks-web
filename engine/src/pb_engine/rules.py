"""Named rule registry with version, source, and effective-from.

Every trading number comes from a versioned rule. The UI imports zero numeric trading parameters.
All existing config constants read from this registry (no behavior change).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Rule:
    """One versioned rule with provenance."""
    
    id: str
    description: str
    value: float
    unit: str
    source: str  # e.g. "owner_decision:2026-11-27:pritesh" or "hyperliquid_docs:§2.4"
    effective_from: date
    version: int


# All hard limits + approved rules
RULES: dict[str, Rule] = {
    # Approved hard limits (owner decision 27 Nov 2026)
    "LEVERAGE_CAP": Rule(
        id="LEVERAGE_CAP",
        description="Maximum account gross leverage",
        value=2.0,
        unit="x_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "RISK_PER_TRADE": Rule(
        id="RISK_PER_TRADE",
        description="Maximum equity fraction at risk per trade",
        value=0.005,
        unit="fraction_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "PER_POSITION_CAP": Rule(
        id="PER_POSITION_CAP",
        description="Maximum notional per position",
        value=1.0,
        unit="x_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "MIN_ORDER_USD": Rule(
        id="MIN_ORDER_USD",
        description="Minimum order size",
        value=11.0,
        unit="usd",
        source="hyperliquid_spec:§2.4:floor_10_plus_buffer",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "MAX_POSITIONS": Rule(
        id="MAX_POSITIONS",
        description="Maximum open positions",
        value=3.0,
        unit="count",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "MAX_POSITIONS_PER_MARKET": Rule(
        id="MAX_POSITIONS_PER_MARKET",
        description="Maximum positions per market",
        value=1.0,
        unit="count",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "CLUSTER_RISK_CAP": Rule(
        id="CLUSTER_RISK_CAP",
        description="Maximum risk per cluster",
        value=0.015,
        unit="fraction_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "TOTAL_RISK_CAP": Rule(
        id="TOTAL_RISK_CAP",
        description="Maximum total open risk",
        value=0.02,
        unit="fraction_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "ENERGY_MAX_POSITIONS": Rule(
        id="ENERGY_MAX_POSITIONS",
        description="Maximum energy positions",
        value=1.0,
        unit="count",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "MAX_NET_DIRECTIONAL": Rule(
        id="MAX_NET_DIRECTIONAL",
        description="Maximum net long or short",
        value=1.5,
        unit="x_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "DAILY_LOSS_STOP": Rule(
        id="DAILY_LOSS_STOP",
        description="Daily loss from day-start equity",
        value=0.02,
        unit="fraction_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    "DRAWDOWN_KILL": Rule(
        id="DRAWDOWN_KILL",
        description="Drawdown from peak equity",
        value=0.10,
        unit="fraction_peak",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    
    # New approved rules (owner decision 5 Dec 2026)
    "STOP_LIQ_BUFFER": Rule(
        id="STOP_LIQ_BUFFER",
        description="Stop buffer inside liquidation price",
        value=0.005,
        unit="fraction",
        source="owner_decision:2026-12-05:pritesh",
        effective_from=date(2026, 12, 5),
        version=1,
    ),
    "REGIME_RED_CONF_THRESHOLD": Rule(
        id="REGIME_RED_CONF_THRESHOLD",
        description="Red regime confidence threshold to skip longs",
        value=0.7,
        unit="fraction",
        source="owner_decision:2026-12-05:pritesh",
        effective_from=date(2026, 12, 5),
        version=1,
    ),
    "REGIME_RED_LOW_CONF_MULT": Rule(
        id="REGIME_RED_LOW_CONF_MULT",
        description="Size multiplier for Red regime low confidence longs",
        value=0.5,
        unit="fraction",
        source="owner_decision:2026-12-05:pritesh",
        effective_from=date(2026, 12, 5),
        version=1,
    ),
    "REGIME_GRACE_PERIOD": Rule(
        id="REGIME_GRACE_PERIOD",
        description="Grace period past regime next scheduled check",
        value=86400.0,
        unit="seconds",
        source="owner_decision:2026-12-05:pritesh",
        effective_from=date(2026, 12, 5),
        version=1,
    ),
    "CONFIDENCE_TO_WEIGHT_MAPPING": Rule(
        id="CONFIDENCE_TO_WEIGHT_MAPPING",
        description="Signal confidence to position weight mapping",
        value=0.0,  # Formula-based, value not numeric
        unit="formula",
        source="owner_decision:2026-12-05:pritesh:weight=signal_confidence",
        effective_from=date(2026, 12, 5),
        version=1,
    ),
    "MARGIN_MODE_POLICY": Rule(
        id="MARGIN_MODE_POLICY",
        description="Liquidation margin mode policy for safety",
        value=0.0,  # Policy-based, not numeric
        unit="policy",
        source="spec:2026-12-05:check_both_use_stricter:pending_testnet",
        effective_from=date(2026, 12, 5),
        version=1,
    ),
}


def get_rule(rule_id: str) -> Rule:
    """Get a rule by ID. Raises KeyError if not found."""
    if rule_id not in RULES:
        raise KeyError(f"Rule {rule_id} not found in registry")
    return RULES[rule_id]


def get_value(rule_id: str) -> float:
    """Get a rule's value by ID."""
    return get_rule(rule_id).value
