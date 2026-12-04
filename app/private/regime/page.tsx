import { RegimeSignals } from '@/components/regime/RegimeSignals';
import { evaluateRegime } from '@/lib/regime/engine/evaluate';
import { observationsFromRefresh } from '@/lib/regime/engine/fromStore';
import { enforceRegimePage } from '@/lib/regime/guard';
import { readRefresh } from '@/lib/regime/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const STORE_NOTE: Record<string, string> = {
  unconfigured: 'REGIME_DATABASE_URL is not set. No series were read, and no signal was invented.',
  missing_schema: 'The regime tables are not in Neon yet. No series were read, and no signal was invented.',
  outage: 'Neon could not be read. No series were read, and no signal was invented.',
};

export default async function RegimePage() {
  await enforceRegimePage();
  const refresh = await readRefresh();
  const stored = refresh.status === 'ok' ? refresh.value : null;
  const observations = observationsFromRefresh(stored);
  const decisionDate = stored?.snapshot?.today ?? '';
  const regime = evaluateRegime(observations, decisionDate);
  const storedSeries = Array.isArray(stored?.observations);
  let note = refresh.status === 'ok' ? null : STORE_NOTE[refresh.status];
  if (refresh.status === 'ok' && !storedSeries) {
    note = 'This stored refresh has no raw series yet. Liquidity and credit stay unknown until the next refresh writes the prints it already fetches. A price-book SPY history is used only when that older row has no observations field.';
  }
  return <RegimeSignals regime={regime} note={note} />;
}
