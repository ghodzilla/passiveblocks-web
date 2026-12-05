import type { Idea, IdeasValuation, Market } from './types';

export const EM = '—';

export function finite(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

export function httpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return EM;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function digitsFor(value: number): number {
  return Number.isInteger(value) ? 0 : 1;
}

export function countText(value: number | null | undefined): string {
  if (!finite(value)) return EM;
  return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function pctText(value: number | null | undefined, digits?: number): string {
  if (!finite(value)) return EM;
  const places = digits ?? digitsFor(value);
  return `${value.toFixed(places)}%`;
}

export function signedPct(value: number | null | undefined, digits = 1): string {
  if (!finite(value)) return EM;
  const shown = `${Math.abs(value).toFixed(digits)}%`;
  if (value > 0) return `+${shown}`;
  if (value < 0) return `−${shown}`;
  return shown;
}

export function moneyText(value: number | null | undefined, market: Market | null | undefined): string {
  if (!finite(value)) return EM;
  const prefix = market === 'ASX' ? 'A$' : '$';
  const abs = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value < 0 ? `−${prefix}${abs}` : `${prefix}${abs}`;
}

export function millionsText(value: number | null | undefined, market: Market | null | undefined): string {
  if (!finite(value)) return EM;
  const prefix = market === 'ASX' ? 'A$' : '$';
  const abs = Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const body = `${prefix}${abs}m`;
  return value < 0 ? `−${body}` : body;
}

/** Estimate minus price, divided by price, in percent. Positive means the price is below the estimate. */
export function gapPct(price: number | null | undefined, intrinsic: number | null | undefined): number | null {
  if (!finite(price) || !finite(intrinsic) || price === 0) return null;
  return ((intrinsic - price) / price) * 100;
}

export function gapWords(gap: number | null): string {
  if (!finite(gap)) return EM;
  const shown = `${Math.abs(gap).toFixed(1)}%`;
  if (gap > 0) return `Price is ${shown} below the estimate.`;
  if (gap < 0) return `Price is ${shown} above the estimate.`;
  return 'Price matches the estimate.';
}

export function rangeText(
  min: number | null | undefined,
  max: number | null | undefined,
  market: Market | null | undefined,
): string {
  if (!finite(min) || !finite(max)) return EM;
  return `${moneyText(min, market)}–${moneyText(max, market)}`;
}

export function assumptionsText(valuation: IdeasValuation | null | undefined, market: Market | null | undefined): string {
  if (!valuation) return EM;
  const sentences: string[] = [];
  if (valuation.method) sentences.push(`Method: ${valuation.method}.`);
  if (finite(valuation.growth_rate)) {
    sentences.push(`Growth is assumed at ${pctText(valuation.growth_rate)} a year.`);
  }
  if (finite(valuation.discount_rate)) {
    sentences.push(`Future cash is discounted at ${pctText(valuation.discount_rate)}.`);
  }
  if (finite(valuation.terminal_growth)) {
    sentences.push(`Growth after the forecast period is ${pctText(valuation.terminal_growth)}.`);
  }
  if (valuation.margin_trend) sentences.push(`Margins: ${valuation.margin_trend}.`);
  if (finite(valuation.intrinsic_value)) {
    sentences.push(`The estimate used on this page is ${moneyText(valuation.intrinsic_value, market)} a share.`);
  }
  if (finite(valuation.dcf_value)) {
    sentences.push(`The cash-flow model comes to ${moneyText(valuation.dcf_value, market)}.`);
  }
  if (finite(valuation.crosscheck_value)) {
    sentences.push(`The cross-check comes to ${moneyText(valuation.crosscheck_value, market)}.`);
  }
  return sentences.length ? sentences.join(' ') : EM;
}

export function sparkLast(idea: Idea): number | null {
  const points = idea.sparkline;
  if (!points) return null;
  for (let i = points.length - 1; i >= 0; i -= 1) {
    if (finite(points[i])) return points[i] as number;
  }
  return null;
}

export function rangeSortValue(idea: Idea): number | null {
  const validation = idea.validation;
  if (!validation) return null;
  if (finite(validation.median)) return validation.median;
  if (finite(validation.range_min) && finite(validation.range_max)) {
    return (validation.range_min + validation.range_max) / 2;
  }
  if (finite(validation.range_min)) return validation.range_min;
  if (finite(validation.range_max)) return validation.range_max;
  return null;
}
