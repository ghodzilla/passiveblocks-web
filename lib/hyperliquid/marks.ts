export const PRICE_STALE_MS = 2 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SPAN_SLACK_MS = 90 * 1000;

export type PricePoint = { market: string; at: string; mid: number };

export type OpenTrade = {
  market: string;
  side: string;
  entry: number;
  stop: number;
  size: number;
  opened: string | null;
  strategy: string;
};

export function unrealised(side: string, entry: number, size: number, mid: number): number {
  if (!(entry > 0) || !(size > 0) || !(mid > 0)) return 0;
  const sign = side === 'long' ? 1 : side === 'short' ? -1 : 0;
  return sign * (mid - entry) * size;
}

export function returnPct(side: string, entry: number, mid: number): number | null {
  if (!(entry > 0) || !(mid > 0)) return null;
  const sign = side === 'long' ? 1 : side === 'short' ? -1 : 0;
  if (!sign) return null;
  return (sign * (mid - entry)) / entry;
}

export function priceIsStale(at: string, now: Date): boolean {
  const time = Date.parse(at);
  if (!Number.isFinite(time)) return true;
  return now.getTime() - time > PRICE_STALE_MS;
}

export function sydneyParts(when: Date): { year: string; month: string; day: string; hour: string; minute: string; second: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(when);
  const bag = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: bag.year ?? '1970',
    month: bag.month ?? '01',
    day: bag.day ?? '01',
    hour: (bag.hour ?? '00').padStart(2, '0'),
    minute: (bag.minute ?? '00').padStart(2, '0'),
    second: (bag.second ?? '00').padStart(2, '0'),
  };
}

function offsetAt(instant: Date): number {
  const parts = sydneyParts(instant);
  const asUtc = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
  return asUtc - instant.getTime();
}

export function sydneyMidnight(now: Date): Date {
  const parts = sydneyParts(now);
  const wall = Date.parse(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  const first = new Date(wall - offsetAt(now));
  return new Date(wall - offsetAt(first));
}

export function sydneyDayCount(start: Date, end: Date): number {
  const a = sydneyParts(start);
  const b = sydneyParts(end);
  const aUtc = Date.UTC(Number(a.year), Number(a.month) - 1, Number(a.day));
  const bUtc = Date.UTC(Number(b.year), Number(b.month) - 1, Number(b.day));
  return Math.max(1, Math.round((bUtc - aUtc) / DAY_MS) + 1);
}

export function sydneyWhen(when: Date): string {
  const time = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(when)
    .replace(/\s/g, '')
    .toLowerCase();
  const date = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
  }).format(when);
  return `${time} Sydney, ${date}`;
}

export function change24h(points: { at: number; mid: number }[]): number | null {
  if (points.length < 2) return null;
  const newest = points.reduce((best, item) => (item.at > best.at ? item : best), points[0]);
  const oldest = points.reduce((best, item) => (item.at < best.at ? item : best), points[0]);
  if (newest.at - oldest.at < DAY_MS - SPAN_SLACK_MS) return null;
  const cutoff = newest.at - DAY_MS;
  const prior = points.filter((item) => item.at <= cutoff);
  if (!prior.length || !(newest.mid > 0)) return null;
  const base = prior.reduce((best, item) => (item.at > best.at ? item : best), prior[0]).mid;
  if (!(base > 0)) return null;
  return (newest.mid - base) / base;
}

export function sparkline(points: { at: number; mid: number }[]): number[] {
  if (change24h(points) == null) return [];
  const newest = Math.max(...points.map((item) => item.at));
  const start = newest - DAY_MS;
  const buckets = new Map<number, number>();
  for (const item of points) {
    if (item.at < start || item.at > newest || !(item.mid > 0)) continue;
    const hour = Math.floor((item.at - start) / (60 * 60 * 1000));
    if (hour >= 0 && hour <= 23) buckets.set(hour, item.mid);
  }
  return Array.from(buckets.keys()).sort((a, b) => a - b).map((hour) => buckets.get(hour) ?? 0);
}

export type MarkSummary = {
  book: number;
  start: number;
  marked: number | null;
  unrealised: number | null;
  sinceStart: number | null;
  sinceStartPct: number | null;
  realizedToday: number;
  realizedTodayPct: number;
  today: number;
  todayPct: number;
  todayComplete: boolean;
  todayPartial: boolean;
  marksFresh: boolean;
  positions: {
    market: string;
    side: string;
    strategy: string;
    entry: number;
    stop: number;
    size: number;
    opened: string | null;
    mid: number | null;
    stale: boolean;
    unrealised: number | null;
    unrealisedPct: number | null;
    atRisk: number | null;
  }[];
  tapes: {
    market: string;
    mid: number | null;
    at: string | null;
    stale: boolean;
    change: number | null;
    spark: number[];
    history: 'empty' | 'building' | 'ready';
  }[];
};

export function summarise(input: {
  now: Date;
  start: number;
  book: number;
  bookAtMidnight: number;
  positions: OpenTrade[];
  prices: PricePoint[];
}): MarkSummary {
  const midnight = sydneyMidnight(input.now).getTime();
  const byMarket = new Map<string, { at: number; mid: number }[]>();
  for (const price of input.prices) {
    const at = Date.parse(price.at);
    if (!Number.isFinite(at) || !(price.mid > 0)) continue;
    const series = byMarket.get(price.market) ?? [];
    series.push({ at, mid: price.mid });
    byMarket.set(price.market, series);
  }
  const tapes = ['BTC', 'ETH', 'SOL'].map((market) => {
    const series = byMarket.get(market) ?? [];
    const change = series.length ? change24h(series) : null;
    const latest = series.reduce<{ at: number; mid: number } | null>(
      (best, item) => (!best || item.at > best.at ? item : best),
      null,
    );
    return {
      market,
      mid: latest?.mid ?? null,
      at: latest ? new Date(latest.at).toISOString() : null,
      stale: latest ? input.now.getTime() - latest.at > PRICE_STALE_MS : true,
      change,
      spark: sparkline(series),
      history: change != null ? 'ready' as const : series.length ? 'building' as const : 'empty' as const,
    };
  });
  const latest = new Map(tapes.filter((row) => row.at && row.mid != null).map((row) => [row.market, row]));
  let freshUnrealised = 0;
  let todayExtra = 0;
  let marksFresh = true;
  let todayKnown = true;
  const positions = input.positions.map((pos) => {
    const quote = latest.get(pos.market);
    const series = byMarket.get(pos.market) ?? [];
    const prior = series.filter((item) => item.at <= midnight).sort((a, b) => b.at - a.at)[0];
    const usable = Boolean(quote && !quote.stale && pos.entry > 0 && pos.size > 0 && quote.mid != null);
    const upnl = usable && quote?.mid != null ? unrealised(pos.side, pos.entry, pos.size, quote.mid) : null;
    const pct = usable && quote?.mid != null ? returnPct(pos.side, pos.entry, quote.mid) : null;
    if (!usable) {
      marksFresh = false;
      todayKnown = false;
    } else if (upnl != null) {
      freshUnrealised += upnl;
      const opened = pos.opened ? Date.parse(pos.opened) : Number.NaN;
      if (Number.isFinite(opened) && opened >= midnight) {
        todayExtra += upnl;
      } else if (!prior) {
        todayKnown = false;
      } else {
        todayExtra += upnl - unrealised(pos.side, pos.entry, pos.size, prior.mid);
      }
    }
    const atRisk = pos.entry > 0 && pos.size > 0 && pos.stop > 0 ? Math.abs(pos.entry - pos.stop) * pos.size : null;
    return {
      market: pos.market,
      side: pos.side,
      strategy: pos.strategy,
      entry: pos.entry,
      stop: pos.stop,
      size: pos.size,
      opened: pos.opened,
      mid: quote?.mid ?? null,
      stale: !quote || quote.stale,
      unrealised: upnl,
      unrealisedPct: pct,
      atRisk,
    };
  });
  const realizedToday = input.book - input.bookAtMidnight;
  const today = realizedToday + todayExtra;
  const base = input.bookAtMidnight || input.start;
  const marked = marksFresh ? input.book + freshUnrealised : null;
  const since = marked == null ? null : marked - input.start;
  const todayComplete = marksFresh && todayKnown;
  return {
    book: input.book,
    start: input.start,
    marked,
    unrealised: marksFresh ? freshUnrealised : null,
    sinceStart: since,
    sinceStartPct: since == null || !input.start ? null : since / input.start,
    realizedToday,
    realizedTodayPct: base ? realizedToday / base : 0,
    today,
    todayPct: base ? today / base : 0,
    todayComplete,
    todayPartial: marksFresh && !todayKnown,
    marksFresh,
    positions,
    tapes,
  };
}

export function equitySeries(input: {
  start: number;
  fills: { t: string | null; equity: number }[];
  positions: { market: string; side: string; entry: number; size: number; opened: string | null }[];
  prices: PricePoint[];
}): { points: { t: number; equity: number }[]; historySince: number | null } {
  const prices = input.prices
    .map((row) => ({ market: row.market, at: Date.parse(row.at), mid: row.mid }))
    .filter((row) => Number.isFinite(row.at) && row.mid > 0)
    .sort((a, b) => a.at - b.at);
  const fills = input.fills
    .map((row) => ({ at: row.t ? Date.parse(row.t) : Number.NaN, equity: row.equity }))
    .filter((row) => Number.isFinite(row.at))
    .sort((a, b) => a.at - b.at);
  if (!prices.length) {
    return { points: fills.map((row) => ({ t: row.at, equity: row.equity })), historySince: null };
  }
  const times = new Set<number>();
  for (const fill of fills) times.add(fill.at);
  for (const price of prices) times.add(price.at);
  const ordered = Array.from(times).sort((a, b) => a - b);
  const lastMid = new Map<string, number>();
  let cursor = 0;
  const points: { t: number; equity: number }[] = [];
  for (const t of ordered) {
    while (cursor < prices.length && prices[cursor].at <= t) {
      lastMid.set(prices[cursor].market, prices[cursor].mid);
      cursor += 1;
    }
    const booked = lastFill(fills, t);
    if (booked == null && fills.length) continue;
    const book = booked ?? input.start;
    let unreal = 0;
    for (const pos of input.positions) {
      const opened = pos.opened ? Date.parse(pos.opened) : Number.NEGATIVE_INFINITY;
      if (Number.isFinite(opened) && opened > t) continue;
      const mid = lastMid.get(pos.market);
      if (mid == null) continue;
      unreal += unrealised(pos.side, pos.entry, pos.size, mid);
    }
    points.push({ t, equity: book + unreal });
  }
  const firstMid = prices[0].at;
  const lastMidAt = prices[prices.length - 1].at;
  return {
    points: thinHours(points),
    historySince: lastMidAt - firstMid < DAY_MS - SPAN_SLACK_MS ? firstMid : null,
  };
}

function lastFill(fills: { at: number; equity: number }[], t: number): number | null {
  let book: number | null = null;
  for (const fill of fills) {
    if (fill.at > t) break;
    book = fill.equity;
  }
  return book;
}

function thinHours(points: { t: number; equity: number }[]): { t: number; equity: number }[] {
  if (points.length <= 180) return points;
  const buckets = new Map<number, { t: number; equity: number }>();
  for (const point of points) buckets.set(Math.floor(point.t / (60 * 60 * 1000)), point);
  const thinned = Array.from(buckets.values());
  const first = points[0];
  if (first && thinned[0] && thinned[0].t !== first.t) thinned.unshift(first);
  return thinned;
}
