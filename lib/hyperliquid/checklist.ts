import type { DeskSnapshot } from '@/lib/hyperliquid/types';
import { equitySeries, summarise, sydneyDayCount, sydneyMidnight, sydneyWhen, type MarkSummary } from '@/lib/hyperliquid/marks';
import { strategyName } from '@/lib/hyperliquid/words';

export type Dot = 'green' | 'amber' | 'rose' | 'grey';

const FRESH_MS = 5 * 60 * 1000;
const OFFLINE_MS = 15 * 60 * 1000;
const COIN: Record<string, string> = { BTC: 'Bitcoin', ETH: 'Ether', SOL: 'Solana' };

export type BoardChip = { key: string; dot: Dot; text: string };
export type BoardTrade = {
  coin: string;
  side: string;
  entry: string;
  live: string | null;
  delayed: boolean;
  pnl: string | null;
  pnlPct: string | null;
  up: boolean | null;
  opened: string | null;
};
export type DeskBoard = {
  equity: string;
  marked: boolean;
  sinceAmount: string;
  sincePct: string;
  sinceUp: boolean | null;
  partial: boolean;
  chips: BoardChip[];
  points: { t: number; equity: number }[];
  historyNote: string | null;
  trades: BoardTrade[];
  entered: string | null;
  trialDay: number;
  trialDays: number;
};

export type ChecklistView = {
  headline: { dot: Dot; title: string; body: string };
  rows: { key: string; dot: Dot; title: string; body: string }[];
  tape: { market: string; text: string; spark: number[] }[];
  trial: { day: number; days: number; label: string; note: string };
  footer: string;
  todayPct: number;
  todayHelp: string;
  board: DeskBoard;
};

export function checklistView(desk: DeskSnapshot, now: Date): ChecklistView {
  const start = desk.pnl.start_usdc;
  const book = desk.pnl.shadow_equity_usdc;
  const taken = desk.positions.filter((row) => row.counts_toward_limits);
  const midnight = sydneyMidnight(now).getTime();
  const fromCurve = [...desk.equity_curve].filter((point) => point.t && Date.parse(point.t) < midnight).pop();
  const bookAtMidnight = desk.book_at_midnight_usdc ?? fromCurve?.equity ?? start;
  const summary = summarise({
    now,
    start,
    book,
    bookAtMidnight,
    positions: taken.map((row) => ({
      market: row.market,
      side: row.side,
      entry: row.entry,
      stop: row.stop,
      size: row.size && row.size > 0 ? row.size : row.entry > 0 ? row.notional_usdc / row.entry : 0,
      opened: row.opened ?? null,
      strategy: row.strategy,
    })),
    prices: desk.prices ?? [],
  });
  const checked = desk.status.heartbeat_at ? sydneyWhen(new Date(desk.status.heartbeat_at)) : null;
  const working = workingDot(desk, now);
  const day = trialDay(desk, now);
  const days = desk.status.window_days || 28;
  const peak = desk.health.drawdown > 0 && desk.health.drawdown < 1
    ? book / (1 - desk.health.drawdown)
    : Math.max(book, summary.marked ?? book);
  const markedEquity = summary.marked ?? book;
  const markedDrawdown = peak > 0 ? Math.max(0, (peak - markedEquity) / peak) : 0;
  return {
    headline: headline(summary, working, checked, taken.length),
    rows: [
      workingRow(working, checked),
      upDownRow(summary, taken.length),
      holdingRow(summary, desk.health.limits.max_positions),
      limitRow(desk),
      stopRow(summary, markedDrawdown, desk.health.limits, taken.length),
      readyRow(day, days),
    ],
    tape: tapeLines(summary),
    trial: {
      day,
      days,
      label: `Paper trial: day ${day} of ${days}`,
      note: 'A go / no-go on testnet waits until this window is finished — and even then the strategy may still be unproven.',
    },
    footer: 'Paper trading only. A US$ paper book, starting at $1,000, max 2x. Bitcoin, Ether and Solana only in this loop. Stocks, gold and oil are not being traded here yet.',
    todayPct: summary.todayPct,
    todayHelp: summary.todayComplete
      ? "Today's paper result in Sydney time, including fresh marks on open trades. A 2% loss lights this meter. The engine's own stop still clears on the UTC day."
      : summary.todayPartial
        ? "Today's result is partial. A fresh mid is on the tape, but there is no price at Sydney midnight, so today is not a full reading. Since-start marked equity uses the fresh mids. The engine's own stop still clears on the UTC day."
        : "Sydney-time change in the stored book, plus any open trade with a fresh price. A price older than two minutes is left out. The engine's own stop still clears on the UTC day.",
    board: boardView(desk, summary, working, markedDrawdown, day, days),
  };
}

function workingDot(desk: DeskSnapshot, now: Date): Dot {
  if (desk.status.halt) return 'rose';
  if (!desk.status.heartbeat_at) return 'rose';
  const at = Date.parse(desk.status.heartbeat_at);
  if (!Number.isFinite(at)) return 'rose';
  const age = now.getTime() - at;
  if (age >= OFFLINE_MS) return 'rose';
  if (age >= FRESH_MS || desk.status.drain || desk.status.pause_new_entries) return 'amber';
  return 'green';
}

export function trialDay(desk: DeskSnapshot, now: Date): number {
  const started = desk.started_at || desk.equity_curve.find((point) => point.t)?.t;
  if (!started) return desk.status.window_day > 0 ? desk.status.window_day : 0;
  const start = new Date(started);
  const endStamp = desk.status.heartbeat_at || desk.as_of;
  const end = endStamp ? new Date(endStamp) : now;
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return sydneyDayCount(start, end);
}

function headline(summary: MarkSummary, working: Dot, checked: string | null, openCount: number): ChecklistView['headline'] {
  if (working === 'rose') {
    return {
      dot: 'rose',
      title: 'Not running',
      body: checked
        ? `The paper engine has not checked in since ${checked}.`
        : 'The paper engine has not checked in.',
    };
  }
  if (working === 'amber') {
    return {
      dot: 'amber',
      title: 'The last check is getting old',
      body: checked ? `Last check ${checked}.` : 'The last check has no time on it.',
    };
  }
  if (summary.marksFresh && summary.marked != null && !summary.todayComplete) {
    const since = summary.sinceStart ?? 0;
    const title = Math.abs(since) < 0.005
      ? 'Running, marked even with the start'
      : since > 0
        ? `Running, up ${dollars(since)} since start on paper`
        : `Running, down ${dollars(since)} since start on paper`;
    return {
      dot: 'green',
      title,
      body: `Marked equity is ${money(summary.marked)}. Today's result is partial: there is no price at or before Sydney midnight, so today is not a full reading.`,
    };
  }
  let title = 'Running, but not making or losing money yet';
  if (summary.todayComplete && summary.today < -0.005) title = `Running, down ${dollars(summary.today)} today on paper`;
  if (summary.todayComplete && summary.today > 0.005) title = `Running, up ${dollars(summary.today)} today on paper`;
  const book = money(summary.book);
  const flat = Math.abs(summary.book - summary.start) < 0.005
    ? `The paper book is still ${book}.`
    : `The stored paper book is ${money(summary.book)}.`;
  const holding = openCount === 0
    ? 'No taken paper trade is open.'
    : `${openCount === 1 ? 'One trade is' : `${capital(wordCount(openCount))} trades are`} open, and ${openCount === 1 ? 'it is' : 'they are'} not priced to the market.`;
  const body = summary.todayComplete
    ? `The engine last checked in at ${checked ?? 'an unknown time'}. The marked paper book is ${money(summary.marked ?? summary.book)}.`
    : `The engine last checked in at ${checked ?? 'an unknown time'}. ${flat} ${holding}`;
  return { dot: 'green', title, body };
}

function workingRow(dot: Dot, checked: string | null): ChecklistView['rows'][number] {
  if (dot === 'rose') {
    return {
      key: 'working',
      dot,
      title: 'Is it working?',
      body: checked
        ? `No. The last check was ${checked}.`
        : 'No. There is no check-in from the paper engine.',
    };
  }
  if (dot === 'amber') {
    return {
      key: 'working',
      dot,
      title: 'Is it working?',
      body: `The last check is getting old. Last check ${checked ?? 'at an unknown time'}.`,
    };
  }
  return {
    key: 'working',
    dot,
    title: 'Is it working?',
    body: `Yes. The paper engine is running. Last check ${checked ?? 'just now'}.`,
  };
}

function upDownRow(summary: MarkSummary, openCount: number): ChecklistView['rows'][number] {
  if (summary.todayPartial && summary.marked != null) {
    const since = summary.sinceStart ?? 0;
    return {
      key: 'pnl',
      dot: 'grey',
      title: 'Am I up or down?',
      body: `Marked equity is ${money(summary.marked)}, ${move(since)} (${signedPct(summary.sinceStartPct ?? 0)}) since the start. Today's result is partial: there is no price at or before Sydney midnight.`,
    };
  }
  if (!summary.todayComplete) {
    const tape = summary.tapes.some((row) => row.history !== 'empty')
      ? 'The latest price is stale, so it is shown as stale and is not used as a live mark.'
      : 'There is no price tape yet.';
    const change = Math.abs(summary.book - summary.start) < 0.005 ? 'unchanged at' : 'at';
    const pct = signedPct(summary.start ? (summary.book - summary.start) / summary.start : 0);
    return {
      key: 'pnl',
      dot: 'grey',
      title: 'Am I up or down?',
      body: `The stored paper book is ${change} ${money(summary.book)}, or ${pct}. That is not the full picture: the ${openCount === 1 ? 'open trade is' : `${wordCount(openCount)} open trades are`} not marked to a live price, and ${tape.charAt(0).toLowerCase()}${tape.slice(1)}`,
    };
  }
  const today = move(summary.today);
  const since = move(summary.sinceStart ?? 0);
  const legs = summary.positions
    .map((row) => {
      const name = COIN[row.market] ?? row.market;
      const side = row.side === 'short' ? 'short' : 'long';
      const pnl = row.unrealised == null ? 'unpriced' : `${move(row.unrealised)} (${signedPct(row.unrealisedPct ?? 0)})`;
      return `The ${name} ${side} is ${pnl}.`;
    })
    .join(' ');
  const down = (summary.today < -0.005) || ((summary.sinceStart ?? 0) < -0.005);
  return {
    key: 'pnl',
    dot: down ? 'rose' : 'green',
    title: 'Am I up or down?',
    body: `The marked paper book is ${money(summary.marked ?? summary.book)}, ${today} today and ${since} since the start. ${legs}`.trim(),
  };
}

function holdingRow(summary: MarkSummary, maxPositions: number): ChecklistView['rows'][number] {
  const rows = summary.positions;
  if (!rows.length) {
    return {
      key: 'holding',
      dot: 'grey',
      title: 'What is it holding?',
      body: 'Nothing. No taken paper trade is open.',
    };
  }
  const sides = new Set(rows.map((row) => row.side));
  const sideWord = sides.size === 1 ? (rows[0].side === 'short' ? 'shorts' : 'longs') : 'trades';
  const names = list(rows.map((row) => COIN[row.market] ?? row.market));
  const rules = Array.from(new Set(rows.map((row) => strategyName(row.strategy))));
  const rule = rules.length === 1 ? rules[0] : list(rules);
  const bias = sides.size === 1 && rows[0].side === 'short'
    ? ' that said the market was falling'
    : sides.size === 1 && rows[0].side === 'long'
      ? ' that said the market was rising'
      : '';
  const entered = rows.map((row) => row.opened).filter((value): value is string => Boolean(value)).sort()[0];
  const when = entered ? ` Entered on ${sydneyDay(new Date(entered))}.` : '';
  const cap = rows.length >= maxPositions ? ' This is the maximum of three trades.' : '';
  const detail = rows
    .filter((row) => row.mid != null)
    .map((row) => {
      const name = COIN[row.market] ?? row.market;
      const price = row.stale ? `${px(row.mid ?? 0)} (stale)` : px(row.mid ?? 0);
      const risk = row.atRisk == null ? '' : `, about ${dollars(row.atRisk)} at risk`;
      return `${name} entered at ${px(row.entry)}, last price ${price}, stop ${px(row.stop)}${risk}.`;
    })
    .join(' ');
  return {
    key: 'holding',
    dot: rows.length >= maxPositions ? 'amber' : 'green',
    title: 'What is it holding?',
    body: `${wordCount(rows.length, true)} paper ${sideWord} — ${names} — from the ${rule}${bias}.${when}${cap}${detail ? ` ${detail}` : ''}`,
  };
}

function limitRow(desk: DeskSnapshot): ChecklistView['rows'][number] {
  const risk = desk.health.open_risk;
  const limits = desk.health.limits;
  const crypto = risk.cluster_risk.crypto ?? 0;
  const over = risk.positions > limits.max_positions
    || risk.gross_leverage > limits.max_leverage + 1e-9
    || risk.total_risk > limits.total_risk_cap + 1e-9
    || crypto > limits.cluster_risk_cap + 1e-9;
  const near = risk.positions >= limits.max_positions
    || risk.gross_leverage >= limits.max_leverage * 0.8
    || risk.total_risk >= limits.total_risk_cap * 0.8
    || crypto >= limits.cluster_risk_cap * 0.8;
  const atCrypto = crypto >= limits.cluster_risk_cap - 1e-6 && crypto <= limits.cluster_risk_cap + 1e-6;
  const cryptoText = atCrypto
    ? 'Risk in the crypto group is at the 1.5% cap, so it cannot add another crypto trade.'
    : `Crypto risk is ${share(crypto)} of a ${share(limits.cluster_risk_cap)} cap.`;
  const leverage = `Leverage is ${risk.gross_leverage < 1 ? 'only ' : ''}${trim(risk.gross_leverage)}x of ${trim(limits.max_leverage)}x.`;
  const total = `Total risk is ${share(risk.total_risk)} of a ${share(limits.total_risk_cap)} cap.`;
  const positions = `${risk.positions} of ${limits.max_positions} trades.`;
  return {
    key: 'limits',
    dot: over ? 'rose' : near ? 'amber' : 'green',
    title: 'Is anything near a limit?',
    body: `${over || near ? 'Yes. ' : 'No. '}${cryptoText} ${total} ${leverage} ${positions}`,
  };
}

function stopRow(
  summary: MarkSummary,
  drawdown: number,
  limits: DeskSnapshot['health']['limits'],
  openCount: number,
): ChecklistView['rows'][number] {
  const knownPct = summary.todayComplete
    ? summary.todayPct
    : Math.min(summary.todayPct, summary.realizedTodayPct);
  const dailyHit = knownPct <= -limits.daily_loss_stop + 1e-9;
  const killHit = drawdown >= limits.drawdown_kill - 1e-12;
  if (dailyHit || killHit) {
    const which = dailyHit
      ? `Today's paper loss is ${dollars(summary.today)}, which is at the 2% daily stop.`
      : 'The drop from the peak is at the 10% kill switch.';
    return { key: 'stops', dot: 'rose', title: 'Has a stop been hit?', body: `Yes. ${which}` };
  }
  const known = Math.abs(summary.realizedToday) < 0.005
    ? 'The stored book is unchanged today.'
    : `The stored book is ${move(summary.realizedToday)} today.`;
  if (!summary.todayComplete && openCount > 0) {
    return {
      key: 'stops',
      dot: 'green',
      title: 'Has a stop been hit?',
      body: `No. The 2% daily stop and the 10% kill switch are not on. ${known} The open trades are not marked, so this is not a full reading.`,
    };
  }
  const today = Math.abs(summary.today) < 0.005 ? 'flat' : move(summary.today);
  return {
    key: 'stops',
    dot: 'green',
    title: 'Has a stop been hit?',
    body: `No. The 2% daily stop and the 10% kill switch are not on. Today's paper result is ${today === 'flat' ? 'flat' : today}.`,
  };
}

function readyRow(day: number, days: number): ChecklistView['rows'][number] {
  return {
    key: 'ready',
    dot: 'rose',
    title: 'Is it ready for testnet or real money?',
    body: `No. This is day ${day} of a ${days}-day paper trial. The strategy is not proven. No real order has been sent.`,
  };
}

function tapeLines(summary: MarkSummary): ChecklistView['tape'] {
  if (summary.tapes.every((row) => row.history === 'empty')) return [];
  return summary.tapes.map((row) => {
    const name = COIN[row.market] ?? row.market;
    if (row.history === 'empty' || row.mid == null) return { market: row.market, text: `${name}: no price yet`, spark: [] };
    if (row.history === 'building') {
      const stale = row.stale ? ', stale' : '';
      return { market: row.market, text: `${name} ${px(row.mid)}${stale}: building price history`, spark: [] };
    }
    const stale = row.stale ? ' stale' : '';
    return {
      market: row.market,
      text: `${name} ${px(row.mid)} ${signedPct(row.change ?? 0)}${stale}`,
      spark: row.spark,
    };
  });
}

function wordCount(count: number, capitalise = false): string {
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
  const word = words[count] ?? String(count);
  return capitalise ? capital(word) : word;
}

function capital(word: string): string {
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

function list(items: string[]): string {
  const unique = Array.from(new Set(items));
  if (unique.length <= 1) return unique[0] ?? '';
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
  return `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
}

function money(value: number): string {
  const whole = Math.abs(value - Math.round(value)) < 0.005;
  const digits = whole ? 0 : 2;
  return `$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function dollars(value: number): string {
  return `$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function move(value: number): string {
  if (value < -0.005) return `down ${dollars(value)}`;
  if (value > 0.005) return `up ${dollars(value)}`;
  return 'unchanged';
}

function signedPct(value: number): string {
  const shown = `${(Math.abs(value) * 100).toFixed(1)}%`;
  if (value < -0.00005) return `−${shown}`;
  if (value > 0.00005) return `+${shown}`;
  return '0.0%';
}

function share(value: number): string {
  const pct = Math.round(value * 1000) / 10;
  const text = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
  return `${text}%`;
}

function trim(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function px(value: number): string {
  const whole = Math.abs(value - Math.round(value)) < 0.005;
  if (value >= 100 && whole) return `$${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function boardView(
  desk: DeskSnapshot,
  summary: MarkSummary,
  working: Dot,
  drawdown: number,
  day: number,
  days: number,
): DeskBoard {
  const marked = summary.marksFresh && summary.marked != null;
  const equity = marked ? summary.marked! : summary.book;
  const since = marked ? (summary.sinceStart ?? 0) : summary.book - summary.start;
  const sincePct = marked
    ? (summary.sinceStartPct ?? 0)
    : (summary.start ? (summary.book - summary.start) / summary.start : 0);
  const taken = summary.positions;
  const series = equitySeries({
    start: summary.start,
    fills: desk.equity_curve,
    positions: taken.map((row) => ({
      market: row.market,
      side: row.side,
      entry: row.entry,
      size: row.size,
      opened: row.opened,
    })),
    prices: desk.prices ?? [],
  });
  const openedDays = taken
    .map((row) => (row.opened ? sydneyDay(new Date(row.opened)) : null))
    .filter((value): value is string => Boolean(value));
  const uniqueDays = Array.from(new Set(openedDays));
  return {
    equity: `US$${equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    marked,
    sinceAmount: signedDollars(since),
    sincePct: signedPct(sincePct).replace('−', '-'),
    sinceUp: Math.abs(since) < 0.005 ? null : since > 0,
    partial: summary.todayPartial,
    chips: [
      engineChip(working),
      stopChip(summary, drawdown, desk.health.limits),
      riskChip(desk),
      { key: 'ready', dot: 'rose', text: 'Not ready for real money' },
    ],
    points: series.points,
    historyNote: series.historySince == null ? null : `price history since ${sydneyWhen(new Date(series.historySince))}`,
    trades: taken.map((row) => {
      const up = row.unrealised == null ? null : row.unrealised > 0.005 ? true : row.unrealised < -0.005 ? false : null;
      return {
        coin: COIN[row.market] ?? row.market,
        side: row.side,
        entry: px(row.entry),
        live: row.mid == null ? null : px(row.mid),
        delayed: row.stale && row.mid != null,
        pnl: row.unrealised == null ? null : signedDollars(row.unrealised),
        pnlPct: row.unrealisedPct == null ? null : signedPct(row.unrealisedPct).replace('−', '-'),
        up,
        opened: uniqueDays.length === 1 || !row.opened ? null : sydneyDay(new Date(row.opened)),
      };
    }),
    entered: uniqueDays.length === 1 ? `All entered ${uniqueDays[0]}` : null,
    trialDay: day,
    trialDays: days,
  };
}

function engineChip(working: Dot): BoardChip {
  if (working === 'rose') return { key: 'engine', dot: 'rose', text: 'Engine not running' };
  if (working === 'amber') return { key: 'engine', dot: 'amber', text: 'Last check getting old' };
  return { key: 'engine', dot: 'green', text: 'Engine running' };
}

function stopChip(summary: MarkSummary, drawdown: number, limits: DeskSnapshot['health']['limits']): BoardChip {
  const knownPct = summary.todayComplete ? summary.todayPct : Math.min(summary.todayPct, summary.realizedTodayPct);
  if (knownPct <= -limits.daily_loss_stop + 1e-9) return { key: 'stops', dot: 'rose', text: 'Daily stop hit' };
  if (drawdown >= limits.drawdown_kill - 1e-12) return { key: 'stops', dot: 'rose', text: 'Kill switch hit' };
  return { key: 'stops', dot: 'green', text: 'Stops not hit' };
}

function riskChip(desk: DeskSnapshot): BoardChip {
  const risk = desk.health.open_risk;
  const limits = desk.health.limits;
  const crypto = risk.cluster_risk.crypto ?? 0;
  const over = risk.positions > limits.max_positions
    || risk.gross_leverage > limits.max_leverage + 1e-9
    || risk.total_risk > limits.total_risk_cap + 1e-9
    || crypto > limits.cluster_risk_cap + 1e-9;
  const atCap = risk.positions >= limits.max_positions
    || risk.gross_leverage >= limits.max_leverage - 1e-9
    || risk.total_risk >= limits.total_risk_cap - 1e-6
    || crypto >= limits.cluster_risk_cap - 1e-6;
  return {
    key: 'risk',
    dot: over ? 'rose' : atCap ? 'amber' : 'green',
    text: `Crypto risk ${share(crypto)} of ${share(limits.cluster_risk_cap)} cap · ${trim(risk.gross_leverage)}x of ${trim(limits.max_leverage)}x`,
  };
}

function signedDollars(value: number): string {
  const text = dollars(value);
  if (value < -0.005) return `-${text}`;
  if (value > 0.005) return `+${text}`;
  return text;
}

function sydneyDay(when: Date): string {
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
  }).format(when);
}
