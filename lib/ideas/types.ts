/**
 * Shape of `ideas_snapshot.payload`.
 * Units live in docs/ideas-payload.md.
 * Every field may be null. The page renders null as an em dash.
 */

export const MOODS = ['Red', 'Amber', 'Green'] as const;
export type Mood = (typeof MOODS)[number];

export const MARKETS = ['US', 'ASX'] as const;
export type Market = (typeof MARKETS)[number];

export const ACTIONS = ['Buy now', 'Buy on dip', 'Watch'] as const;
export type Action = (typeof ACTIONS)[number];

export const VERDICTS = ['Under', 'Fair', 'Over', 'Mixed', 'Not enough data'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const THEME_SCORE_KEYS = ['AI', 'Growth', 'Credit', 'Policy'] as const;
export type ThemeScoreKey = (typeof THEME_SCORE_KEYS)[number];

export interface IdeasCheck {
  /** Short dial label. */
  name: string | null;
  /** 0–100. */
  score: number | null;
  /** One short sentence. */
  note: string | null;
}

export interface IdeasThemeScores {
  AI: number | null;
  Growth: number | null;
  Credit: number | null;
  Policy: number | null;
}

export interface IdeasBookSplit {
  'Buy now': number | null;
  'Buy on dip': number | null;
  Watch: number | null;
}

export interface IdeasMeta {
  /** ISO-8601 timestamp or calendar date. */
  as_of: string | null;
  mood: Mood | null;
  /** 0–100. */
  confidence: number | null;
  checks: IdeasCheck[] | null;
  weekly_reading: string | null;
  theme_scores: IdeasThemeScores | null;
  /** Percent of the book in each action. */
  book_split: IdeasBookSplit | null;
}

export interface IdeasQuote {
  who: string | null;
  /** Calendar date, YYYY-MM-DD. */
  date: string | null;
  text: string | null;
  source_url: string | null;
}

export interface IdeasFinancials {
  /** Millions of listing currency, oldest year first. */
  revenue: (number | null)[] | null;
  /** Percent. */
  gross_margin: (number | null)[] | null;
  /** Percent. Operating margin. */
  op_margin: (number | null)[] | null;
  /** Percent. Free-cash-flow margin. */
  fcf_margin: (number | null)[] | null;
  /** Millions of listing currency. */
  debt: number | null;
  /** Millions of listing currency. Positive means net cash. */
  net_cash: number | null;
  /** Percent, year on year. */
  growth_yoy: number | null;
  /** Year labels, same order as the arrays above. */
  years: (string | null)[] | null;
  /** ISO currency of the reported figures, when it differs from the listing. */
  reported_currency: string | null;
}

export interface IdeasNews {
  date: string | null;
  source: string | null;
  headline: string | null;
  url: string | null;
}

export interface IdeasValuation {
  /** Listing currency per share. The estimate the page plots. */
  intrinsic_value: number | null;
  /** Listing currency per share. */
  dcf_value: number | null;
  /** Listing currency per share. */
  crosscheck_value: number | null;
  method: string | null;
  /** Percent a year, not a fraction. */
  growth_rate: number | null;
  /** Percent, not a fraction. */
  discount_rate: number | null;
  /** Percent, not a fraction. */
  terminal_growth: number | null;
  margin_trend: string | null;
  verdict: Verdict | null;
  reason: string | null;
  /** Author's label, usually High, Medium, or Low. Other short labels are kept. */
  model_confidence: string | null;
  /** Equity beta used in the discount rate. Unitless. */
  beta: number | null;
  /** Risk-free rate, percent a year. */
  rf_pct: number | null;
}

export interface IdeasValidationSource {
  name: string | null;
  /** Listing currency per share. */
  value: number | null;
  method: string | null;
  date: string | null;
  url: string | null;
}

export interface IdeasValidation {
  sources: IdeasValidationSource[] | null;
  /** Listing currency per share. */
  range_min: number | null;
  /** Listing currency per share. */
  range_max: number | null;
  /** Listing currency per share. */
  median: number | null;
  /** Author's flag. The page does not compute it. */
  divergence_flag: boolean | null;
  /**
   * Percent gap versus the published value.
   * The page marks an absolute gap above 20. It does not compute the number.
   */
  divergence_pct: number | null;
}

export interface Idea {
  ticker: string | null;
  name: string | null;
  market: Market | null;
  /** Free label. The four theme scores live on meta, not here. */
  theme: string | null;
  action: Action | null;
  /** Percent of the book. */
  weight: number | null;
  /** Listing currency per share. USD for US, AUD for ASX, unless price_currency is set. */
  price: number | null;
  /** ISO currency of the price and the per-share estimates. */
  price_currency: string | null;
  /** Oldest first. Listing currency per share. */
  sparkline: (number | null)[] | null;
  /** 0–100. */
  conviction: number | null;
  macro_fit: string | null;
  thesis: string | null;
  quotes: IdeasQuote[] | null;
  /** True when the note promotes the author's own product, service, or firm. */
  self_promotion: boolean | null;
  financials: IdeasFinancials | null;
  news: IdeasNews[] | null;
  valuation: IdeasValuation | null;
  validation: IdeasValidation | null;
}

export interface IdeasPayload {
  meta: IdeasMeta | null;
  ideas: Idea[] | null;
}
