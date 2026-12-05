import { DRUCK_LIQUIDITY_MIN } from '../druck.config';
import { LIQUIDITY_CHANGE_WEEKS, STALE_AFTER_DAYS, WINDOWS } from '../constants';
import { netLiquidityMillions, trailingChange, type SeriesPoint } from '../series';
import { ageInDays, sampleStdev, zScoreSeries } from '../stats';
import type { Observation, SignalResult, SignalSource } from './types';

/**
 * How old a print can be and still count as fresh, before confidence starts to fall.
 * Liquidity is a weekly Fed release. Credit and the S&P fund are daily, and a Friday
 * print is still the latest print on Monday, so three calendar days stay at full freshness.
 */
export const FRESH_DAYS = {
  liquidity: 7,
  credit: 3,
  trend: 3,
} as const;

/**
 * The live book refuses a liquidity score or a high-yield print older than
 * `STALE_AFTER_DAYS.daily` (10), including the weekly liquidity score.
 * It refuses an S&P fund close more than 5 days before the decision.
 * Those cutoffs are kept. The weekly macro model's 21-day limit is not used here.
 */
export const STALE_DAYS = {
  liquidity: STALE_AFTER_DAYS.daily,
  credit: STALE_AFTER_DAYS.daily,
  trend: 5,
} as const;

const LIQUIDITY_SCALE = 1;
const CREDIT_VOL_MIN = 20;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function freshnessFactor(age: number, freshDays: number, staleAfter: number): number {
  if (age <= freshDays) return 1;
  if (age >= staleAfter) return 0;
  return (staleAfter - age) / (staleAfter - freshDays);
}

function mean(values: number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

function pointsFor(observations: readonly Observation[], seriesId: string, decisionDate: string): SeriesPoint[] {
  const rows = observations.filter((row) =>
    row.seriesId === seriesId
    && DATE.test(row.observationDate)
    && row.observationDate <= decisionDate
    && Number.isFinite(row.value));
  rows.sort((a, b) => {
    if (a.observationDate !== b.observationDate) return a.observationDate < b.observationDate ? -1 : 1;
    if (a.fetchedAt !== b.fetchedAt) return a.fetchedAt < b.fetchedAt ? -1 : 1;
    return 0;
  });
  const byDate = new Map<string, number>();
  for (const row of rows) byDate.set(row.observationDate, row.value);
  return Array.from(byDate.entries()).map(([date, value]) => ({ date, value }));
}

function latestSource(observations: readonly Observation[], seriesId: string, observationDate: string): SignalSource {
  let fetchedAt = '';
  for (const row of observations) {
    if (row.seriesId === seriesId && row.observationDate === observationDate && row.fetchedAt >= fetchedAt) {
      fetchedAt = row.fetchedAt;
    }
  }
  return { seriesId, observationDate, fetchedAt };
}

function unknown(partial: Pick<SignalResult, 'id' | 'label' | 'comparator' | 'unit'>, reason: string, sources: SignalSource[] = []): SignalResult {
  const dates = sources.map((source) => source.observationDate).filter((date) => DATE.test(date)).sort();
  return {
    ...partial,
    status: 'unknown',
    pass: null,
    value: null,
    threshold: null,
    asOf: dates.length ? dates[dates.length - 1] : null,
    oldestObservation: dates.length ? dates[0] : null,
    sources,
    confidence: 0,
    confidenceReasons: [reason],
  };
}

function decided(args: {
  id: SignalResult['id'];
  label: string;
  comparator: SignalResult['comparator'];
  unit: string;
  pass: boolean;
  value: number;
  threshold: number;
  asOf: string;
  oldestObservation: string;
  sources: SignalSource[];
  freshness: number;
  coverage: number;
  margin: number;
  reasons: string[];
}): SignalResult {
  return {
    id: args.id,
    label: args.label,
    status: args.pass ? 'pass' : 'fail',
    pass: args.pass,
    value: args.value,
    threshold: args.threshold,
    comparator: args.comparator,
    unit: args.unit,
    asOf: args.asOf,
    oldestObservation: args.oldestObservation,
    sources: args.sources,
    confidence: round6(args.freshness * args.coverage * args.margin),
    confidenceReasons: args.reasons,
  };
}

/**
 * Same calendar shift as `threeMonthsBefore` in `lib/regime/druck.ts`.
 * 31 March goes to 31 December. 31 May goes to 28 or 29 February.
 */
export function threeCalendarMonthsBefore(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  date.setUTCMonth(date.getUTCMonth() - 3);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString().slice(0, 10);
}

/**
 * Liquidity score: z-score of the 13-observation change in net liquidity.
 * Net liquidity is WALCL − WTREGEN − RRPONTSYD×1000, in millions of USD.
 * Window 156, minimum 52, winsorised at ±3. Pass when the score is at least +0.10.
 */
export function liquiditySignal(observations: readonly Observation[], decisionDate: string): SignalResult {
  const meta = { id: 'liquidity' as const, label: 'Liquidity', comparator: '>=' as const, unit: 'z-score' };
  if (!DATE.test(decisionDate)) {
    return unknown(meta, decisionDate === '' ? 'No decision date was supplied.' : 'The decision date is not a YYYY-MM-DD.');
  }
  const walcl = pointsFor(observations, 'WALCL', decisionDate);
  const tga = pointsFor(observations, 'WTREGEN', decisionDate);
  const rrp = pointsFor(observations, 'RRPONTSYD', decisionDate);
  if (walcl.length === 0) return unknown(meta, 'WALCL is missing. Liquidity is unknown.');
  if (tga.length === 0) return unknown(meta, 'WTREGEN is missing. Liquidity is unknown.');
  if (rrp.length === 0) return unknown(meta, 'RRPONTSYD is missing. Liquidity is unknown.');

  const net = netLiquidityMillions(walcl, tga, rrp);
  const changes = trailingChange(net, LIQUIDITY_CHANGE_WEEKS);
  if (changes.length < WINDOWS.liquidity.min) {
    return unknown(meta, `Liquidity needs ${WINDOWS.liquidity.min} weekly changes and has ${changes.length}.`);
  }
  const scores = zScoreSeries(changes.map((point) => point.value), WINDOWS.liquidity.window, WINDOWS.liquidity.min);
  let index = -1;
  for (let i = 0; i < changes.length; i++) {
    if (changes[i].date <= decisionDate) index = i;
  }
  const score = index >= 0 ? scores[index] : null;
  if (index < 0 || score == null) {
    return unknown(meta, 'The liquidity window is not long enough on this decision date.');
  }
  const asOf = changes[index].date;
  const age = ageInDays(asOf, decisionDate);
  const week = net.find((point) => point.date === asOf) ?? net[net.length - 1];
  const treasury = lastOnOrBeforePoint(tga, week.date);
  const reverseRepo = lastOnOrBeforePoint(rrp, week.date);
  const sources = [
    latestSource(observations, 'WALCL', week.date),
    treasury ? latestSource(observations, 'WTREGEN', treasury.date) : latestSource(observations, 'WTREGEN', tga[tga.length - 1].date),
    reverseRepo ? latestSource(observations, 'RRPONTSYD', reverseRepo.date) : latestSource(observations, 'RRPONTSYD', rrp[rrp.length - 1].date),
  ];
  if (age > STALE_DAYS.liquidity) {
    return unknown(meta, `The liquidity week ${asOf} is ${age} days before the decision. It is unused after ${STALE_DAYS.liquidity} days.`, sources);
  }

  const start = Math.max(0, index - WINDOWS.liquidity.window + 1);
  const slice = changes.slice(start, index + 1).map((point) => point.value);
  // Change k uses net[k] and net[k + 13]. The oldest input is the base of the first change in the window.
  const base = net[start];
  let oldest = base?.date ?? asOf;
  const baseTreasury = base ? lastOnOrBeforePoint(tga, base.date) : null;
  const baseRrp = base ? lastOnOrBeforePoint(rrp, base.date) : null;
  if (baseTreasury && baseTreasury.date < oldest) oldest = baseTreasury.date;
  if (baseRrp && baseRrp.date < oldest) oldest = baseRrp.date;

  const coverage = slice.length / WINDOWS.liquidity.window;
  const fresh = freshnessFactor(age, FRESH_DAYS.liquidity, STALE_DAYS.liquidity);
  const distance = Math.abs(score - DRUCK_LIQUIDITY_MIN);
  const margin = Math.min(1, distance / LIQUIDITY_SCALE);
  const pass = score >= DRUCK_LIQUIDITY_MIN - 1e-12;
  return decided({
    ...meta,
    pass,
    value: score,
    threshold: DRUCK_LIQUIDITY_MIN,
    asOf,
    oldestObservation: oldest,
    sources,
    freshness: fresh,
    coverage,
    margin,
    reasons: [
      `Freshness ${round6(fresh)}: the liquidity week is ${age} days before the decision. A weekly print is fresh for ${FRESH_DAYS.liquidity} days and unused after ${STALE_DAYS.liquidity}.`,
      `Coverage ${round6(coverage)}: ${slice.length} of ${WINDOWS.liquidity.window} weekly changes are in the window.`,
      `Margin ${round6(margin)}: the score is ${round6(distance)} away from +0.10. The score is already a z-score, so the scale is 1.`,
    ],
  });
}

function lastOnOrBeforePoint(series: SeriesPoint[], date: string): SeriesPoint | null {
  let found: SeriesPoint | null = null;
  for (const point of series) {
    if (point.date <= date) found = point;
    else break;
  }
  return found;
}

/**
 * High-yield option-adjusted spread, FRED BAMLH0A0HYM2, in percent.
 * Pass when the latest print is less than or equal to the print on or just before three calendar months earlier.
 * A gap of more than 10 days on either print is unknown.
 */
export function creditSignal(observations: readonly Observation[], decisionDate: string): SignalResult {
  const meta = { id: 'credit' as const, label: 'Credit spreads', comparator: '<=' as const, unit: 'percent' };
  if (!DATE.test(decisionDate)) {
    return unknown(meta, decisionDate === '' ? 'No decision date was supplied.' : 'The decision date is not a YYYY-MM-DD.');
  }
  const series = pointsFor(observations, 'BAMLH0A0HYM2', decisionDate);
  const now = lastOnOrBeforePoint(series, decisionDate);
  if (!now) return unknown(meta, 'BAMLH0A0HYM2 is missing. Credit is unknown.');
  const nowSource = latestSource(observations, 'BAMLH0A0HYM2', now.date);
  const age = ageInDays(now.date, decisionDate);
  if (age > STALE_DAYS.credit) {
    return unknown(meta, `The high-yield spread last printed on ${now.date}, ${age} days before the decision. It is unused after ${STALE_DAYS.credit} days.`, [nowSource]);
  }
  const thenDate = threeCalendarMonthsBefore(decisionDate);
  const then = lastOnOrBeforePoint(series, thenDate);
  if (!then) return unknown(meta, `No high-yield print on or before ${thenDate}. Credit is unknown.`, [nowSource]);
  const thenAge = ageInDays(then.date, thenDate);
  if (thenAge > STALE_DAYS.credit) {
    return unknown(meta, `The high-yield print nearest ${thenDate} is ${then.date}, ${thenAge} days earlier. A gap over ${STALE_DAYS.credit} days is unknown.`, [nowSource, latestSource(observations, 'BAMLH0A0HYM2', then.date)]);
  }
  const changes: number[] = [];
  const start = Math.max(0, series.findIndex((point) => point.date === now.date) - 251);
  const end = series.findIndex((point) => point.date === now.date);
  for (let i = start; i <= end; i++) {
    const priorDate = threeCalendarMonthsBefore(series[i].date);
    const prior = lastOnOrBeforePoint(series, priorDate);
    if (!prior) continue;
    if (ageInDays(prior.date, priorDate) > STALE_DAYS.credit) continue;
    changes.push(series[i].value - prior.value);
  }
  let margin = 0.5;
  let marginReason = `Margin 0.50: fewer than ${CREDIT_VOL_MIN} historical three-month changes, so the distance is not scaled by volatility.`;
  if (changes.length >= CREDIT_VOL_MIN) {
    const vol = sampleStdev(changes);
    if (vol < 1e-12) {
      marginReason = 'Margin 0.50: the three-month change has no historical variation, so the distance is not scaled.';
    } else {
      margin = Math.min(1, Math.abs(now.value - then.value) / vol);
      marginReason = `Margin ${round6(margin)}: the spread moved ${round6(Math.abs(now.value - then.value))} points against a sample standard deviation of ${round6(vol)} on ${changes.length} changes.`;
    }
  }
  const fresh = freshnessFactor(age, FRESH_DAYS.credit, STALE_DAYS.credit);
  const pass = now.value <= then.value + 1e-9;
  return decided({
    ...meta,
    pass,
    value: now.value,
    threshold: then.value,
    asOf: now.date,
    oldestObservation: then.date,
    sources: [nowSource, latestSource(observations, 'BAMLH0A0HYM2', then.date)],
    freshness: fresh,
    coverage: 1,
    margin,
    reasons: [
      `Freshness ${round6(fresh)}: the spread printed on ${now.date}, ${age} days before the decision. A daily print is fresh for ${FRESH_DAYS.credit} days and unused after ${STALE_DAYS.credit}.`,
      'Coverage 1: both the latest print and the print three calendar months earlier are inside the 10-day gap.',
      marginReason,
    ],
  });
}

/**
 * S&P trend uses the SPY adjusted close, which is what the live book stores.
 * Pass only when the close is strictly above the mean of the last 200 closes.
 * A price equal to the average fails. Fewer than 200 closes is unknown.
 */
export function trendSignal(observations: readonly Observation[], decisionDate: string): SignalResult {
  const meta = { id: 'trend' as const, label: 'S&P 500 trend', comparator: '>' as const, unit: 'SPY adjusted close' };
  if (!DATE.test(decisionDate)) {
    return unknown(meta, decisionDate === '' ? 'No decision date was supplied.' : 'The decision date is not a YYYY-MM-DD.');
  }
  const closes = pointsFor(observations, 'SPY', decisionDate).filter((point) => point.value > 0);
  if (closes.length === 0) return unknown(meta, 'SPY is missing. The trend is unknown.');
  const last = closes[closes.length - 1];
  const source = latestSource(observations, 'SPY', last.date);
  const age = ageInDays(last.date, decisionDate);
  if (age > STALE_DAYS.trend) {
    return unknown(meta, `SPY last closed on ${last.date}, ${age} days before the decision. It is unused after ${STALE_DAYS.trend} days.`, [source]);
  }
  if (closes.length < 200) {
    return unknown(meta, `SPY has ${closes.length} closes. The 200-day average needs 200.`, [source]);
  }
  const window = closes.slice(-200);
  const average = mean(window.map((point) => point.value));
  const vol = sampleStdev(window.map((point) => point.value));
  let margin = 0.5;
  let marginReason = 'Margin 0.50: the 200 closes have no variation, so the distance is not scaled.';
  if (vol >= 1e-12) {
    margin = Math.min(1, Math.abs(last.value - average) / vol);
    marginReason = `Margin ${round6(margin)}: the close is ${round6(Math.abs(last.value - average))} away from the 200-day average, against a sample standard deviation of ${round6(vol)}.`;
  }
  const fresh = freshnessFactor(age, FRESH_DAYS.trend, STALE_DAYS.trend);
  const pass = last.value > average;
  return decided({
    ...meta,
    pass,
    value: last.value,
    threshold: average,
    asOf: last.date,
    oldestObservation: window[0].date,
    sources: [source],
    freshness: fresh,
    coverage: 1,
    margin,
    reasons: [
      `Freshness ${round6(fresh)}: SPY closed on ${last.date}, ${age} days before the decision. A close is fresh for ${FRESH_DAYS.trend} days and unused after ${STALE_DAYS.trend}.`,
      'Coverage 1: all 200 closes are present.',
      marginReason,
    ],
  });
}
