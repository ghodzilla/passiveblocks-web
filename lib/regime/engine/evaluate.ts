import { combine } from './combine';
import { creditSignal, liquiditySignal, trendSignal } from './signals';
import type { Observation, RegimeResult } from './types';

/**
 * Pure regime pipeline. No clock, no environment, no network.
 * `decisionDate` is the date the caller wants judged, YYYY-MM-DD.
 */
export function evaluateRegime(observations: readonly Observation[], decisionDate: string): RegimeResult {
  return combine([
    liquiditySignal(observations, decisionDate),
    creditSignal(observations, decisionDate),
    trendSignal(observations, decisionDate),
  ], decisionDate);
}
