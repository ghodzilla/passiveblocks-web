import type { PriceBook } from '../prices';
import type { SeriesPoint } from '../series';
import type { Observation } from './types';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Map a stored series into observations. Drops blanks and non-finite values. */
export function seriesObservations(
  seriesId: string,
  source: string,
  points: readonly SeriesPoint[],
  fetchedAt: string,
): Observation[] {
  const out: Observation[] = [];
  for (const point of points) {
    if (!DATE.test(point.date) || !Number.isFinite(point.value)) continue;
    out.push({
      seriesId,
      source,
      value: point.value,
      observationDate: point.date,
      fetchedAt,
    });
  }
  return out;
}

interface StoredLike {
  observations?: Observation[] | null;
  book?: PriceBook | null;
}

/**
 * Observations already stored on the refresh row.
 * A row written before this field existed can still supply SPY from the price book.
 * It cannot supply the Fed series, because those histories were not stored.
 */
export function observationsFromRefresh(refresh: StoredLike | null): Observation[] {
  if (!refresh) return [];
  if (Array.isArray(refresh.observations)) return refresh.observations;
  const spy = refresh.book?.series.find((series) => series.symbol === 'SPY');
  if (!spy || spy.bars.length === 0) return [];
  const fetchedAt = refresh.book?.fetchedAt ?? '';
  return spy.bars
    .filter((bar) => DATE.test(bar.date) && Number.isFinite(bar.close) && bar.close > 0)
    .map((bar) => ({
      seriesId: 'SPY',
      source: 'Yahoo chart SPY',
      value: bar.close,
      observationDate: bar.date,
      fetchedAt,
    }));
}
