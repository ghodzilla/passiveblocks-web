"""Which liquidation is closer to entry, and which price the selector keeps.

At gross leverage of 2x or less, with every position on the same maintenance
rate, isolated margin of notional/2 is always at least as close to entry as
cross. The selector is still tested on constructed prices where cross is the
closer one, so it is not hardcoded to isolated.
"""

from datetime import UTC, datetime

import pytest

from pb_engine.liquidation import (
    calculate_liquidation_price_cross,
    calculate_liquidation_price_isolated,
    stricter_liquidation_price,
)
from pb_engine.rules import get_value

T0 = datetime(2026, 12, 5, 12, tzinfo=UTC)
MAX_LEV = 50


def _liq(
    side: str,
    *,
    entry: float,
    notional: float,
    isolated_margin: float,
    account_value: float,
    total_mm: float,
) -> tuple[float, float]:
    size = notional / entry
    cross = calculate_liquidation_price_cross(
        side=side,
        entry_price=entry,
        position_size=size,
        account_value=account_value,
        total_maintenance_margin=total_mm,
        max_leverage=MAX_LEV,
        as_of=T0,
    )
    isolated = calculate_liquidation_price_isolated(
        side=side,
        entry_price=entry,
        position_size=size,
        isolated_margin=isolated_margin,
        max_leverage=MAX_LEV,
        as_of=T0,
    )
    return cross, isolated


def test_two_x_book_isolated_is_closer_for_a_new_long() -> None:
    """Equity $10,000, $18,000 already long, new long brings the book to 2x."""

    equity = 10_000.0
    other = 18_000.0
    new = 2_000.0
    assert other + new == equity * get_value("LEVERAGE_CAP")
    entry = 50_000.0
    l_rate = 1.0 / (2.0 * MAX_LEV)
    total_mm = (other + new) * l_rate
    isolated_margin = new / get_value("LEVERAGE_CAP")
    cross, isolated = _liq(
        "long",
        entry=entry,
        notional=new,
        isolated_margin=isolated_margin,
        account_value=equity,
        total_mm=total_mm,
    )
    # Higher long liquidation is closer to entry.
    assert isolated > cross
    assert entry - isolated < entry - cross
    chosen, mode = stricter_liquidation_price("long", cross, isolated)
    assert chosen == isolated
    assert mode == "isolated"


def test_two_x_book_isolated_is_closer_for_a_new_short() -> None:
    equity = 10_000.0
    other = 18_000.0
    new = 2_000.0
    entry = 50_000.0
    l_rate = 1.0 / (2.0 * MAX_LEV)
    total_mm = (other + new) * l_rate
    isolated_margin = new / get_value("LEVERAGE_CAP")
    cross, isolated = _liq(
        "short",
        entry=entry,
        notional=new,
        isolated_margin=isolated_margin,
        account_value=equity,
        total_mm=total_mm,
    )
    # Lower short liquidation is closer to entry.
    assert isolated < cross
    assert isolated - entry < cross - entry
    chosen, mode = stricter_liquidation_price("short", cross, isolated)
    assert chosen == isolated
    assert mode == "isolated"


def test_single_position_at_exactly_two_x_cross_equals_isolated() -> None:
    """Equality case of the proof: one position, notional = 2 * equity, same l."""

    equity = 10_000.0
    notional = equity * get_value("LEVERAGE_CAP")
    entry = 50_000.0
    l_rate = 1.0 / (2.0 * MAX_LEV)
    total_mm = notional * l_rate
    isolated_margin = notional / get_value("LEVERAGE_CAP")
    for side in ("long", "short"):
        cross, isolated = _liq(
            side,
            entry=entry,
            notional=notional,
            isolated_margin=isolated_margin,
            account_value=equity,
            total_mm=total_mm,
        )
        assert cross == pytest.approx(isolated)


def test_selector_picks_the_constructed_price_closer_to_entry() -> None:
    """Cross is closer in these inputs. The 2x book above never produces that."""

    long_price, long_mode = stricter_liquidation_price("long", 60_000.0, 40_000.0)
    assert long_price == 60_000.0
    assert long_mode == "cross"
    long_other, long_other_mode = stricter_liquidation_price("long", 40_000.0, 60_000.0)
    assert long_other == 60_000.0
    assert long_other_mode == "isolated"

    short_price, short_mode = stricter_liquidation_price("short", 140_000.0, 160_000.0)
    assert short_price == 140_000.0
    assert short_mode == "cross"
    short_other, short_other_mode = stricter_liquidation_price("short", 160_000.0, 140_000.0)
    assert short_other == 140_000.0
    assert short_other_mode == "isolated"
