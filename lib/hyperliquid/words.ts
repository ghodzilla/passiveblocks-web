const STRATEGY: Record<string, string> = {
  tsmom_4h: '4-hour trend rule',
  utc_range_break: 'overnight range break',
  trend_donchian_1h: 'price-channel break',
  meanrev_15m: '15-minute mean reversion',
  funding_fade_1h: 'funding fade',
  btc_hold_1x: 'baseline that just holds bitcoin',
  random_entry: 'baseline that enters at random',
};

const VERDICT: Record<string, string> = {
  accept: 'take it',
  reject: "don't take it",
  verify_more: 'needs another look',
  trade: 'take it',
  skip: "don't take it",
};

const SKIP: Record<string, string> = {
  bad_book: 'prices too far apart or market too thin',
  max_positions: 'three trades already open',
  verify_expired: 'the extra look ran out of time',
  baseline: 'a comparison only',
  cluster_risk: 'that group is already at its risk cap',
  non_positive_edge: 'the planned edge was not positive',
  session: 'outside the trading session',
  stale: 'the market data was too old',
};

const BOOK: Record<string, string> = {
  gated: 'paper book',
  ungated: 'comparison trades',
  shadow: 'paper book',
};

export const AUTONOMY_L1 = 'It can watch and keep a paper book; it cannot send real trades.';

export function strategyName(code: string | null | undefined): string {
  if (!code) return 'a recorded rule';
  return STRATEGY[code] ?? code.replaceAll('_', ' ');
}

export function verdictName(code: string | null | undefined): string {
  if (!code) return 'no safety check';
  return VERDICT[code] ?? code.replaceAll('_', ' ');
}

export function skipName(code: string | null | undefined): string {
  if (!code) return 'not taken';
  return SKIP[code] ?? code.replaceAll('_', ' ');
}

export function bookName(code: string | null | undefined): string {
  if (!code) return 'paper book';
  return BOOK[code] ?? code.replaceAll('_', ' ');
}

export function safetyCheckName(): string {
  return 'safety check';
}
