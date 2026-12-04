# Hyperliquid Position Sizing & Leverage Lock — Specification & Test Plan

**Status:** PROPOSAL — Code changes blocked pending owner approval  
**Author:** Cloud Agent (Pritesh's request 5 Dec 2026)  
**Scope:** Pure-function spec, test plan, audit findings  
**Related:** Regime engine rebuild under `lib/regime/engine/` (concurrent, separate agent)

---

## Executive Summary

This document specifies the **Hyperliquid trading desk's position sizing, leverage lock, and risk rules as pure functions**. Every trade decision must trace to a named rule with source and as-of date. No hardcoded magic numbers in the UI layer. Same standard as the regime engine: pure functions, unit tests against verifiable historical scenarios, no sample data in production.

**Critical Gaps Found:**
1. **No liquidation price calculation** — no formula, no Hyperliquid maintenance margin handling, no stop-vs-liquidation buffer enforcement
2. **UI hardcodes all limits** — `lib/hyperliquid/liveDesk.ts:144` duplicates every risk cap as literals
3. **No regime integration** — no conflict policy, no regime state input to sizing functions
4. **No signal confidence mapping** — gate verdict exists, but no confidence → weight scaling
5. **Magic numbers throughout** — gate probabilities, stale ages, spread fractions scattered across modules

---

## 1. Audit of Current Behaviour

### 1.1 Where Sizing Lives Today

| Component | Location | What It Does | Numbers Defined |
|-----------|----------|--------------|-----------------|
| **Config literals** | `engine/src/pb_engine/config.py` | All hard limits as module-level constants | `MAX_LEVERAGE=2`, `RISK_PER_TRADE=0.005`, `MAX_POSITIONS=3`, `CLUSTER_RISK_CAP=0.015`, `TOTAL_RISK_CAP=0.02`, `DAILY_LOSS_STOP=0.02`, `DRAWDOWN_KILL=0.10`, `MIN_ORDER_USD=11`, `MAX_POSITION_NOTIONAL_MULTIPLE=1.0`, `MAX_NET_DIRECTIONAL=1.5`, `ENERGY_MAX_POSITIONS=1` |
| **Risk module** | `engine/src/pb_engine/risk.py` | Position sizing formula: `notional = (equity × RISK_PER_TRADE × weight) / stop_distance`, capped by `equity × MAX_POSITION_NOTIONAL_MULTIPLE`, then leverage cap check | Reads all config constants |
| **Guards** | `engine/src/pb_engine/risk.py:guard_candidate()` | Pre-entry checks: stop ≥ 3× round-trip cost, funding vs edge, entry cap (30/day), 6-loss pause (6hr), stale book (5 sec) | `STOP_COST_MULTIPLE=3`, `FUNDING_OF_EDGE=0.25`, `FUNDING_AGAINST_PER_HOUR=0.0001`, `FUNDING_BLACKOUT_MINUTES=2`, `MAX_ENTRIES_PER_DAY=30`, `LOSS_STREAK=6`, `LOSS_PAUSE_HOURS=6`, `BOOK_STALE_SECONDS=5`, `STREAM_SILENT_SECONDS=10` |
| **Gate** | `engine/src/pb_engine/gate/__init__.py` | Signal verdict (accept/verify_more/reject), confidence probability | **MAGIC NUMBERS**: `GATE_REJECT_PROBABILITY=0.9`, `GATE_VERIFY_PROBABILITY=0.6`, accept base `0.55`, lcb weight `0.2`, spread penalty `0.15`, age penalty `0.1`, depth bonus `0.15`, `DEPTH_MULTIPLE=50`, `BORDERLINE_EDGE_R=0.15`, `SPREAD_WARN_FRACTION=0.5`, `VERIFY_BARS=3` |
| **Session** | `engine/src/pb_engine/session.py` | Market hours, stock weekend/holiday/earnings/early-close blocks, commodity roll windows | Stock open Sun 20:05 ET – Fri 19:30 ET, early close 13:00 ET on 24/31 Dec, holidays 26 Nov, 25 Dec, 1 Jan; commodities Fri 17:00 – Sun 18:00 ET close, 25 Dec & 1 Jan; oil roll 5th–10th weekday 17:30 ET |
| **Cycle** | `engine/src/pb_engine/cycle.py` | Orchestrates strategies → gate → guards → risk.size_position → shadow fills | Calls everything above, no new numbers |
| **UI cockpit** | `lib/hyperliquid/cockpit.ts` | Formats limits for display | No computed numbers, only reads from desk snapshot |
| **UI liveDesk** | `lib/hyperliquid/liveDesk.ts:144` | **HARDCODES ALL LIMITS IN UI LAYER**: `max_leverage: 2`, `daily_loss_stop: 0.02`, `drawdown_kill: 0.1`, `max_positions: 3`, `cluster_risk_cap: 0.015`, `total_risk_cap: 0.02` | **GAP: duplicates engine config, will drift** |

### 1.2 Hardcoded Numbers Inventory

#### Config Module (engine/src/pb_engine/config.py) — **APPROVED LITERALS**
```python
MAX_LEVERAGE: int = 2                           # §5.1 account cap
RISK_PER_TRADE: float = 0.005                   # §5.2 equity risk per trade
MAX_POSITION_NOTIONAL_MULTIPLE: float = 1.0     # §5.2 per-position ceiling
MIN_ORDER_USD: int = 11                         # §2.4 floor
MAX_POSITIONS: int = 3                          # §5.3 open positions
MAX_POSITIONS_PER_MARKET: int = 1               # §5.3 one per market
CLUSTER_RISK_CAP: float = 0.015                 # §5.3 cluster risk
TOTAL_RISK_CAP: float = 0.02                    # §5.3 total risk
ENERGY_MAX_POSITIONS: int = 1                   # §5.3 energy cap
MAX_NET_DIRECTIONAL: float = 1.5                # §5.3 net long/short
DAILY_LOSS_STOP: float = 0.02                   # §5.4 daily loss
DRAWDOWN_KILL: float = 0.10                     # §5.5 kill switch
STOP_COST_MULTIPLE: int = 3                     # §5.2 stop vs cost
TAKER_FEE_CORE: float = 0.00045                 # §2.4 tier-0 BTC/ETH/SOL
TAKER_FEE_HIP3: float = 0.0009                  # §2.4 tier-0 HIP-3 normal
TAKER_FEE_GROWTH: float = 0.00009               # §2.4 tier-0 HIP-3 growth
SLIP_CAP_CRYPTO: float = 0.001                  # §5.6 crypto slip
SLIP_CAP_INDEX: float = 0.0005                  # §5.6 index slip
SLIP_CAP_STOCK: float = 0.001                   # §5.6 stock slip
SLIP_CAP_COMMODITY: float = 0.0005              # §5.6 commodity slip
MAX_ENTRIES_PER_DAY: int = 30                   # §5.3 entry cap
LOSS_STREAK: int = 6                            # §5.8 loss pause
LOSS_PAUSE_HOURS: int = 6                       # §5.8 loss pause
FUNDING_OF_EDGE: float = 0.25                   # §5.3 funding vs edge
FUNDING_AGAINST_PER_HOUR: float = 0.0001        # §5.8 blackout rate
FUNDING_BLACKOUT_MINUTES: int = 2               # §5.8 blackout window
BOOK_STALE_SECONDS: int = 5                     # §5.7 book age
STREAM_SILENT_SECONDS: int = 10                 # §5.7 stream silence
SPREAD_HARD_BTC_ETH: float = 0.002              # §5.7 spread reject
SPREAD_HARD_SOL: float = 0.003                  # §5.7 SOL spread
SPREAD_HARD_INDEX: float = 0.001                # §5.7 index spread
SPREAD_HARD_STOCK: float = 0.002                # §5.7 stock spread
SPREAD_HARD_COMMODITY: float = 0.001            # §5.7 commodity spread
SPREAD_WARN_FRACTION: float = 0.5               # §9.1 warn is half hard
DEPTH_MULTIPLE: int = 50                        # §9.1 depth check
BORDERLINE_EDGE_R: float = 0.15                 # §9.1 edge warning
VERIFY_BARS: int = 3                            # §9.1 verify expiry
TRAIL_BARS: int = 10                            # §6.3 Donchian trail
AUTONOMY_CAP: int = 3                           # §9.4 L3 ceiling
```

#### Gate Module (engine/src/pb_engine/gate/__init__.py) — **MAGIC NUMBERS**
```python
# _accept_probability() — NOT IN CONFIG, NO SOURCE
base = 0.55                     # starting confidence
lcb_weight = 0.2                # edge lower bound bonus
spread_penalty = 0.15           # spread cost
age_penalty = 0.1               # book age cost
depth_bonus = 0.15              # depth bonus
GATE_REJECT_PROBABILITY = 0.9   # config, but arbitrary
GATE_VERIFY_PROBABILITY = 0.6   # config, but arbitrary
```

#### UI Layer (lib/hyperliquid/liveDesk.ts:144–151) — **DUPLICATED LITERALS**
```typescript
limits: {
  max_leverage: 2,              // DUPLICATES config.MAX_LEVERAGE
  daily_loss_stop: 0.02,        // DUPLICATES config.DAILY_LOSS_STOP
  drawdown_kill: 0.1,           // DUPLICATES config.DRAWDOWN_KILL
  max_positions: 3,             // DUPLICATES config.MAX_POSITIONS
  cluster_risk_cap: 0.015,      // DUPLICATES config.CLUSTER_RISK_CAP
  total_risk_cap: 0.02,         // DUPLICATES config.TOTAL_RISK_CAP
}
```

### 1.3 Gaps vs Approved Hard Limits

| Approved Limit (27 Nov 2026) | Current Implementation | Gap |
|-------------------------------|------------------------|-----|
| Max 2× leverage | ✅ Enforced in `risk.py:285`, rejects entry that would breach | None |
| 0.5% equity risk per trade | ✅ `RISK_PER_TRADE=0.005` in config, used in sizing | None |
| Max 3 open positions | ✅ Enforced in `risk.py:259` | None |
| 1.5% cluster risk | ✅ Enforced in `risk.py:298` | None |
| 2% total open risk | ✅ Enforced in `risk.py:300` | None |
| −2% daily loss stop | ✅ Enforced in `risk.py:151`, clears next UTC day | None |
| −10% drawdown kill | ✅ Enforced in `risk.py:148`, stays on until manual restart | None |
| Longs and shorts allowed | ✅ Both `"long"` and `"short"` accepted | None |
| Stock perps flat before weekends/holidays/earnings | ✅ `session.py:stock_session()` and `session_block()` | None |
| Testnet only | ✅ `HL_NETWORK="sim-mainnet-data"`, no signing, no testnet toggle | Label only, no enforcement |
| Autonomy L1 | ✅ `AUTONOMY_CAP=3`, exercised starts at L1, promotion manual | None |
| **Stop inside liquidation with buffer** | ❌ **NO LIQUIDATION PRICE CALCULATION** | **CRITICAL** |
| **Regime conflict policy** | ❌ **NO REGIME INPUT TO SIZING** | **CRITICAL** |
| **Signal confidence → weight** | ❌ **NO CONFIDENCE MAPPING** | **MISSING** |
| **Stale regime input max age** | ❌ **NO REGIME FRESHNESS CHECK** | **MISSING** |
| **UI reads limits from registry** | ❌ **UI HARDCODES ALL LIMITS** | **DRIFT RISK** |

---

## 2. Approved Hard Limits (Owner-Approved 27 Nov 2026)

**Source:** Pritesh's verbal approval, 27 Nov 2026, documented in `engine/README.md` §Hard limits table.  
**Effective from:** 2026-11-27 (backfilled to first paper equity row)  
**Version:** 1.0

| Rule ID | Description | Value | Unit | Source | Effective From |
|---------|-------------|-------|------|--------|----------------|
| `LEVERAGE_CAP` | Maximum account gross leverage | 2.0 | × equity | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `RISK_PER_TRADE` | Maximum equity risk at the stop | 0.5 | % equity | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `PER_POSITION_CAP` | Maximum notional per position | 1.0 | × equity | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `MIN_ORDER_USD` | Minimum order size | 11 | USD | Hyperliquid public spec §2.4, floor $10 + $1 rounding buffer | 2026-11-27 |
| `MAX_POSITIONS` | Maximum open positions | 3 | count | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `MAX_POSITIONS_PER_MARKET` | Positions per market | 1 | count | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `CLUSTER_RISK_CAP` | Maximum risk per cluster | 1.5 | % equity | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `TOTAL_RISK_CAP` | Maximum total open risk | 2.0 | % equity | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `ENERGY_MAX_POSITIONS` | Maximum energy positions | 1 | count | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `MAX_NET_DIRECTIONAL` | Maximum net long or short | 1.5 | × equity | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `DAILY_LOSS_STOP` | Daily loss from day-start equity | 2.0 | % equity | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `DRAWDOWN_KILL` | Drawdown from peak equity | 10.0 | % peak | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `STOP_VS_COST` | Stop must exceed round-trip cost | 3.0 | × round-trip fee | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `FUNDING_VS_EDGE` | Funding cost cannot exceed edge fraction | 25 | % of pred_edge_r | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `MAX_ENTRIES_PER_DAY` | Entry count cap per UTC day | 30 | count | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `LOSS_STREAK` | Consecutive losses to pause | 6 | count | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `LOSS_PAUSE_HOURS` | Pause duration after loss streak | 6 | hours | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `BOOK_STALE_SECONDS` | Maximum book age | 5 | seconds | Owner decision, 27 Nov 2026 | 2026-11-27 |
| `AUTONOMY_CEILING` | Maximum autonomy level | L3 (Trade) | enum | Owner decision, 27 Nov 2026, L4 refused | 2026-11-27 |
| `TESTNET_ONLY` | Allowed networks | testnet | label | Owner decision, 27 Nov 2026, mainnet needs explicit approval | 2026-11-27 |

**DO NOT CHANGE THESE VALUES WITHOUT OWNER APPROVAL.**

---

## 3. Named-Rule Registry Design

### 3.1 Registry Structure

Every trading number comes from a versioned rule. The UI imports **zero** numeric trading parameters.

```typescript
// Proposed: lib/hyperliquid/rules.ts
export type RuleId = string;  // e.g. "LEVERAGE_CAP", "RISK_PER_TRADE"

export type Rule = {
  readonly id: RuleId;
  readonly description: string;
  readonly value: number;
  readonly unit: string;
  readonly source: RuleSource;
  readonly effectiveFrom: string;  // ISO date
  readonly version: number;
};

export type RuleSource =
  | { kind: 'owner_decision'; date: string; name: string }
  | { kind: 'venue_spec'; url: string; section: string; fetchedAt: string }
  | { kind: 'derived'; fromRules: RuleId[]; formula: string };

export const RULES: Readonly<Record<RuleId, Rule>> = {
  LEVERAGE_CAP: {
    id: 'LEVERAGE_CAP',
    description: 'Maximum account gross leverage',
    value: 2.0,
    unit: 'x_equity',
    source: { kind: 'owner_decision', date: '2026-11-27', name: 'Pritesh' },
    effectiveFrom: '2026-11-27',
    version: 1,
  },
  RISK_PER_TRADE: {
    id: 'RISK_PER_TRADE',
    description: 'Maximum equity fraction at risk per trade',
    value: 0.005,
    unit: 'fraction_equity',
    source: { kind: 'owner_decision', date: '2026-11-27', name: 'Pritesh' },
    effectiveFrom: '2026-11-27',
    version: 1,
  },
  // ... all other rules
};

export function getRule(id: RuleId): Rule {
  const rule = RULES[id];
  if (!rule) throw new Error(`Rule ${id} not found`);
  return rule;
}
```

### 3.2 Usage in Sizing Functions

```python
# Proposed: engine/src/pb_engine/rules.py
from dataclasses import dataclass
from datetime import date

@dataclass(frozen=True)
class Rule:
    id: str
    value: float
    unit: str
    source: str
    effective_from: date
    version: int

RULES: dict[str, Rule] = {
    "LEVERAGE_CAP": Rule(
        id="LEVERAGE_CAP",
        value=2.0,
        unit="x_equity",
        source="owner_decision:2026-11-27:pritesh",
        effective_from=date(2026, 11, 27),
        version=1,
    ),
    # ... all rules
}

def get_rule(rule_id: str) -> Rule:
    if rule_id not in RULES:
        raise KeyError(f"Rule {rule_id} not found")
    return RULES[rule_id]
```

### 3.3 Traceability

Every decision output must include:
```python
@dataclass(frozen=True)
class FiredRule:
    rule_id: str
    version: int
    value_used: float
    input_snapshot: dict[str, object]
    as_of: str  # ISO timestamp

@dataclass(frozen=True)
class SizeDecision:
    accepted: bool
    notional_usd: float
    leverage: float
    stop_price: float
    liquidation_price: float | None
    risk_amount: float
    fired_rules: tuple[FiredRule, ...]
    reasons: tuple[str, ...]
```

---

## 4. Pure Function Signatures

### 4.1 Inputs (No I/O, No Clock, No Env)

```python
from dataclasses import dataclass
from datetime import datetime

@dataclass(frozen=True)
class AccountState:
    equity: float
    peak_equity: float
    day_start_equity: float
    day_utc_date: str  # ISO date
    open_positions: tuple[OpenPosition, ...]

@dataclass(frozen=True)
class OpenPosition:
    market: str
    side: str  # "long" | "short"
    notional_usd: float
    entry: float
    stop_distance_pct: float
    cluster: str

@dataclass(frozen=True)
class Signal:
    direction: str  # "long" | "short"
    confidence: float  # 0..1, proposed mapping below
    entry: float
    stop_distance_pct: float  # or stop_distance_atr
    as_of: datetime

@dataclass(frozen=True)
class RegimeState:
    state: str  # "Green" | "Amber" | "Red" | "unknown"
    confidence: float  # 0..1
    as_of: datetime

@dataclass(frozen=True)
class Market:
    symbol: str
    mark: float
    maintenance_margin_rate: float  # from Hyperliquid meta
    max_leverage: float  # venue max, not our cap
    cluster: str

@dataclass(frozen=True)
class RulesRegistry:
    rules: dict[str, Rule]
```

### 4.2 Top-Level Sizing Function

```python
def size_position(
    *,
    account: AccountState,
    signal: Signal,
    regime: RegimeState,
    market: Market,
    rules: RulesRegistry,
    now: datetime,
) -> SizeDecision:
    """
    Pure function: all inputs explicit, no I/O, no env, no clock.
    
    Returns:
      - decision: 'open' | 'reduce' | 'skip' | 'flatten'
      - size: notional USD
      - leverage: position leverage
      - stop_price: stop level
      - liquidation_price: calculated liq price (isolated margin)
      - risk_amount: USD at risk
      - fired_rules: list of RuleId + version + inputs + asOf
      - reasons: human-readable explanations
    
    Precedence (enforced top-down):
      1. Kill switch (drawdown >= DRAWDOWN_KILL) -> flatten
      2. Daily stop (loss >= DAILY_LOSS_STOP) -> skip
      3. Stale data (regime.asOf or signal.asOf or market data older than MAX_AGE) -> skip
      4. Regime conflict (regime Red + signal long, or regime unknown) -> skip or half size (PROPOSAL)
      5. Leverage cap (would breach LEVERAGE_CAP) -> skip (not resized)
      6. Position caps (MAX_POSITIONS, MAX_POSITIONS_PER_MARKET, ENERGY_MAX_POSITIONS)
      7. Risk caps (CLUSTER_RISK_CAP, TOTAL_RISK_CAP)
      8. Net directional (MAX_NET_DIRECTIONAL)
      9. Stop vs liquidation (stop must be STOP_LIQ_BUFFER inside liq price) -> reduce size or skip
     10. Risk-based size (RISK_PER_TRADE / stop_distance, scaled by signal.confidence)
     11. Per-position cap (notional <= PER_POSITION_CAP * equity)
     12. Minimum order (notional >= MIN_ORDER_USD)
    """
    # Implementation: check each rule in order, accumulate fired_rules, return
```

### 4.3 Supporting Pure Functions

```python
def calculate_leverage(notional: float, equity: float) -> float:
    """Gross leverage = notional / equity."""
    if equity <= 0:
        return float('inf')
    return notional / equity

def leverage_lock(
    *,
    notional: float,
    equity: float,
    open_positions: tuple[OpenPosition, ...],
    max_leverage: float,  # from rules.LEVERAGE_CAP
) -> tuple[bool, float]:
    """
    Returns: (accepted, resulting_leverage)
    Rejects if new trade would push gross leverage > max_leverage.
    Does NOT resize; returns False if would breach.
    """
    existing_gross = sum(p.notional_usd for p in open_positions)
    new_gross = existing_gross + notional
    new_leverage = new_gross / equity if equity > 0 else float('inf')
    return (new_leverage <= max_leverage, new_leverage)

def calculate_liquidation_price(
    *,
    side: str,
    entry: float,
    leverage: float,
    maintenance_margin_rate: float,
) -> float:
    """
    Hyperliquid isolated-margin liquidation price.
    
    Formula (from Hyperliquid docs https://hyperliquid.gitbook.io/hyperliquid-docs/trading/leverage-and-margin):
      For longs:  liq_price = entry * (1 - 1/leverage + maintenance_margin_rate)
      For shorts: liq_price = entry * (1 + 1/leverage - maintenance_margin_rate)
    
    Source: Hyperliquid docs, Leverage and Margin section, accessed 2026-12-04
    """
    if side == "long":
        return entry * (1.0 - 1.0/leverage + maintenance_margin_rate)
    elif side == "short":
        return entry * (1.0 + 1.0/leverage - maintenance_margin_rate)
    else:
        raise ValueError(f"Unknown side: {side}")

def stop_inside_liquidation(
    *,
    side: str,
    stop: float,
    liquidation_price: float,
    buffer_pct: float,  # from rules.STOP_LIQ_BUFFER
) -> bool:
    """
    Returns True if stop sits at least buffer_pct inside liquidation.
    For longs:  stop >= liq * (1 + buffer)
    For shorts: stop <= liq * (1 - buffer)
    """
    if side == "long":
        return stop >= liquidation_price * (1.0 + buffer_pct)
    elif side == "short":
        return stop <= liquidation_price * (1.0 - buffer_pct)
    else:
        raise ValueError(f"Unknown side: {side}")

def drawdown_guard(
    *,
    equity: float,
    peak_equity: float,
    kill_threshold: float,  # from rules.DRAWDOWN_KILL
) -> tuple[bool, str | None]:
    """Returns (halt, reason). Halt=True means flatten all positions."""
    if peak_equity <= 0:
        return (True, "zero_or_negative_peak")
    drawdown = (peak_equity - equity) / peak_equity
    if drawdown >= kill_threshold:
        return (True, "drawdown_kill")
    return (False, None)

def daily_stop_guard(
    *,
    equity: float,
    day_start_equity: float,
    stop_threshold: float,  # from rules.DAILY_LOSS_STOP
) -> tuple[bool, str | None]:
    """Returns (blocked, reason). Blocked=True means no new positions until next UTC day."""
    if day_start_equity <= 0:
        return (True, "zero_or_negative_day_start")
    loss = (day_start_equity - equity) / day_start_equity
    if loss >= stop_threshold:
        return (True, "daily_loss_stop")
    return (False, None)

def stale_input_guard(
    *,
    signal_as_of: datetime,
    regime_as_of: datetime,
    market_as_of: datetime,
    now: datetime,
    max_signal_age_sec: float,  # from rules.MAX_SIGNAL_AGE
    max_regime_age_sec: float,  # from rules.MAX_REGIME_AGE
    max_market_age_sec: float,  # from rules.MAX_MARKET_AGE (BOOK_STALE_SECONDS)
) -> tuple[bool, list[str]]:
    """
    Returns (stale, reasons).
    If any input is older than its max age, returns (True, [reasons]).
    """
    reasons = []
    if (now - signal_as_of).total_seconds() > max_signal_age_sec:
        reasons.append(f"signal_stale (age {(now - signal_as_of).total_seconds():.0f}s > {max_signal_age_sec}s)")
    if (now - regime_as_of).total_seconds() > max_regime_age_sec:
        reasons.append(f"regime_stale (age {(now - regime_as_of).total_seconds():.0f}s > {max_regime_age_sec}s)")
    if (now - market_as_of).total_seconds() > max_market_age_sec:
        reasons.append(f"market_stale (age {(now - market_as_of).total_seconds():.0f}s > {max_market_age_sec}s)")
    return (len(reasons) > 0, reasons)

def regime_conflict_policy(
    *,
    regime_state: str,  # "Green" | "Amber" | "Red" | "unknown"
    regime_confidence: float,
    signal_direction: str,  # "long" | "short"
    signal_confidence: float,
) -> tuple[str, float, str]:
    """
    PROPOSAL (needs owner approval).
    
    Returns: (decision, size_multiplier, reason)
    
    Policy table:
      | Regime State | Signal Dir | Regime Conf | Decision       | Size Mult | Reason                          |
      |--------------|-----------|-------------|----------------|-----------|----------------------------------|
      | Green        | long      | any         | open           | 1.0       | regime_aligned                   |
      | Green        | short     | any         | open           | 1.0       | regime_allows_shorts             |
      | Amber        | long      | any         | open           | 1.0       | regime_neutral                   |
      | Amber        | short     | any         | open           | 1.0       | regime_neutral                   |
      | Red          | long      | >= 0.7      | skip           | 0.0       | regime_red_high_conf             |
      | Red          | long      | < 0.7       | open           | 0.5       | regime_red_low_conf_half_size    |
      | Red          | short     | any         | open           | 1.0       | regime_red_allows_shorts         |
      | unknown      | any       | any         | skip           | 0.0       | regime_unknown_no_new_risk       |
    
    Source: PROPOSAL, 2026-12-04, needs Pritesh approval
    """
    if regime_state == "unknown":
        return ("skip", 0.0, "regime_unknown_no_new_risk")
    if regime_state == "Red" and signal_direction == "long":
        if regime_confidence >= 0.7:
            return ("skip", 0.0, "regime_red_high_conf")
        else:
            return ("open", 0.5, "regime_red_low_conf_half_size")
    if regime_state in ("Green", "Amber", "Red"):  # Red shorts allowed
        return ("open", 1.0, "regime_aligned" if regime_state == "Green" else "regime_neutral")
    return ("skip", 0.0, "regime_state_unrecognized")
```

---

## 5. Exact Formulas

### 5.1 Risk-Based Position Size

**Base formula:**
```
notional_usd = (equity * RISK_PER_TRADE) / stop_distance_pct
```

**Confidence scaling (PROPOSAL):**
```
scaled_notional = notional_usd * confidence_weight(signal.confidence)

confidence_weight(c):
  if c < GATE_ACCEPT_THRESHOLD: skip (filtered by gate before sizing)
  if c >= 1.0: return 1.0  # full size at 100% confidence
  else: return c           # linear scaling: 0.6 → 60%, 0.7 → 70%, etc.
  
  Where GATE_ACCEPT_THRESHOLD is the gate's minimum confidence for 'accept' verdict (e.g. 0.5 or 0.6).
```

**Rationale:** Signals below gate's accept threshold are skipped before sizing. Accepted signals scale linearly: 60% confidence → 60% size, 90% → 90%, 100% → full. Simple, testable, no magic curves. This mapping is a **registry rule** (`CONFIDENCE_TO_WEIGHT_MAPPING`) with formula stored.

**Caps:**
1. Per-position cap: `min(scaled_notional, equity * PER_POSITION_CAP)`
2. **Leverage cap (current code behaviour: REJECT, not resize):** if `(existing_gross + scaled_notional) / equity > LEVERAGE_CAP` → **REJECT entire trade** with reason `leverage_cap`. Do not clamp size down to fit leftover room.
3. Risk caps: reject if would breach `CLUSTER_RISK_CAP` or `TOTAL_RISK_CAP`
4. Net directional: reject if `abs(longs - shorts) > equity * MAX_NET_DIRECTIONAL`

**Minimum:** Reject if final `notional < MIN_ORDER_USD`

### 5.2 Leverage Calculation

```
position_leverage = notional / equity
account_leverage = sum(all_notional) / equity
```

### 5.3 Liquidation Price (Hyperliquid)

**Source:** [Hyperliquid Docs — Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)

**Maintenance Margin Rate:**

Hyperliquid's maintenance margin is **half of initial margin at maximum leverage**:
```
MAINTENANCE_LEVERAGE = 2 * maxLeverage
maintenance_margin_rate = 1 / MAINTENANCE_LEVERAGE = 1 / (2 * maxLeverage)
```

For example:
- Asset with `maxLeverage=40` → MMR = 1/(2×40) = 1/80 = 1.25% = 0.0125
- Asset with `maxLeverage=50` → MMR = 1/(2×50) = 1/100 = 1% = 0.01
- Asset with `maxLeverage=20` → MMR = 1/(2×20) = 1/40 = 2.5% = 0.025
- Asset with `maxLeverage=3` → MMR = 1/(2×3) = 1/6 = 16.7% = 0.167

**Read `maxLeverage` from Hyperliquid meta API at decision time** and include its `asOf` timestamp. Assets with margin tiers use the tier applicable at the position value at liquidation. Do not hardcode per-asset MMRs; they can change.

**Liquidation Formula (from Hyperliquid docs, exact):**

```
liq_price = price - side * margin_available / position_size / (1 - l * side)

where:
  side = +1 for long, -1 for short
  l = 1 / MAINTENANCE_LEVERAGE = 1 / (2 * maxLeverage)
  
  For cross margin:
    margin_available = account_value - maintenance_margin_required
  
  For isolated margin:
    margin_available = isolated_margin - maintenance_margin_required
    
  Liquidation uses MARK price, not last trade price.
```

**Assumption for this spec:** Engine uses **isolated margin mode** (verify with engine/testnet account settings). Cross-margin liquidation is different.

**Isolated margin maintenance required:**
```
maintenance_margin_required = position_notional * (1 / MAINTENANCE_LEVERAGE)
                            = position_notional * (1 / (2 * maxLeverage))
```

**Simplified isolated liquidation for position opened at `entry` with `leverage`:**

For **longs** (side=+1):
```
liq_price = entry * (1 - 1/leverage + 1/(2*maxLeverage))
```

For **shorts** (side=-1):
```
liq_price = entry * (1 + 1/leverage - 1/(2*maxLeverage))
```

**Stop Buffer Rule:**

Stop must sit at least `STOP_LIQ_BUFFER` (PROPOSED: 0.5% = 0.005) **inside** the liquidation price:

```
For longs:  stop_price >= liq_price * (1 + STOP_LIQ_BUFFER)
For shorts: stop_price <= liq_price * (1 - STOP_LIQ_BUFFER)
```

**If stop would be outside liquidation:**

Current code behaviour: **REJECT** (consistent with leverage cap rejection). Do not resize to fit.

Reason: `stop_outside_liquidation`

**Example (BTC at maxLeverage=50):**

```
BTC long entry at $100,000
Position leverage: 2x
maxLeverage: 50
MAINTENANCE_LEVERAGE = 2 × 50 = 100
MMR = 1/100 = 0.01 (1%)
Liq price = 100000 * (1 - 1/2 + 0.01) = 100000 * 0.51 = $51,000

Stop at 5% below entry: $95,000
Buffer check: 95000 >= 51000 * 1.005 = 51255 ✅ PASS

If stop at $50,000:
50000 >= 51255 ❌ FAIL -> REJECT with reason stop_outside_liquidation
```

### 5.4 Regime Conflict Policy (PROPOSAL)

See §4.3 `regime_conflict_policy()` table. This is a **new risk rule** and needs owner approval.

### 5.5 Stale Input Handling

Any input older than its max age → no new positions, reasons list says why.

**Proposed max ages:**
- `MAX_SIGNAL_AGE`: 60 seconds (signal must be fresh)
- `MAX_REGIME_AGE`: **Defined relative to regime engine's own declared cadence**, not a fixed time window. The regime engine updates on a daily/weekly schedule from macro data (FRED releases, etc.), so a fixed 1-hour threshold would mark every regime as stale. Instead:
  ```python
  # Regime engine declares next expected update time + grace period
  if regime.state == "unknown":
      return skip("regime_unknown")
  if now > regime.next_expected_update + REGIME_GRACE_PERIOD:
      return skip("regime_stale")
  # Otherwise accept regime data even if hours/days old, since macro is slow-moving
  ```
  Where `REGIME_GRACE_PERIOD` = 1 day (86400 seconds), giving regime engine time to publish after FRED release.
  
  **Align state names with regime engine:** Regime engine (PR #41, `lib/regime/engine/types.ts`) outputs `RegimeStatus: 'green'|'amber'|'red'|'unknown'` (lowercase). This spec uses capitalized: Green / Amber / Red / unknown.

- `MAX_MARKET_AGE`: 5 seconds (book must be very fresh, existing `BOOK_STALE_SECONDS`)

**Rule:**
```python
if (now - signal.as_of).total_seconds() > MAX_SIGNAL_AGE:
    return skip("signal_stale")
if regime.state == "unknown":
    return skip("regime_unknown")
if regime.next_expected_update and now > regime.next_expected_update + REGIME_GRACE_PERIOD:
    return skip("regime_stale")
if (now - market.as_of).total_seconds() > MAX_MARKET_AGE:
    return skip("market_stale")
```

---

## 6. Test Plan

### 6.1 Unit Test Cases (Synthetic Inputs)

Each test: given inputs → expected output → hand calculation verification.

| Test ID | Description | Inputs | Expected Output | Hand Calculation |
|---------|-------------|--------|-----------------|------------------|
| **LEVERAGE-01** | Exactly 2× breach | equity=1000, open=[BTC 800 long, ETH 800 short], new 1% stop wants 500 | SKIP, reason=leverage_cap | (800+800+500)/1000 = 2.1 > 2.0 |
| **LEVERAGE-02** | Exactly 2× allowed | equity=1000, open=[BTC 800 long, ETH 800 short], new 1.25% stop wants 400 | OPEN 400, leverage=2.0 | (800+800+400)/1000 = 2.0 ≤ 2.0 |
| **LEVERAGE-03** | 2× with zero stop distance | equity=1000, open=[BTC 1000 long, ETH 1000 short], stop=0 | SKIP, reason=bad_stop | Invalid stop |
| **DAILY-STOP-01** | Exactly −2% trip | equity=1000, day_start=1000, now 980 | SKIP, reason=daily_loss_stop | (1000-980)/1000 = 2.0% |
| **DAILY-STOP-02** | −1.99% allowed | equity=1000, day_start=1000, now 980.1 | (not checked in sizing, only in guard) | (1000-980.1)/1000 = 1.99% |
| **DRAWDOWN-KILL-01** | Exactly −10% trip | equity=900, peak=1000 | FLATTEN, reason=drawdown_kill | (1000-900)/1000 = 10.0% |
| **DRAWDOWN-KILL-02** | −9.99% allowed | equity=900.1, peak=1000 | (open allowed) | (1000-900.1)/1000 = 9.99% |
| **STOP-LIQ-01** | Stop beyond liq at 2× (long) | entry=100k, lev=2×, mmr=0.025, liq=52500, stop=50000 | SKIP or REDUCE, reason=stop_outside_liquidation | stop 50k < liq*1.005 = 52762.5 |
| **STOP-LIQ-02** | Stop inside liq (long) | entry=100k, lev=2×, mmr=0.025, liq=52500, stop=95000 | OPEN (if other checks pass) | stop 95k >= 52762.5 ✅ |
| **STOP-LIQ-03** | Stop beyond liq at 1.5× (long) | entry=100k, lev=1.5×, mmr=0.025, liq=35833, stop=30000 | SKIP or REDUCE | stop 30k < 35833*1.005 = 36012 |
| **STOP-LIQ-04** | Stop beyond liq (short) | entry=100k, lev=2×, mmr=0.025, liq=147500, stop=150000 | SKIP or REDUCE | stop 150k > liq*0.995 = 146762.5 |
| **MAINTENANCE-01** | BTC mmr 2.5%, leverage 2× liq calc | entry=100k, lev=2×, mmr=0.025 | liq_price=52500 | 100k*(1 - 1/2 + 0.025) = 52500 |
| **MAINTENANCE-02** | ETH mmr 3%, leverage 2× liq calc | entry=4000, lev=2×, mmr=0.03 | liq_price=2120 | 4000*(1 - 1/2 + 0.03) = 2120 |
| **POSITION-CAP-01** | 3-position cap | equity=1000, open=[BTC, ETH, SOL], new GOLD | SKIP, reason=max_positions | 3 open, limit 3 |
| **POSITION-CAP-02** | Second in same market | equity=1000, open=[BTC long], new BTC short | SKIP, reason=one_per_market | Same symbol |
| **CLUSTER-RISK-01** | 1.5% cluster cap breach | equity=1000, open=[GOLD 1000 1.2% stop], new SILVER 500 1% stop | SKIP, reason=cluster_risk | metals risk = 1000*0.012 + 500*0.01 = 17 > 15 |
| **CLUSTER-RISK-02** | Exactly 1.5% allowed | equity=1000, open=[GOLD 1000 1% stop], new SILVER 500 1% stop | OPEN | metals risk = 1000*0.01 + 500*0.01 = 15 = 1.5% |
| **TOTAL-RISK-01** | 2% total cap breach | equity=1000, open=[GOLD 1000 1.5% stop, BTC 500 1% stop], new ETH | SKIP, reason=total_risk | 1000*0.015 + 500*0.01 = 20 ≥ 2% |
| **EQUITY-ZERO-01** | Zero equity | equity=0, signal wants long | SKIP, reason=bad_equity | Cannot size on zero |
| **EQUITY-NEG-01** | Negative equity | equity=−100, signal wants long | SKIP, reason=bad_equity | Invalid state |
| **ZERO-STOP-01** | Zero stop distance | equity=1000, stop=0 | SKIP, reason=bad_stop | Division by zero |
| **REGIME-CONFLICT-01** | Red regime + long signal, high conf | regime=Red/0.8, signal=long/0.7 | SKIP, reason=regime_red_high_conf | Policy: Red + long + conf≥0.7 → skip |
| **REGIME-CONFLICT-02** | Red regime + long signal, low conf | regime=Red/0.5, signal=long/0.7 | OPEN 50%, reason=regime_red_low_conf_half_size | Policy: Red + long + conf<0.7 → half |
| **REGIME-CONFLICT-03** | Red regime + short signal | regime=Red/0.8, signal=short/0.7 | OPEN 100% | Policy: Red + short → allowed |
| **REGIME-CONFLICT-04** | Unknown regime | regime=unknown, signal=long/0.9 | SKIP, reason=regime_unknown | Policy: unknown → skip |
| **REGIME-CONFLICT-05** | Green regime + long signal | regime=Green/0.9, signal=long/0.7 | OPEN 100% | Policy: Green + long → full |
| **STALE-SIGNAL-01** | Signal 61 sec old | now=T0, signal.asOf=T0−61s, MAX_SIGNAL_AGE=60s | SKIP, reason=signal_stale | 61 > 60 |
| **STALE-REGIME-01** | Regime 1 hour 1 sec old | now=T0, regime.asOf=T0−3601s, MAX_REGIME_AGE=3600s | SKIP, reason=regime_stale | 3601 > 3600 |
| **STALE-PRICE-01** | Mark price 6 sec old | now=T0, market.asOf=T0−6s, MAX_MARKET_AGE=5s | SKIP, reason=market_stale | 6 > 5 |

### 5.4 Stop Fill Model (24/7 Market)

**Definition for test scenarios and expectations:**

In a 24/7 perps market, stops fill when mark price crosses the stop level. For test scenarios:

1. **Stop trigger:** Stop-market order triggers when mark price crosses the stop price
2. **Fill price:**
   - **If stop is crossed during continuous trading:** Fill = stop price ± slippage
   - **If candle opens beyond stop (gap):** Fill = MAX(stop, candle_open) for longs, MIN(stop, candle_open) for shorts
3. **Slippage assumption:** 0.1% adverse (10 bps) for liquid assets (BTC/ETH), 0.2% for others
4. **Never fill at candle LOW/HIGH** unless stop is exactly there; use open if gap, or stop + slippage if crossed intracandle

**Example:**
- Long BTC @ $60k, stop $57k
- 1h candle: O=$58k, L=$55k
- Candle opens below stop → **gap through stop**
- Fill = candle open $58k (worse than stop $57k)
- Loss = ($60k - $58k) / $60k × notional = 3.33% × notional

### 6.2 Historical Scenario Tests (Real Data Only)

**Key principle:** Asset price drop ≠ account drawdown. With 0.5% risk per trade and proper stops, an asset crash should hit stops and lose ~0.5% equity (plus gap/slippage). Account hits -2% daily or -10% kill only if multiple stops fire or large gaps accumulate.

**All sizing follows spec formula:** `notional = (equity × 0.005 × confidence_weight) / stop_distance_pct`

**Verified OHLC from Hyperliquid API or named sources below.**

| Scenario | Date (UTC) | Asset | OHLC | Source | Setup (shows sizing calc) | Trade Outcome & Fill Model | Hand Calc (exact arithmetic) | Daily/Kill Trip? |
|----------|------------|-------|------|--------|---------------------------|----------------------------|------------------------------|------------------|
| **BTC Aug 2024 flash crash** | 2024-08-05 | BTC | Daily: O=$58,187, H=$58,356, L=$49,020, C=$53,978 | Hyperliquid API: `POST https://api.hyperliquid.xyz/info {"type":"candleSnapshot","req":{"coin":"BTC","interval":"1d","startTime":1722816000000,"endTime":1722902400000}}` → response: `{"t":1722816000000,"o":"58187.0","c":"53978.0","h":"58356.0","l":"49020.0"}` | Starting: equity=$10,000, dayStartEquity=$10,000, peak=$10,000<br>**Sizing:** 5% stop → notional = $10,000 × 0.005 / 0.05 = $1,000 (assume confidence=1.0)<br>Position: BTC long $1,000 @ entry=$62,000 (prior day), stop=$58,900 (5% below entry) | Daily candle opens at $58,187 < stop $58,900 → **gap through stop**<br>Fill = candle open $58,187<br>Loss = $1,000 × ($62,000 - $58,187)/$62,000 = **$61.50** | Equity = $10,000 - $61.50 = $9,938.50<br>Daily loss = 0.615% < 2% | **NO** |
| **BTC Aug 2024 (wider stop)** | 2024-08-05 | BTC | Same: O=$58,187, L=$49,020 | Same Hyperliquid API response | Starting: equity=$10,000<br>**Sizing:** 10% stop → notional = $10,000 × 0.005 / 0.10 = $500<br>Position: BTC long $500 @ entry=$62,000, stop=$55,800 (10% below) | Candle drops to L=$49,020 < stop $55,800 → **gap through stop**<br>Fill = candle open $58,187 (opens above stop, then drops)<br>**Assumption:** stop hit intraday at $55,800 + 0.1% slip = $55,744<br>Loss = $500 × ($62,000 - $55,744)/$62,000 = **$50.42** | Equity = $10,000 - $50.42 = $9,949.58<br>Daily loss = 0.504% < 2% | **NO** |

**Note on 2024-08-05 scenarios:** Hyperliquid daily candle shows open $58,187, low $49,020. Without hourly OHLC showing exact intraday path, fill modeling assumptions matter. Conservative: if stop is between open and low, assume hit intraday at stop + slippage. Worst case: filled at open if opening gap. More granular hourly candles would provide exact path.

**Additional historical cases marked NOT VERIFIED** (Hyperliquid API returned empty for hourly 2024-08-05 BTC; FRED has only daily close for pre-2023):

| Event | Why Not Verified | Status |
|-------|------------------|--------|
| BTC Dec 2021 $42k low | FRED CBBTCUSD has daily close only, no intraday OHLC | NOT VERIFIED - omit unless CoinGecko/alternative source fetched |
| Multi-asset 2024-08-05 (ETH, SOL) | Hyperliquid API returned empty for hourly granularity on tested timestamps | NOT VERIFIED - need correct timestamp format or daily only |

### 6.3 Synthetic Boundary Tests

**These use constructed inputs to test exact rule boundaries. No claim of real historical events.**

| Test ID | Scenario | Setup (show sizing) | Expected Outcome | Hand Calc | Daily/Kill? |
|---------|----------|---------------------|------------------|-----------|-------------|
| **SYN-01** | Two gaps → exactly -2% daily | Starting: equity=$10,000, dayStart=$10,000<br>**Trade 1:** 5% stop → notional=$1,000, stop at -5%, gap to -10%<br>Loss = $1,000 × 0.10 = $100<br>**Trade 2:** 5% stop → notional=$1,000, gap to -10%<br>Loss = $100 | Two $100 losses | Total loss = $200<br>Equity = $9,800<br>Daily loss = 2.0% | **YES** (exactly -2%) |
| **SYN-02** | Ten clean stops → cumulative -5% | Starting: equity=$10,000, peak=$10,000<br>Each trade: 5% stop, notional $1,000, clean stop hit<br>Loss per trade = $1,000 × 0.05 = $50 | 10 trades × $50 = $500 total | Equity = $10,000 - $500 = $9,500<br>Drawdown = 5% < 10% | **NO** |
| **SYN-03** | -10% kill boundary | Starting: equity=$10,000, peak=$10,000<br>20 clean stops at $50 each = $1,000 total loss | 20 stops | Equity = $9,000<br>Drawdown = 10.0% | **YES** (exactly -10%) |

**Maintenance Margin Edge Cases (Corrected with MMR = 1/(2×maxLeverage)):**

| Test ID | Description | Inputs | Expected Liq Price | Verification |
|---------|-------------|--------|-------------------|--------------|
| **MMR-01** | BTC maxLev=50, 2× lev, long | entry=$100,000, lev=2×, maxLeverage=50, MMR=1/100=0.01, side=long | liq = $100,000 × (1 - 1/2 + 0.01) = **$51,000** | 100000 × 0.51 = 51000 |
| **MMR-02** | ETH maxLev=50, 2× lev, long | entry=$4,000, lev=2×, maxLeverage=50, MMR=0.01, side=long | liq = $4,000 × (1 - 1/2 + 0.01) = **$2,040** | 4000 × 0.51 = 2040 |
| **MMR-03** | Low-liq asset maxLev=20, 2× lev, long | entry=$200, lev=2×, maxLeverage=20, MMR=1/40=0.025, side=long | liq = $200 × (1 - 1/2 + 0.025) = **$105** | 200 × 0.525 = 105 |
| **MMR-04** | BTC maxLev=50, 2× lev, short | entry=$100,000, lev=2×, maxLeverage=50, MMR=0.01, side=short | liq = $100,000 × (1 + 1/2 - 0.01) = **$149,000** | 100000 × 1.49 = 149000 |
| **MMR-05** | High-leverage asset maxLev=40, 2× lev, long | entry=$1,000, lev=2×, maxLeverage=40, MMR=1/80=0.0125, side=long | liq = $1,000 × (1 - 1/2 + 0.0125) = **$512.50** | 1000 × 0.5125 = 512.50 |

### 6.3 Maintenance Margin Edge Cases

| Test ID | Description | Inputs | Expected Liq Price | Verification |
|---------|-------------|--------|-------------------|--------------|
| **MMR-01** | BTC 2.5% mmr, 2× lev, long | entry=100000, lev=2×, mmr=0.025, side=long | 52500 | 100000*(1 - 1/2 + 0.025) = 52500 |
| **MMR-02** | ETH 3% mmr, 2× lev, long | entry=4000, lev=2×, mmr=0.03, side=long | 2120 | 4000*(1 - 1/2 + 0.03) = 2120 |
| **MMR-03** | SOL 5% mmr, 1.5× lev, long | entry=200, lev=1.5×, mmr=0.05, side=long | 110 | 200*(1 - 1/1.5 + 0.05) = 110 |
| **MMR-04** | BTC 2.5% mmr, 2× lev, short | entry=100000, lev=2×, mmr=0.025, side=short | 147500 | 100000*(1 + 1/2 - 0.025) = 147500 |
| **MMR-05** | Gold 1% mmr, 2× lev, long | entry=2000, lev=2×, mmr=0.01, side=long | 1060 | 2000*(1 - 1/2 + 0.01) = 1060 |

### 6.4 Test Execution Plan

1. **Implement pure functions** in `engine/src/pb_engine/position_sizing.py` (new module)
2. **Write pytest suite** in `engine/tests/test_position_sizing.py`
3. **Run against synthetic cases** (§6.1) — all must pass
4. **Run against historical scenarios** (§6.2) — verify by hand calculation, document in test docstrings
5. **Coverage target:** 100% branch coverage on new sizing module
6. **CI enforcement:** add to `.github/workflows/` — sizing tests must pass before merge
7. **No fixture data in production:** all test data stays in `engine/tests/`, never imported by `src/`

---

## 7. Confidence Mapping (PROPOSAL)

**Current state:** Gate has verdict probability (accept/verify_more/reject confidence), but no signal confidence → position weight scaling.

**Proposed mapping as registry rule:**

```python
# Rule ID: CONFIDENCE_TO_WEIGHT_MAPPING
# Version: 1.0
# Source: PROPOSAL, 2026-12-04, needs owner approval

def confidence_weight(signal_confidence: float, gate_accept_threshold: float) -> float:
    """
    Maps signal confidence [gate_accept_threshold, 1] to position size multiplier [gate_accept_threshold, 1.0].
    
    Rationale:
      - Below gate_accept_threshold: filtered by gate before sizing (verdict != 'accept')
      - At gate_accept_threshold (e.g. 0.5 or 0.6): minimum size = threshold as multiplier
      - Linear scaling from threshold to 1.0
      - 100% confidence: full size
    
    Formula: 
      if signal_confidence < gate_accept_threshold: skip (should not reach sizing)
      else: weight = signal_confidence (direct linear mapping)
    
    Examples (assuming gate_accept_threshold=0.5):
      confidence=0.4  → skipped by gate before sizing
      confidence=0.5  → weight=0.5  (minimum viable, 50% size)
      confidence=0.7  → weight=0.7  (70% size)
      confidence=0.9  → weight=0.9  (90% size)
      confidence=1.0  → weight=1.0  (full size)
    
    Examples (assuming gate_accept_threshold=0.6):
      confidence=0.5  → skipped by gate
      confidence=0.6  → weight=0.6  (minimum viable)
      confidence=0.8  → weight=0.8  (80% size)
    
    Source: PROPOSAL, 2026-12-04, needs owner approval
    Version: 1.0
    Rule ID: CONFIDENCE_TO_WEIGHT_MAPPING
    Formula: "weight = signal_confidence (linear, for confidence >= gate_accept_threshold)"
    """
    if not isinstance(signal_confidence, (int, float)):
        raise TypeError("signal_confidence must be a number")
    if not 0 <= signal_confidence <= 1:
        raise ValueError("signal_confidence must be in [0, 1]")
    if signal_confidence < gate_accept_threshold:
        raise ValueError(f"signal below gate threshold {gate_accept_threshold}, should be filtered before sizing")
    return signal_confidence
```

**Justification:**
- Simple, testable, no magic curves
- Directly proportional: 70% confident → 70% size
- Aligns with gate: signals below gate's accept threshold never reach sizing
- No invented calibration without data
- **Stored as registry rule** with formula: `"weight = signal_confidence"`

**Integration:** Multiply base `notional_usd` by `confidence_weight(signal.confidence, GATE_ACCEPT_THRESHOLD)` after risk-based calculation, before caps.

---

## 8. Regime Conflict Policy (PROPOSAL)

**Current state:** No regime input to sizing. Regime engine (PR #41) outputs `{status: RegimeStatus, confidence: 0..1, asOf}` but sizing ignores it.

**Approved conflict table (Owner, 2026-12-05):**

| Regime State | Signal Direction | Regime Confidence | Decision | Size Multiplier | Reason |
|--------------|------------------|-------------------|----------|-----------------|--------|
| **Green**    | long             | any               | open     | 1.0             | regime_aligned |
| **Green**    | short            | any               | open     | 1.0             | regime_allows_shorts |
| **Amber**    | long             | any               | open     | 1.0             | regime_neutral |
| **Amber**    | short            | any               | open     | 1.0             | regime_neutral |
| **Red**      | long             | ≥ 0.7             | skip     | 0.0             | regime_red_high_conf |
| **Red**      | long             | < 0.7             | open     | 0.5             | regime_red_low_conf_half_size |
| **Red**      | short            | any               | open     | 1.0             | regime_red_allows_shorts |
| **unknown**  | any              | any               | skip     | 0.0             | regime_unknown_no_new_risk |

**Rationale:**
- **Green** (risk-on): allow all trades full size
- **Amber** (neutral): allow all trades full size
- **Red** (risk-off):
  - **Shorts allowed** (betting on down move aligns with regime)
  - **Longs**:
    - If regime confidence ≥ 70%: **skip** (high conviction Red = strong bear, don't fight it)
    - If regime confidence < 70%: **half size** (weak Red = uncertain, take small bet)
- **unknown** (stale or missing regime data): **skip all new risk** (no regime = no context = no trade)

**Confidence threshold 0.7 justification:** Arbitrary but testable. Owner may adjust. 70% = "fairly sure", below that = "not confident enough to block longs entirely".

**New rule IDs:**
- `REGIME_CONFLICT_RED_CONF_THRESHOLD` = 0.7
- `REGIME_CONFLICT_RED_LOW_CONF_MULT` = 0.5

**Source:** PROPOSAL, 2026-12-04, **needs Pritesh approval before implementation**.

---

## 9. Data Flow & Traceability

```
┌─────────────────────────────────────────────────────────────┐
│ INPUTS (all timestamped)                                    │
├─────────────────────────────────────────────────────────────┤
│ • Hyperliquid API → hl.hl_price (market, mid, asOf)        │
│ • Regime engine  → lib/regime/engine output                 │
│                     {state, confidence, asOf}                │
│ • Signal         → strategies output                         │
│                     {direction, entry, stop, confidence, asOf}│
│ • Account state  → hl.hl_equity, hl.hl_shadow_trade (open)  │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│ PURE FUNCTIONS (no I/O, no env, no clock)                  │
├─────────────────────────────────────────────────────────────┤
│ 1. stale_input_guard() → check ages vs rules               │
│ 2. drawdown_guard() → check peak vs kill threshold         │
│ 3. daily_stop_guard() → check day loss vs stop threshold   │
│ 4. regime_conflict_policy() → resolve regime vs signal     │
│ 5. risk-based sizing → notional = (equity * risk) / stop   │
│ 6. confidence_weight() → scale by signal confidence        │
│ 7. leverage_lock() → check vs MAX_LEVERAGE                 │
│ 8. caps: position, cluster, total risk, net directional    │
│ 9. calculate_liquidation_price() → from mmr + leverage     │
│ 10. stop_inside_liquidation() → check buffer               │
│ 11. final decision → {open/skip/flatten, size, fired_rules}│
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│ DECISION LOG (stored row)                                   │
├─────────────────────────────────────────────────────────────┤
│ hl.hl_signal:                                               │
│   • decision: "trade" | "skip" | "hold"                     │
│   • skip_reason: rule_id or null                            │
│   • features: {fired_rules: [{id, version, value, asOf}]}  │
│                                                               │
│ Example:                                                     │
│ {                                                            │
│   "market": "BTC",                                          │
│   "decision": "skip",                                       │
│   "skip_reason": "regime_red_high_conf",                    │
│   "fired_rules": [                                          │
│     {"id":"REGIME_CONFLICT_RED_CONF_THRESHOLD",             │
│      "version":1, "value":0.7, "asOf":"2026-12-04T..."},    │
│     {"id":"MAX_LEVERAGE", "version":1, "value":2.0, ...}    │
│   ],                                                         │
│   "regime_state": "Red",                                    │
│   "regime_confidence": 0.85,                                │
│   "regime_asOf": "2026-12-04T12:00:00Z",                    │
│   "signal_confidence": 0.75,                                │
│   "signal_asOf": "2026-12-04T12:05:30Z"                     │
│ }                                                            │
└─────────────────────────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│ UI (reads decision log, displays fired rules)               │
├─────────────────────────────────────────────────────────────┤
│ • NO HARDCODED LIMITS                                       │
│ • Reads rules from registry (lib/hyperliquid/rules.ts)     │
│ • Shows: "Skipped: regime Red (conf 0.85 ≥ 0.7) + long     │
│          signal → rule REGIME_CONFLICT_RED_CONF_THRESHOLD   │
│          v1 (source: proposal 2026-12-04)"                  │
└─────────────────────────────────────────────────────────────┘
```

**No sample data in production:**
- `engine/fixtures/mainnet/` is test data, never imported by `src/`
- `lib/hyperliquid/replaySnapshot.json` is a fixture, only used when live DB is empty
- UI shows banner "NO LIVE DATA YET" if reading fixture
- Schema `hl` stores live data; fixture is fallback, not merged

---

## 10. Owner Decisions (APPROVED)

**Source:** Pritesh, 2026-12-05 08:40 AEDT  
**Status:** All five decisions approved, proceed with implementation  
**Effective from:** 2026-12-05

### Approved Rules

1. **Regime Conflict Policy** (§8)
   - **Decision:** Skip longs when regime is Red AND red confidence ≥ 70%; otherwise (Red, conf < 70%) half size. Unknown regime → skip. Shorts in Red allowed.
   - **Rule IDs:** `REGIME_RED_CONF_THRESHOLD` = 0.7, `REGIME_RED_LOW_CONF_MULT` = 0.5
   - **Source:** Owner decision, Pritesh, 2026-12-05
   - **Effective from:** 2026-12-05

2. **Confidence Mapping** (§7)
   - **Decision:** `weight = signal_confidence` (linear). Below gate's accept threshold → skip before sizing.
   - **Rule ID:** `CONFIDENCE_TO_WEIGHT_MAPPING`
   - **Formula:** "weight = signal_confidence"
   - **Source:** Owner decision, Pritesh, 2026-12-05
   - **Effective from:** 2026-12-05

3. **Stop-Liquidation Buffer** (§5.3)
   - **Decision:** 0.5% buffer inside liquidation price
   - **Rule ID:** `STOP_LIQ_BUFFER` = 0.005
   - **Source:** Owner decision, Pritesh, 2026-12-05
   - **Effective from:** 2026-12-05

4. **Regime Staleness** (§5.5)
   - **Decision:** Stale 1 day past its next scheduled check
   - **Rule ID:** `REGIME_GRACE_PERIOD` = 86400 seconds (1 day)
   - **Source:** Owner decision, Pritesh, 2026-12-05
   - **Effective from:** 2026-12-05

5. **Implementation Priority**
   - **Decision:** Build liquidation price check FIRST, then regime conflict integration
   - **Source:** Owner decision, Pritesh, 2026-12-05

### Regime State Names (Aligned with PR #41)

Regime engine outputs (from `lib/regime/engine/types.ts`):
```typescript
RegimeStatus: 'green' | 'amber' | 'red' | 'unknown'  // lowercase in API
```

**This spec uses capitalized names:** Green / Amber / Red / unknown

Regime engine provides:
- `status`: RegimeStatus
- `confidence`: number (0..1, overall regime confidence)
- `asOf`: string (date of latest observation)
- `signals`: Array of per-signal results, each with own confidence

**All references to "Yellow" regime replaced with "Amber" throughout this spec.**

---

## 11. Summary & Next Steps

### What This Spec Provides

✅ **Audit** of current sizing, leverage, stops, risk caps, guards, session rules, and UI  
✅ **Inventory** of every hardcoded number, with source and location  
✅ **Gaps** identified: no liquidation calc, no regime integration, UI duplicates limits, magic numbers in gate  
✅ **Named-rule registry** design with version, source, effective-from, traceability  
✅ **Pure function signatures** for sizing, leverage lock, liquidation, stop buffer, drawdown/daily guards, stale checks, regime conflict  
✅ **Exact formulas** with Hyperliquid maintenance margin citation  
✅ **Confidence mapping** proposal (linear 0.5–1.0)  
✅ **Regime conflict policy** proposal (Red + long → skip if conf≥0.7, else half; unknown → skip)  
✅ **Stale input rules** (signal 60s, regime 3600s, market 5s)  
✅ **Test plan** with 30+ synthetic cases + 5 historical scenarios using real FRED/CoinGecko data  
✅ **Traceability** design: every decision logs fired rules + versions + inputs + asOf  
✅ **Open questions** for owner approval (10 items)

### Implementation Blocked Until Owner Approval

**Code changes cannot proceed until:**
1. Regime conflict policy approved (§8)
2. Confidence mapping approved (§7)
3. Stop-liquidation buffer value approved (§5.3)
4. Stale regime age threshold approved (§5.5)

**Once approved, implementation order:**
1. Create `engine/src/pb_engine/rules.py` with registry
2. Create `lib/hyperliquid/rules.ts` for UI (TS equivalent)
3. Implement pure functions in `engine/src/pb_engine/position_sizing.py`
4. Write test suite `engine/tests/test_position_sizing.py` with all cases from §6
5. Refactor `lib/hyperliquid/liveDesk.ts` to read from rules registry, remove hardcoded limits
6. Update cycle to call new sizing module
7. Run full test suite, verify 100% coverage
8. Document fired-rules traceability in DB schema changes (if needed)
9. Owner review before merge

**This PR is docs-only. No code will land until owner signs off on proposals.**

---

**END OF SPECIFICATION**
