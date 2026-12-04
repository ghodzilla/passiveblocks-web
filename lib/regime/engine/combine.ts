import type { RegimeResult, RegimeStatus, SignalResult } from './types';

/**
 * Live book colour, from `classifyRead`.
 * Zero failing checks is green, one is amber, two or more is red.
 * Any unknown signal makes the regime unknown. Unknown is not counted as a fail.
 */
export function combine(signals: readonly SignalResult[], decisionDate: string): RegimeResult {
  const dates = signals
    .flatMap((signal) => [signal.oldestObservation, signal.asOf])
    .filter((date): date is string => Boolean(date))
    .sort();
  const asOf = dates[0] ?? null;
  const latestAsOf = dates.length ? dates[dates.length - 1] : null;
  const unknownSignals = signals.filter((signal) => signal.status === 'unknown');
  if (unknownSignals.length > 0) {
    return {
      id: 'druck-colour',
      decisionDate,
      status: 'unknown',
      asOf,
      latestAsOf,
      confidence: 0,
      confidenceReasons: unknownSignals.map((signal) => `${signal.label}: ${signal.confidenceReasons[0] ?? 'unknown'}`),
      signals: [...signals],
    };
  }
  const fails = signals.filter((signal) => signal.pass === false).length;
  const status: RegimeStatus = fails === 0 ? 'green' : fails >= 2 ? 'red' : 'amber';
  let weakest = signals[0];
  for (const signal of signals) {
    if (signal.confidence < weakest.confidence) weakest = signal;
  }
  const word = fails === 0 ? 'none fail' : fails === 1 ? 'one fails' : `${fails} fail`;
  return {
    id: 'druck-colour',
    decisionDate,
    status,
    asOf,
    latestAsOf,
    confidence: weakest?.confidence ?? 0,
    confidenceReasons: [
      `${word}, so the regime is ${status}. Green is zero fails, amber is one, red is two or more.`,
      `Regime confidence ${weakest?.confidence ?? 0} is the lowest signal confidence (${weakest?.label ?? 'none'}).`,
    ],
    signals: [...signals],
  };
}
