import {
  ACTIONS,
  MARKETS,
  MOODS,
  THEME_SCORE_KEYS,
  VERDICTS,
  type Action,
  type Idea,
  type IdeasBookSplit,
  type IdeasCheck,
  type IdeasFinancials,
  type IdeasMeta,
  type IdeasNews,
  type IdeasPayload,
  type IdeasQuote,
  type IdeasThemeScores,
  type IdeasValidation,
  type IdeasValidationSource,
  type IdeasValuation,
  type Market,
  type Mood,
  type Verdict,
} from './types';

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function currency(value: unknown): string | null {
  const raw = text(value);
  return raw ? raw.toUpperCase() : null;
}

function num(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function flag(value: unknown): boolean | null {
  if (typeof value !== 'boolean') return null;
  return value;
}

function list(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function nums(value: unknown): (number | null)[] | null {
  const items = list(value);
  if (!items) return null;
  return items.map(num);
}

function texts(value: unknown): (string | null)[] | null {
  const items = list(value);
  if (!items) return null;
  return items.map(text);
}

function parseCheck(value: unknown): IdeasCheck | null {
  const row = record(value);
  if (!row) return null;
  const check = { name: text(row.name), score: num(row.score), note: text(row.note) };
  if (check.name == null && check.score == null && check.note == null) return null;
  return check;
}

function parseThemeScores(value: unknown): IdeasThemeScores | null {
  const row = record(value);
  if (!row) return null;
  const scores = {} as IdeasThemeScores;
  for (const key of THEME_SCORE_KEYS) scores[key] = num(row[key]);
  return scores;
}

function parseBookSplit(value: unknown): IdeasBookSplit | null {
  const row = record(value);
  if (!row) return null;
  return {
    'Buy now': num(row['Buy now']),
    'Buy on dip': num(row['Buy on dip']),
    Watch: num(row.Watch),
  };
}

function parseMeta(value: unknown): IdeasMeta | null {
  const row = record(value);
  if (!row) return null;
  const checks = list(row.checks);
  return {
    as_of: text(row.as_of),
    mood: oneOf<Mood>(row.mood, MOODS),
    confidence: num(row.confidence),
    checks: checks ? checks.map(parseCheck).filter((item): item is IdeasCheck => item != null) : null,
    weekly_reading: text(row.weekly_reading),
    theme_scores: parseThemeScores(row.theme_scores),
    book_split: parseBookSplit(row.book_split),
  };
}

function parseQuote(value: unknown): IdeasQuote | null {
  const row = record(value);
  if (!row) return null;
  const quote = {
    who: text(row.who),
    date: text(row.date),
    text: text(row.text),
    source_url: text(row.source_url),
  };
  if (!quote.who && !quote.date && !quote.text && !quote.source_url) return null;
  return quote;
}

function parseFinancials(value: unknown): IdeasFinancials | null {
  const row = record(value);
  if (!row) return null;
  return {
    revenue: nums(row.revenue),
    gross_margin: nums(row.gross_margin),
    op_margin: nums(row.op_margin),
    fcf_margin: nums(row.fcf_margin),
    debt: num(row.debt),
    net_cash: num(row.net_cash),
    growth_yoy: num(row.growth_yoy),
    years: texts(row.years),
    reported_currency: currency(row.reported_currency),
  };
}

function parseNews(value: unknown): IdeasNews | null {
  const row = record(value);
  if (!row) return null;
  const item = {
    date: text(row.date),
    source: text(row.source),
    headline: text(row.headline),
    url: text(row.url),
  };
  if (!item.date && !item.source && !item.headline && !item.url) return null;
  return item;
}

function parseValuation(value: unknown): IdeasValuation | null {
  const row = record(value);
  if (!row) return null;
  return {
    intrinsic_value: num(row.intrinsic_value),
    dcf_value: num(row.dcf_value),
    crosscheck_value: num(row.crosscheck_value),
    method: text(row.method),
    growth_rate: num(row.growth_rate),
    discount_rate: num(row.discount_rate),
    terminal_growth: num(row.terminal_growth),
    margin_trend: text(row.margin_trend),
    verdict: oneOf<Verdict>(row.verdict, VERDICTS),
    reason: text(row.reason),
    model_confidence: text(row.model_confidence),
    beta: num(row.beta),
    rf_pct: num(row.rf_pct) ?? num(row.rf),
  };
}

function parseSource(value: unknown): IdeasValidationSource | null {
  const row = record(value);
  if (!row) return null;
  const source = {
    name: text(row.name),
    value: num(row.value),
    method: text(row.method),
    date: text(row.date),
    url: text(row.url),
  };
  if (!source.name && source.value == null && !source.method && !source.date && !source.url) return null;
  return source;
}

function parseValidation(value: unknown): IdeasValidation | null {
  const row = record(value);
  if (!row) return null;
  const sources = list(row.sources);
  return {
    sources: sources ? sources.map(parseSource).filter((item): item is IdeasValidationSource => item != null) : null,
    range_min: num(row.range_min),
    range_max: num(row.range_max),
    median: num(row.median),
    divergence_flag: flag(row.divergence_flag),
    divergence_pct: num(row.divergence_pct),
  };
}

function parseIdea(value: unknown): Idea | null {
  const row = record(value);
  if (!row) return null;
  const quotes = list(row.quotes);
  const news = list(row.news);
  return {
    ticker: text(row.ticker),
    name: text(row.name),
    market: oneOf<Market>(row.market, MARKETS),
    theme: text(row.theme),
    action: oneOf<Action>(row.action, ACTIONS),
    weight: num(row.weight),
    price: num(row.price),
    price_currency: currency(row.price_currency),
    sparkline: nums(row.sparkline),
    conviction: num(row.conviction),
    macro_fit: text(row.macro_fit),
    thesis: text(row.thesis),
    quotes: quotes ? quotes.map(parseQuote).filter((item): item is IdeasQuote => item != null) : null,
    self_promotion: flag(row.self_promotion),
    financials: parseFinancials(row.financials),
    news: news ? news.map(parseNews).filter((item): item is IdeasNews => item != null) : null,
    valuation: parseValuation(row.valuation),
    validation: parseValidation(row.validation),
  };
}

export function parseIdeasPayload(value: unknown): IdeasPayload {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      return { meta: null, ideas: [] };
    }
  }
  const row = record(parsed);
  if (!row) return { meta: null, ideas: [] };
  const ideas = list(row.ideas);
  return {
    meta: parseMeta(row.meta),
    ideas: ideas ? ideas.map(parseIdea).filter((item): item is Idea => item != null) : [],
  };
}

export function usesExampleFixture(databaseUrl: string | null | undefined): boolean {
  return !databaseUrl?.trim();
}

export function showsExampleBanner(source: 'database' | 'example' | 'none'): boolean {
  return source === 'example';
}
