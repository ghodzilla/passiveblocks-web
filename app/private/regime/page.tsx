import { RegimeSignals } from '@/components/regime/RegimeSignals';
import { evaluateRegime } from '@/lib/regime/engine/evaluate';
import { observationsFromRefresh } from '@/lib/regime/engine/fromStore';
import { enforceRegimePage } from '@/lib/regime/guard';
import { readRefresh } from '@/lib/regime/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const STORE_NOTE: Record<string, string> = {
  unconfigured: 'The saved market data is not connected. Nothing on this page was made up.',
  missing_schema: 'The saved market data is not set up yet. Nothing on this page was made up.',
  outage: 'The saved market data could not be read. Nothing on this page was made up.',
};

export default async function RegimePage() {
  await enforceRegimePage();
  const refresh = await readRefresh();
  const stored = refresh.status === 'ok' ? refresh.value : null;
  const observations = observationsFromRefresh(stored);
  const decisionDate = stored?.snapshot?.today ?? '';
  const regime = evaluateRegime(observations, decisionDate);
  const note = refresh.status === 'ok' ? null : STORE_NOTE[refresh.status];
  return <RegimeSignals regime={regime} note={note} />;
}
