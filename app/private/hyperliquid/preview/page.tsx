import { DeskPage } from '@/components/hyperliquid/DeskPage';
import snapshot from '@/lib/hyperliquid/replaySnapshot.json';
import type { DeskSnapshot } from '@/lib/hyperliquid/types';
import { enforceRegimePage } from '@/lib/regime/guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const TRADES = [
  { market: 'BTC', entry: 59319, live: 58140.5, dollars: 2.27, stop: 62000 },
  { market: 'ETH', entry: 1653, live: 1623.65, dollars: 1.69, stop: 1750 },
  { market: 'SOL', entry: 71.01, live: 70.41, dollars: 0.81, stop: 76 },
];

export default async function HyperliquidMapperPreview() {
  await enforceRegimePage('/private/hyperliquid/preview');
  const recorded = snapshot as DeskSnapshot;
  const now = new Date();
  const heartbeat = new Date(now.getTime() - 90 * 1000).toISOString();
  const fresh = new Date(now.getTime() - 30 * 1000).toISOString();
  const sample: DeskSnapshot = {
    ...recorded,
    feed: 'live',
    headline: 'SIMULATION · NOT VALIDATED · paper book',
    source: 'Layout sample of the paper desk. Not a live book.',
    as_of: heartbeat,
    started_at: '2026-11-28T13:00:00Z',
    prices: seedTape(fresh),
    book_at_midnight_usdc: 1000,
    equity_curve: [{ t: '2026-11-27T13:00:00Z', equity: 1000 }],
    pnl: {
      ...recorded.pnl,
      start_usdc: 1000,
      shadow_equity_usdc: 1000,
      shadow_pnl_usdc: 0,
      shadow_pnl_pct: 0,
      note: 'Stored paper book. Open trades are marked when a fresh price is on the tape.',
    },
    status: {
      ...recorded.status,
      heartbeat_at: heartbeat,
      fresh: true,
      halt: false,
      drain: false,
      pause_new_entries: false,
    },
    health: {
      ...recorded.health,
      stale_blocks: 40,
      drawdown: 0,
      equity_usdc: 1000,
      open_risk: {
        positions: 3,
        gross_leverage: 0.31,
        cluster_risk: { crypto: 0.015, us_equity: 0, metals: 0, energy: 0 },
        total_risk: 0.015,
        daily_pnl_pct: 0,
      },
    },
    positions: TRADES.map((row) => sampleTrade(row.market, row.entry, row.stop, row.dollars / (row.entry - row.live))),
  };
  return <DeskPage desk={sample} />;
}

function seedTape(freshAt: string): DeskSnapshot['prices'] {
  const start = Date.parse('2026-11-28T02:00:00Z');
  const end = Date.parse(freshAt);
  const step = 3 * 60 * 60 * 1000;
  const rows: { market: string; at: string; mid: number }[] = [];
  for (let at = start; at < end; at += step) {
    const p = (at - start) / (end - start);
    for (const trade of TRADES) {
      const drift = trade.live - trade.entry;
      rows.push({
        market: trade.market,
        at: new Date(at).toISOString(),
        mid: trade.entry + drift * shape(p),
      });
    }
  }
  for (const trade of TRADES) {
    rows.push({ market: trade.market, at: freshAt, mid: trade.live });
  }
  return rows;
}

function shape(p: number): number {
  const base = p * 0.62 + p * p * 0.38;
  const wave = Math.sin(p * Math.PI * 2) * 0.035;
  return Math.min(1, Math.max(0, base + wave));
}

function sampleTrade(market: string, entry: number, stop: number, size: number): DeskSnapshot['positions'][number] {
  return {
    strategy: 'tsmom_4h',
    market,
    side: 'short',
    book: 'gated',
    entry,
    stop,
    target: entry * 0.9,
    notional_usdc: entry * size,
    size,
    opened: '2026-11-28T02:00:00Z',
    funding_usdc: 0,
    counts_toward_limits: true,
    stop_in_plan: true,
    stop_note: 'The stop is in the plan. It is not an order on an exchange.',
  };
}
