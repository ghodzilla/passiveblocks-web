"""Mark open paper trades to the public mid tape.

The maths here does not read a network and does not send an order.
A price older than two minutes is stale. It is not replaced with a guess.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from pb_engine import config
from pb_engine.store import Store

SYDNEY = ZoneInfo("Australia/Sydney")
PRICE_STALE_S = 120
TAPE_KEEP_DAYS = 8
_DAY_S = 24 * 3600
_SPAN_SLACK_S = 90


def unrealised(side: str, entry: float, size: float, mid: float) -> float:
    """Paper profit on one open trade. Long gains when the mid rises."""

    if entry <= 0 or size <= 0 or mid <= 0:
        return 0.0
    sign = 1.0 if side == "long" else -1.0 if side == "short" else 0.0
    return sign * (mid - entry) * size


def return_pct(side: str, entry: float, mid: float) -> float | None:
    if entry <= 0 or mid <= 0:
        return None
    sign = 1.0 if side == "long" else -1.0 if side == "short" else 0.0
    if sign == 0.0:
        return None
    return sign * (mid - entry) / entry


def price_is_stale(at: datetime, now: datetime, *, limit_s: float = PRICE_STALE_S) -> bool:
    if at.tzinfo is None or now.tzinfo is None:
        raise ValueError("timestamps must be timezone-aware")
    return (now - at).total_seconds() > limit_s


def sydney_midnight(now: datetime) -> datetime:
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    local = now.astimezone(SYDNEY)
    return local.replace(hour=0, minute=0, second=0, microsecond=0)


def sydney_day_count(start: datetime, end: datetime) -> int:
    if start.tzinfo is None or end.tzinfo is None:
        raise ValueError("timestamps must be timezone-aware")
    span = end.astimezone(SYDNEY).date() - start.astimezone(SYDNEY).date()
    return max(1, span.days + 1)


def change_24h(points: list[tuple[datetime, float]], now: datetime) -> float | None:
    """Fraction move once the tape covers a day. None until then."""

    if len(points) < 2:
        return None
    newest = max(points, key=lambda item: item[0])
    oldest = min(points, key=lambda item: item[0])
    if (newest[0] - oldest[0]).total_seconds() < _DAY_S - _SPAN_SLACK_S:
        return None
    cutoff = newest[0] - timedelta(hours=24)
    prior = [item for item in points if item[0] <= cutoff]
    if not prior or newest[1] <= 0:
        return None
    base = max(prior, key=lambda item: item[0])[1]
    if base <= 0:
        return None
    return (newest[1] - base) / base


def sparkline(points: list[tuple[datetime, float]], now: datetime) -> list[float] | None:
    if change_24h(points, now) is None:
        return None
    newest = max(item[0] for item in points)
    start = newest - timedelta(hours=24)
    buckets: dict[int, float] = {}
    for at, mid in points:
        if at < start or at > newest or mid <= 0:
            continue
        hour = int((at - start).total_seconds() // 3600)
        if 0 <= hour <= 23:
            buckets[hour] = mid
    if len(buckets) < 2:
        return None
    return [buckets[hour] for hour in sorted(buckets)]


def window_day(store: Store, now: datetime) -> int:
    rows = store.read("SELECT ts FROM hl_equity ORDER BY id ASC LIMIT 1")
    if not rows:
        return 0
    start = _parse(rows[0].get("ts"))
    if start is None:
        return 0
    return sydney_day_count(start, now)


def read_marks(store: Store, now: datetime | None = None) -> dict[str, object]:
    """Marked book for the desk. Missing or stale mids are left unmarked."""

    clock = datetime.now(UTC) if now is None else now
    if clock.tzinfo is None or clock.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    start = float(config.SIM_STARTING_EQUITY_USDC)
    book = _book(store, start)
    midnight = sydney_midnight(clock)
    book_then = _book_before(store, midnight, start)
    prices = _prices(store, clock - timedelta(days=TAPE_KEEP_DAYS))
    opens = _opens(store)
    return _assemble(clock, start, book, book_then, prices, opens)


def _assemble(
    now: datetime,
    start: float,
    book: float,
    book_then: float,
    prices: list[dict[str, object]],
    opens: list[dict[str, object]],
) -> dict[str, object]:
    by_market: dict[str, list[tuple[datetime, float]]] = {}
    for row in prices:
        market = str(row["market"])
        by_market.setdefault(market, []).append((row["at"], row["mid"]))  # type: ignore[arg-type]
    latest: dict[str, tuple[datetime, float]] = {}
    prior: dict[str, tuple[datetime, float]] = {}
    midnight = sydney_midnight(now)
    tapes = []
    for market in ("BTC", "ETH", "SOL"):
        series = by_market.get(market, [])
        if series:
            latest[market] = max(series, key=lambda item: item[0])
            before = [item for item in series if item[0] <= midnight]
            if before:
                prior[market] = max(before, key=lambda item: item[0])
        change = change_24h(series, now) if series else None
        spark = sparkline(series, now) if series else None
        quote = latest.get(market)
        tapes.append(
            {
                "market": market,
                "mid": None if quote is None else quote[1],
                "at": None if quote is None else quote[0].isoformat(),
                "stale": True if quote is None else price_is_stale(quote[0], now),
                "change_24h": change,
                "spark": [] if spark is None else spark,
                "history": "ready" if change is not None else "building" if series else "empty",
            }
        )
    rows = []
    fresh_unrealised = 0.0
    today_extra = 0.0
    complete = True
    for pos in opens:
        market = str(pos["market"])
        side = str(pos["side"])
        entry = float(pos["entry"])
        size = float(pos["size"])
        stop = float(pos["stop"])
        opened = pos["opened"]
        quote = latest.get(market)
        stale = quote is None or price_is_stale(quote[0], now)
        usable = quote is not None and not stale and entry > 0 and size > 0
        upnl = unrealised(side, entry, size, quote[1]) if usable and quote is not None else None
        pct = return_pct(side, entry, quote[1]) if usable and quote is not None else None
        if not usable:
            complete = False
        else:
            fresh_unrealised += float(upnl)
            if isinstance(opened, datetime) and opened >= midnight:
                today_extra += float(upnl)
            else:
                old = prior.get(market)
                if old is None:
                    complete = False
                else:
                    today_extra += float(upnl) - unrealised(side, entry, size, old[1])
        risk = abs(entry - stop) * size if entry > 0 and size > 0 and stop > 0 else None
        rows.append(
            {
                "market": market,
                "side": side,
                "strategy": pos.get("strategy"),
                "entry": entry,
                "size": size,
                "stop": stop,
                "opened": None if not isinstance(opened, datetime) else opened.isoformat(),
                "mid": None if quote is None else quote[1],
                "stale": stale,
                "unrealised_usdc": upnl,
                "unrealised_pct": pct,
                "at_risk_usdc": risk,
            }
        )
    realized_today = book - book_then
    today = realized_today + today_extra
    base = book_then if book_then else start
    marked = (book + fresh_unrealised) if complete else None
    since = (marked - start) if marked is not None else None
    return {
        "book_usdc": book,
        "book_at_midnight_usdc": book_then,
        "marked_equity_usdc": marked,
        "unrealised_usdc": fresh_unrealised if complete else None,
        "since_start_usdc": since,
        "since_start_pct": (since / start) if since is not None and start else None,
        "realized_today_usdc": realized_today,
        "today_usdc": today,
        "today_pct": (today / base) if base else 0.0,
        "today_complete": complete,
        "prices": tapes,
        "positions": rows,
    }


def _book(store: Store, start: float) -> float:
    rows = store.read("SELECT shadow_equity FROM hl_equity ORDER BY id DESC LIMIT 1")
    if not rows or rows[0]["shadow_equity"] is None:
        return start
    return float(rows[0]["shadow_equity"])


def _book_before(store: Store, moment: datetime, start: float) -> float:
    rows = store.read(
        "SELECT shadow_equity FROM hl_equity WHERE ts < ? ORDER BY ts DESC LIMIT 1",
        (moment.astimezone(UTC).isoformat(),),
    )
    if not rows or rows[0]["shadow_equity"] is None:
        return start
    return float(rows[0]["shadow_equity"])


def _prices(store: Store, since: datetime) -> list[dict[str, object]]:
    found = []
    for row in store.read(
        "SELECT ts, market, mid FROM hl_price WHERE ts >= ? ORDER BY ts",
        (since.astimezone(UTC).isoformat(),),
    ):
        at = _parse(row.get("ts"))
        mid = row.get("mid")
        if at is None or not isinstance(mid, (int, float)) or isinstance(mid, bool):
            continue
        if float(mid) <= 0:
            continue
        found.append({"market": str(row["market"]), "at": at, "mid": float(mid)})
    return found


def _opens(store: Store) -> list[dict[str, object]]:
    rows = store.read(
        """
        SELECT sig.market AS market, sig.side AS side, sig.ts AS opened,
               sig.stop_px AS stop_px, sh.entry_px AS entry_px, sh.fees AS fees,
               st.name AS strategy,
               (
                   SELECT pl.size FROM hl_trade_plan pl
                   WHERE pl.signal_id = sh.signal_id
                   ORDER BY pl.id DESC LIMIT 1
               ) AS size
        FROM hl_shadow_trade sh
        JOIN hl_signal sig ON sig.id = sh.signal_id
        JOIN hl_strategy st ON st.id = sig.strategy_id
        WHERE sh.exit_px IS NULL AND sh.book = 'gated'
        ORDER BY sh.id
        """
    )
    found = []
    for row in rows:
        entry = _num(row.get("entry_px"))
        size = _num(row.get("size"))
        if size <= 0 and entry > 0:
            fees = _num(row.get("fees"))
            if fees > 0 and config.TAKER_FEE_CORE > 0:
                size = (fees / config.TAKER_FEE_CORE) / entry
        found.append(
            {
                "market": str(row["market"]),
                "side": str(row["side"]),
                "strategy": row.get("strategy"),
                "entry": entry,
                "size": size,
                "stop": _num(row.get("stop_px")),
                "opened": _parse(row.get("opened")),
            }
        )
    return found


def _parse(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed


def _num(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0.0
    return float(value)
