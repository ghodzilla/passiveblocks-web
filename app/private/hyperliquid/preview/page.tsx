import { DeskPage } from '@/components/hyperliquid/DeskPage';
import { sydneyDayCount, sydneyMidnight } from '@/lib/hyperliquid/marks';
import snapshot from '@/lib/hyperliquid/replaySnapshot.json';
import type { DeskSnapshot } from '@/lib/hyperliquid/types';
import { enforceRegimePage } from '@/lib/regime/guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function HyperliquidMapperPreview() {
  await enforceRegimePage('/private/hyperliquid/preview');
  const recorded = snapshot as DeskSnapshot;
  const now = new Date();
  const started = new Date(sydneyMidnight(now).getTime() - 2 * 86_400_000);
  const heartbeat = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
  const sample: DeskSnapshot = {
    ...recorded,
    feed: 'live',
    headline: 'SIMULATION · NOT VALIDATED · paper book',
    source: 'Layout sample of the paper desk. Not a live book.',
    as_of: heartbeat,
    started_at: started.toISOString(),
    prices: [],
    equity_curve: [
      { t: started.toISOString(), equity: 1000 },
      { t: heartbeat, equity: 1000 },
    ],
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
      window_day: sydneyDayCount(started, now),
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
    positions: [
      sampleTrade('BTC', 91000, 93000),
      sampleTrade('ETH', 3100, 3300),
      sampleTrade('SOL', 140, 150),
    ],
  };
  return <DeskPage desk={sample} />;
}

function sampleTrade(market: string, entry: number, stop: number): DeskSnapshot['positions'][number] {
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
    stop_note: 'The stop is in the plan. It is not an order on an exchange.',
  };
}
