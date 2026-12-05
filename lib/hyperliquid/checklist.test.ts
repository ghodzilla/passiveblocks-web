import assert from 'node:assert/strict';
import test from 'node:test';
import { checklistView } from './checklist';
import { change24h, equitySeries, priceIsStale, summarise, sydneyMidnight, unrealised } from './marks';
import snapshot from './replaySnapshot.json';
import type { DeskSnapshot } from './types';
import { AUTONOMY_L1, bookName, skipName, strategyName, verdictName } from './words';

const recorded = snapshot as DeskSnapshot;
const NOW = new Date('2026-11-30T18:48:00Z');

function desk(patch: Partial<DeskSnapshot> = {}): DeskSnapshot {
  return {
    ...recorded,
    ...patch,
    status: { ...recorded.status, heartbeat_at: '2026-11-30T18:46:00Z', halt: false, drain: false, pause_new_entries: false, ...patch.status },
    pnl: { ...recorded.pnl, start_usdc: 1000, shadow_equity_usdc: 1000, shadow_pnl_usdc: 0, shadow_pnl_pct: 0, ...patch.pnl },
    health: {
      ...recorded.health,
      stale_blocks: 40,
      drawdown: 0,
      ...patch.health,
      open_risk: {
        positions: 3,
        gross_leverage: 0.31,
        cluster_risk: { crypto: 0.015 },
        total_risk: 0.015,
        daily_pnl_pct: 0,
        ...patch.health?.open_risk,
      },
      limits: { ...recorded.health.limits, ...patch.health?.limits },
    },
    positions: patch.positions ?? [
      trade('BTC', 91000, 93000),
      trade('ETH', 3100, 3300),
      trade('SOL', 140, 150),
    ],
    prices: patch.prices ?? [],
    started_at: patch.started_at ?? '2026-11-28T13:00:00Z',
    equity_curve: patch.equity_curve ?? [{ t: '2026-11-28T13:00:00Z', equity: 1000 }],
    signals: [],
    plans: [],
    events: [],
  };
}

function trade(market: string, entry: number, stop: number): DeskSnapshot['positions'][number] {
  return {
    strategy: 'tsmom_4h',
    market,
    side: 'short',
    book: 'gated',
    entry,
    stop,
    target: entry * 0.9,
    notional_usdc: entry,
    size: 1,
    opened: '2026-11-28T02:00:00Z',
    funding_usdc: 0,
    counts_toward_limits: true,
    stop_in_plan: true,
    stop_note: 'The stop is in the plan.',
  };
}

test('mark to market uses side, size, entry and mid', () => {
  assert.equal(unrealised('long', 100, 2, 101.5), 3);
  assert.equal(unrealised('short', 100, 2, 97), 6);
  assert.equal(unrealised('short', 100, 2, 104), -8);
});

test("today's paper result follows Sydney midnight", () => {
  assert.equal(sydneyMidnight(NOW).toISOString(), '2026-11-30T13:00:00.000Z');
  const view = summarise({
    now: NOW,
    start: 1000,
    book: 1000,
    bookAtMidnight: 1000,
    positions: [{ market: 'BTC', side: 'short', entry: 100, stop: 110, size: 2, opened: '2026-11-28T01:00:00Z', strategy: 'tsmom_4h' }],
    prices: [
      { market: 'BTC', at: '2026-11-30T12:59:00Z', mid: 100 },
      { market: 'BTC', at: '2026-11-30T18:47:30Z', mid: 97 },
    ],
  });
  assert.equal(view.todayComplete, true);
  assert.equal(view.realizedToday, 0);
  assert.equal(view.today, 6);
  assert.equal(view.todayPct, 0.006);
  assert.equal(view.marked, 1006);
});

test('a price older than two minutes stays stale and is not invented', () => {
  assert.equal(priceIsStale('2026-11-30T18:46:30Z', NOW), false);
  assert.equal(priceIsStale('2026-11-30T18:45:00Z', NOW), true);
  const view = summarise({
    now: NOW,
    start: 1000,
    book: 1000,
    bookAtMidnight: 1000,
    positions: [{ market: 'BTC', side: 'short', entry: 100, stop: 110, size: 2, opened: '2026-11-28T01:00:00Z', strategy: 'tsmom_4h' }],
    prices: [{ market: 'BTC', at: '2026-11-30T18:45:00Z', mid: 97 }],
  });
  assert.equal(view.positions[0].stale, true);
  assert.equal(view.positions[0].mid, 97);
  assert.equal(view.positions[0].unrealised, null);
  assert.equal(view.todayComplete, false);
  assert.equal(view.marked, null);
  assert.equal(view.today, 0);
  assert.equal(change24h([{ at: NOW.getTime() - 60_000, mid: 10 }, { at: NOW.getTime(), mid: 11 }]), null);
});

test('old stale-data warnings do not paint a fresh check red', () => {
  const view = checklistView(desk(), NOW);
  assert.equal(view.rows.find((row) => row.key === 'working')?.dot, 'green');
  assert.match(view.headline.title, /Running, but not making or losing money yet/);
  assert.match(view.headline.body, /not priced to the market/);
  assert.equal(view.rows.find((row) => row.key === 'pnl')?.dot, 'grey');
  assert.match(view.rows.find((row) => row.key === 'pnl')?.body ?? '', /no price tape yet/);
  assert.equal(view.rows.find((row) => row.key === 'holding')?.dot, 'amber');
  assert.match(view.rows.find((row) => row.key === 'holding')?.body ?? '', /4-hour trend rule/);
  assert.match(view.rows.find((row) => row.key === 'holding')?.body ?? '', /Ether/);
  assert.equal(view.rows.find((row) => row.key === 'limits')?.dot, 'amber');
  assert.match(view.rows.find((row) => row.key === 'limits')?.body ?? '', /1\.5% cap/);
  const risk = view.board.chips.find((chip) => chip.key === 'risk');
  assert.equal(risk?.dot, 'amber');
  assert.match(risk?.text ?? '', /Crypto risk 1\.5% of 1\.5% cap · 0\.31x of 2x/);
  assert.equal(view.board.chips.find((chip) => chip.key === 'engine')?.text, 'Engine running');
  assert.equal(view.board.chips.find((chip) => chip.key === 'stops')?.text, 'Stops not hit');
  assert.equal(view.board.chips.find((chip) => chip.key === 'ready')?.text, 'Not ready for real money');
  assert.equal(view.rows.find((row) => row.key === 'stops')?.dot, 'green');
  assert.match(view.rows.find((row) => row.key === 'stops')?.body ?? '', /not a full reading/);
  assert.equal(view.rows.find((row) => row.key === 'ready')?.dot, 'rose');
  assert.match(view.rows.find((row) => row.key === 'ready')?.body ?? '', /day 3 of a 28-day/);
  assert.equal(view.trial.day, 3);
  const offline = checklistView(desk({ status: { ...recorded.status, heartbeat_at: '2026-11-30T18:00:00Z' } }), NOW);
  assert.equal(offline.rows.find((row) => row.key === 'working')?.dot, 'rose');
  assert.doesNotMatch(JSON.stringify(view), /Realized \+ unrealized/i);
});

test('a fresh mark moves today and a two percent loss lights the stop', () => {
  const marked = checklistView(desk({
    prices: [
      { market: 'BTC', at: '2026-11-30T12:59:00Z', mid: 91000 },
      { market: 'BTC', at: '2026-11-30T18:47:30Z', mid: 90000 },
      { market: 'ETH', at: '2026-11-30T12:59:00Z', mid: 3100 },
      { market: 'ETH', at: '2026-11-30T18:47:30Z', mid: 3100 },
      { market: 'SOL', at: '2026-11-30T12:59:00Z', mid: 140 },
      { market: 'SOL', at: '2026-11-30T18:47:30Z', mid: 140 },
    ],
    positions: [trade('BTC', 91000, 93000), trade('ETH', 3100, 3300), trade('SOL', 140, 150)],
  }), NOW);
  assert.equal(marked.headline.dot, 'green');
  assert.match(marked.headline.title, /up \$1,000\.00 today on paper/);
  assert.equal(marked.rows.find((row) => row.key === 'pnl')?.dot, 'green');
  assert.match(marked.rows.find((row) => row.key === 'holding')?.body ?? '', /last price/);

  const stopped = checklistView(desk({
    pnl: { ...recorded.pnl, start_usdc: 1000, shadow_equity_usdc: 970, shadow_pnl_usdc: -30, shadow_pnl_pct: -0.03 },
    book_at_midnight_usdc: 1000,
    positions: [],
    health: {
      ...recorded.health,
      open_risk: { positions: 0, gross_leverage: 0, cluster_risk: { crypto: 0 }, total_risk: 0, daily_pnl_pct: -0.03 },
    },
  }), NOW);
  assert.equal(stopped.rows.find((row) => row.key === 'stops')?.dot, 'rose');
  assert.match(stopped.rows.find((row) => row.key === 'stops')?.body ?? '', /2% daily stop/);

  const knownLoss = checklistView(desk({
    pnl: { ...recorded.pnl, start_usdc: 1000, shadow_equity_usdc: 970, shadow_pnl_usdc: -30, shadow_pnl_pct: -0.03 },
    book_at_midnight_usdc: 1000,
    prices: [{ market: 'BTC', at: '2026-11-30T18:40:00Z', mid: 90000 }],
    positions: [trade('BTC', 91000, 93000)],
  }), NOW);
  assert.equal(knownLoss.rows.find((row) => row.key === 'stops')?.dot, 'rose');
});

test('a fresh mark shows since-start equity when today has no midnight price', () => {
  const view = checklistView(desk({
    prices: [
      { market: 'BTC', at: '2026-11-30T18:47:30Z', mid: 90000 },
      { market: 'ETH', at: '2026-11-30T18:47:30Z', mid: 3100 },
      { market: 'SOL', at: '2026-11-30T18:47:30Z', mid: 140 },
    ],
  }), NOW);
  assert.equal(view.board.marked, true);
  assert.equal(view.board.partial, true);
  assert.equal(view.board.equity, 'US$2,000.00');
  assert.equal(view.board.sinceAmount, '+$1,000.00');
  assert.match(view.headline.title, /up \$1,000\.00 since start on paper/);
  assert.match(view.headline.body, /partial/i);
  assert.match(view.rows.find((row) => row.key === 'pnl')?.body ?? '', /partial/i);
  assert.doesNotMatch(view.headline.body, /stale/i);
  assert.doesNotMatch(view.rows.find((row) => row.key === 'pnl')?.body ?? '', /stale/i);
  assert.equal(view.board.points[0].t, Date.parse('2026-11-28T13:00:00Z'));
  assert.equal(view.board.points[0].equity, 1000);
  assert.equal(view.board.points.at(-1)?.equity, 2000);
});

test('a stale mid stays delayed and is not used as the headline mark', () => {
  const view = checklistView(desk({
    prices: [
      { market: 'BTC', at: '2026-11-30T18:40:00Z', mid: 90000 },
      { market: 'ETH', at: '2026-11-30T18:40:00Z', mid: 3100 },
      { market: 'SOL', at: '2026-11-30T18:40:00Z', mid: 140 },
    ],
  }), NOW);
  assert.equal(view.board.marked, false);
  assert.equal(view.board.partial, false);
  assert.equal(view.board.equity, 'US$1,000.00');
  assert.equal(view.board.trades[0].delayed, true);
  assert.equal(view.board.trades[0].pnl, null);
  assert.match(view.rows.find((row) => row.key === 'pnl')?.body ?? '', /stale/i);
  assert.doesNotMatch(view.headline.title, /since start/);
});

test('the equity line uses real tape points and does not invent a longer curve', () => {
  const short = equitySeries({
    start: 1000,
    fills: [{ t: '2026-11-30T12:00:00Z', equity: 1000 }],
    positions: [{ market: 'BTC', side: 'short', entry: 100, size: 1, opened: '2026-11-30T12:00:00Z' }],
    prices: [
      { market: 'BTC', at: '2026-11-30T18:00:00Z', mid: 100 },
      { market: 'BTC', at: '2026-11-30T18:30:00Z', mid: 99 },
    ],
  });
  assert.deepEqual(short.points.map((point) => point.t), [
    Date.parse('2026-11-30T12:00:00Z'),
    Date.parse('2026-11-30T18:00:00Z'),
    Date.parse('2026-11-30T18:30:00Z'),
  ]);
  assert.deepEqual(short.points.map((point) => point.equity), [1000, 1000, 1001]);
  assert.equal(short.historySince, Date.parse('2026-11-30T18:00:00Z'));
  const fillsOnly = equitySeries({
    start: 1000,
    fills: [{ t: '2026-11-28T13:00:00Z', equity: 1000 }, { t: '2026-11-29T13:00:00Z', equity: 1004 }],
    positions: [],
    prices: [],
  });
  assert.deepEqual(fillsOnly.points.map((point) => point.equity), [1000, 1004]);
  assert.equal(fillsOnly.historySince, null);
});

test('equity starting before the first mid stays on the chart', () => {
  const firstEquity = '2026-11-28T10:31:00Z';
  const nextEquity = '2026-11-29T10:31:00Z';
  const firstMid = '2026-11-30T19:59:00Z';
  const laterMid = '2026-12-01T07:59:00Z';
  const view = checklistView(desk({
    started_at: firstEquity,
    equity_curve: [
      { t: firstEquity, equity: 1000 },
      { t: nextEquity, equity: 1000 },
    ],
    prices: [
      { market: 'BTC', at: firstMid, mid: 90000 },
      { market: 'BTC', at: laterMid, mid: 89000 },
    ],
    positions: [trade('BTC', 91000, 93000)],
  }), new Date('2026-12-01T08:00:00Z'));
  assert.equal(view.board.points[0].t, Date.parse(firstEquity));
  assert.equal(view.board.points[0].equity, 1000);
  assert.equal(view.board.points[1].t, Date.parse(nextEquity));
  assert.equal(view.board.points[1].equity, 1000);
  const opened = view.board.points.find((point) => point.t === Date.parse(firstMid));
  assert.ok(opened);
  assert.equal(opened.equity, 2000);
  const later = view.board.points.find((point) => point.t === Date.parse(laterMid));
  assert.ok(later);
  assert.equal(later.equity, 3000);
});

test('plain words replace the engine codes', () => {
  assert.equal(verdictName('verify_more'), 'needs another look');
  assert.equal(verdictName('accept'), 'take it');
  assert.equal(verdictName('reject'), "don't take it");
  assert.equal(strategyName('tsmom_4h'), '4-hour trend rule');
  assert.equal(strategyName('trend_donchian_1h'), 'price-channel break');
  assert.equal(strategyName('utc_range_break'), 'overnight range break');
  assert.equal(skipName('bad_book'), 'prices too far apart or market too thin');
  assert.equal(bookName('shadow'), 'paper book');
  assert.equal(bookName('ungated'), 'comparison trades');
  assert.match(AUTONOMY_L1, /cannot send real trades/);
});
