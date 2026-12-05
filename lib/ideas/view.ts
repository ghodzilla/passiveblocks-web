import { ACTIONS, VERDICTS, type Action, type Idea, type Market, type Verdict } from './types';
import { EM, finite, gapPct, pctText, rangeSortValue, sparkLast } from './format';

export interface IdeaRowModel {
  key: string;
  index: number;
  idea: Idea;
}

export type SortKey =
  | 'ticker'
  | 'name'
  | 'market'
  | 'theme'
  | 'action'
  | 'weight'
  | 'price'
  | 'spark'
  | 'intrinsic'
  | 'gap'
  | 'verdict'
  | 'range'
  | 'conviction'
  | 'macro'
  | 'model'
  | 'divergence';

export type SortDir = 'asc' | 'desc';

export interface IdeaFilters {
  action: Action | 'All';
  market: Market | 'All';
  theme: string | 'All';
  verdict: Verdict | 'All';
}

export const NUMERIC_SORT = new Set<SortKey>([
  'weight',
  'price',
  'spark',
  'intrinsic',
  'gap',
  'range',
  'conviction',
  'divergence',
]);

const ACTION_ORDER: Record<Action, number> = { 'Buy now': 0, 'Buy on dip': 1, Watch: 2 };
const VERDICT_ORDER: Record<Verdict, number> = {
  Under: 0,
  Fair: 1,
  Mixed: 2,
  Over: 3,
  'Not enough data': 4,
};

export function ideaRows(ideas: Idea[] | null | undefined): IdeaRowModel[] {
  return (ideas ?? []).map((idea, index) => ({
    key: `${index}:${idea.ticker ?? 'row'}`,
    index,
    idea,
  }));
}

export function filterRows(rows: IdeaRowModel[], filters: IdeaFilters): IdeaRowModel[] {
  return rows.filter(({ idea }) => {
    if (filters.action !== 'All' && idea.action !== filters.action) return false;
    if (filters.market !== 'All' && idea.market !== filters.market) return false;
    if (filters.theme !== 'All' && idea.theme !== filters.theme) return false;
    if (filters.verdict !== 'All' && idea.valuation?.verdict !== filters.verdict) return false;
    return true;
  });
}

function sortValue(idea: Idea, key: SortKey): number | string | null {
  switch (key) {
    case 'ticker':
      return idea.ticker;
    case 'name':
      return idea.name;
    case 'market':
      return idea.market;
    case 'theme':
      return idea.theme;
    case 'action':
      return idea.action ? ACTION_ORDER[idea.action] : null;
    case 'weight':
      return finite(idea.weight) ? idea.weight : null;
    case 'price':
      return finite(idea.price) ? idea.price : null;
    case 'spark':
      return sparkLast(idea);
    case 'intrinsic':
      return finite(idea.valuation?.intrinsic_value) ? idea.valuation?.intrinsic_value ?? null : null;
    case 'gap':
      return gapPct(idea.price, idea.valuation?.intrinsic_value);
    case 'verdict':
      return idea.valuation?.verdict ? VERDICT_ORDER[idea.valuation.verdict] : null;
    case 'range':
      return rangeSortValue(idea);
    case 'conviction':
      return finite(idea.conviction) ? idea.conviction : null;
    case 'macro':
      return idea.macro_fit;
    case 'model':
      return idea.valuation?.model_confidence ?? null;
    case 'divergence':
      return finite(idea.validation?.divergence_pct) ? idea.validation?.divergence_pct ?? null : null;
    default:
      return null;
  }
}

export function sortRows(rows: IdeaRowModel[], key: SortKey, dir: SortDir): IdeaRowModel[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = sortValue(a.idea, key);
    const right = sortValue(b.idea, key);
    if (left == null && right == null) return a.index - b.index;
    if (left == null) return 1;
    if (right == null) return -1;
    if (typeof left === 'number' && typeof right === 'number') {
      return (left - right) * sign || a.index - b.index;
    }
    return String(left).localeCompare(String(right), 'en') * sign || a.index - b.index;
  });
}

export function themeOptions(ideas: Idea[]): string[] {
  const themes = new Set<string>();
  for (const idea of ideas) if (idea.theme) themes.add(idea.theme);
  return Array.from(themes).sort((a, b) => a.localeCompare(b, 'en'));
}

export function verdictOptions(ideas: Idea[]): Verdict[] {
  const present = new Set<Verdict>();
  for (const idea of ideas) {
    const verdict = idea.valuation?.verdict;
    if (verdict) present.add(verdict);
  }
  return VERDICTS.filter((verdict) => present.has(verdict));
}

export function marketOptions(ideas: Idea[]): Market[] {
  const present = new Set<Market>();
  for (const idea of ideas) if (idea.market) present.add(idea.market);
  return (['US', 'ASX'] as const).filter((market) => present.has(market));
}

export type SourceLine =
  | {
      key: string;
      ticker: string | null;
      market: Market | null;
      kind: 'Validation';
      name: string | null;
      value: number | null;
      detail: string | null;
      method: string | null;
      date: string | null;
      url: string | null;
      currency: string | null;
    }
  | {
      key: string;
      ticker: string | null;
      market: Market | null;
      kind: 'News' | 'Quote';
      name: string | null;
      value: null;
      detail: string | null;
      method: string | null;
      date: string | null;
      url: string | null;
      currency: string | null;
    };

export function sourceLines(ideas: Idea[] | null | undefined): SourceLine[] {
  const lines: SourceLine[] = [];
  (ideas ?? []).forEach((idea, ideaIndex) => {
    (idea.validation?.sources ?? []).forEach((source, index) => {
      lines.push({
        key: `${ideaIndex}-validation-${index}`,
        ticker: idea.ticker,
        market: idea.market,
        kind: 'Validation',
        name: source.name,
        value: source.value,
        detail: null,
        method: source.method,
        date: source.date,
        url: source.url,
        currency: idea.price_currency,
      });
    });
    (idea.news ?? []).forEach((item, index) => {
      lines.push({
        key: `${ideaIndex}-news-${index}`,
        ticker: idea.ticker,
        market: idea.market,
        kind: 'News',
        name: item.source,
        value: null,
        detail: item.headline,
        method: null,
        date: item.date,
        url: item.url,
        currency: idea.price_currency,
      });
    });
    (idea.quotes ?? []).forEach((quote, index) => {
      lines.push({
        key: `${ideaIndex}-quote-${index}`,
        ticker: idea.ticker,
        market: idea.market,
        kind: 'Quote',
        name: quote.who,
        value: null,
        detail: quote.text,
        method: null,
        date: quote.date,
        url: quote.source_url,
        currency: idea.price_currency,
      });
    });
  });
  return lines;
}

export const SMALL_WEIGHT_PCT = 2;

export interface WeightTile {
  id: string;
  label: string;
  value: number;
  theme: string | null;
  hint: string;
}

/** Tiles under `threshold` percent of the book fold into one Other tile. */
export function weightTiles(ideas: Idea[] | null | undefined, threshold = SMALL_WEIGHT_PCT): WeightTile[] {
  const tiles: WeightTile[] = [];
  const small: { label: string; value: number }[] = [];
  (ideas ?? []).forEach((idea, index) => {
    if (!finite(idea.weight) || idea.weight <= 0) return;
    const label = idea.ticker ?? EM;
    if (idea.weight < threshold) {
      small.push({ label, value: idea.weight });
      return;
    }
    tiles.push({
      id: `${index}:${label}`,
      label,
      value: idea.weight,
      theme: idea.theme,
      hint: `${label}, ${pctText(idea.weight, 1)}`,
    });
  });
  if (small.length > 0) {
    const value = small.reduce((sum, item) => sum + item.value, 0);
    const names = small.map((item) => `${item.label} ${pctText(item.value, 1)}`).join(', ');
    tiles.push({
      id: 'other',
      label: `Other (${small.length})`,
      value,
      theme: null,
      hint: `Other (${small.length}): ${names}`,
    });
  }
  return tiles;
}

export function rowDelay(index: number, count: number): number {
  if (count <= 1) return 0;
  const step = Math.min(35, 420 / (count - 1));
  return Math.round(Math.min(index * step, 420));
}

export { ACTIONS };
