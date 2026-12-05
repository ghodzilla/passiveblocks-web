import React from 'react';
import type { RegimeResult, SignalResult } from '@/lib/regime/engine/types';

function formatValue(signal: SignalResult): string {
  if (signal.value == null) return '—';
  if (signal.unit === 'percent') return signal.value.toFixed(2);
  if (signal.unit === 'z-score') return signal.value.toFixed(4);
  return signal.value.toFixed(2);
}

function formatThreshold(signal: SignalResult): string {
  if (signal.threshold == null) return '—';
  if (signal.unit === 'percent') return signal.threshold.toFixed(2);
  if (signal.unit === 'z-score') return signal.threshold.toFixed(2);
  return signal.threshold.toFixed(2);
}

function rule(signal: SignalResult): string {
  if (signal.threshold == null) return signal.comparator;
  return `${signal.comparator} ${formatThreshold(signal)}`;
}

function sourceLine(signal: SignalResult): string {
  if (signal.sources.length === 0) return 'No stored print.';
  return signal.sources
    .map((source) => `${source.seriesId} ${source.observationDate}`)
    .join(', ');
}

export function RegimeSignals({
  regime,
  note,
}: {
  regime: RegimeResult;
  note: string | null;
}) {
  return (
    <main className="min-h-screen bg-white text-neutral-900">
      <div className="mx-auto max-w-5xl px-4 py-6">
      <header className="mb-6 flex items-baseline justify-between gap-4 border-b border-neutral-300 pb-3">
        <div>
          <p className="text-sm text-neutral-600">PassiveBlocks</p>
          <h1 className="text-xl font-semibold">Regime signals</h1>
        </div>
        <form method="POST" action="/api/regime/logout">
          <button type="submit" className="text-sm text-neutral-700 underline">
            Log out
          </button>
        </form>
      </header>

      {note ? <p className="mb-4 text-sm">{note}</p> : null}

      <p className="mb-4 text-sm">
        Regime <strong>{regime.status}</strong>
        {' · '}
        confidence {regime.confidence.toFixed(6)}
        {' · '}
        oldest input {regime.asOf ?? 'none'}
        {' · '}
        decision {regime.decisionDate || 'none'}
      </p>
      <ul className="mb-4 list-disc pl-5 text-sm">
        {regime.confidenceReasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>

      <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-neutral-400">
            <th className="py-2 pr-3 font-semibold">Signal</th>
            <th className="py-2 pr-3 font-semibold">Value</th>
            <th className="py-2 pr-3 font-semibold">Threshold</th>
            <th className="py-2 pr-3 font-semibold">Rule</th>
            <th className="py-2 pr-3 font-semibold">Result</th>
            <th className="py-2 pr-3 font-semibold">Confidence</th>
            <th className="py-2 pr-3 font-semibold">Source</th>
            <th className="py-2 font-semibold">As of</th>
          </tr>
        </thead>
        <tbody>
          {regime.signals.map((signal) => (
            <tr key={signal.id} className="border-b border-neutral-200 align-top">
              <td className="py-2 pr-3">{signal.label}</td>
              <td className="py-2 pr-3">{formatValue(signal)}</td>
              <td className="py-2 pr-3">{formatThreshold(signal)}</td>
              <td className="py-2 pr-3">{rule(signal)}</td>
              <td className="py-2 pr-3">{signal.status}</td>
              <td className="py-2 pr-3">{signal.confidence.toFixed(6)}</td>
              <td className="py-2 pr-3">{sourceLine(signal)}</td>
              <td className="py-2">{signal.asOf ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <ul className="mt-4 space-y-2 text-xs text-neutral-700">
        {regime.signals.map((signal) => (
          <li key={`${signal.id}-why`}>
            <span className="font-semibold">{signal.label}. </span>
            {signal.confidenceReasons.join(' ')}
          </li>
        ))}
      </ul>
      </div>
    </main>
  );
}
