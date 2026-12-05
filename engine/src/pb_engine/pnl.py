"""Paper P&L for one closed shadow fill. This does not send an order.

Size is coin units. Fees and funding are USDC. The fill price already
includes slippage, so slippage is not subtracted a second time.
"""

from __future__ import annotations

START_USDC = 1000.0
CENT = 0.01


def _amount(value: object) -> float:
    """USDC or a price. Neon NUMERIC arrives as Decimal, sometimes as text."""

    if isinstance(value, bool):
        return 0.0
    try:
        number = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return 0.0
    if number != number or number in {float("inf"), float("-inf")}:
        return 0.0
    return number


def fees_with_exit(entry: float, exit_px: float, size: float, fees: object) -> float:
    """Add the exit leg. An open shadow stores the entry fee only."""

    paid = _amount(fees)
    if entry <= 0 or size <= 0 or paid <= 0 or exit_px <= 0:
        return paid
    rate = paid / (entry * size)
    return paid + abs(exit_px * size) * rate


def closed_pnl(
    side: str,
    entry: float,
    exit_px: float,
    size: float,
    fees: object,
    funding: object,
) -> float:
    """USDC result. A short gains when the exit is below the entry."""

    if side not in {"long", "short"}:
        return 0.0
    entry_px = _amount(entry)
    price = _amount(exit_px)
    qty = _amount(size)
    if entry_px <= 0 or qty <= 0 or price <= 0:
        return 0.0
    sign = 1.0 if side == "long" else -1.0
    return sign * (price - entry_px) * qty - _amount(fees) - _amount(funding)


def marked_book(realised_equity: float, open_marks: float) -> float:
    """Official book: realised equity plus open gated marks."""

    return realised_equity + open_marks


def within_cent(left: float, right: float) -> bool:
    return abs(left - right) <= CENT
