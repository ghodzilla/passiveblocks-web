/**
 * One pulled print. The engine does not fetch this. The caller supplies it.
 * `fetchedAt` is when this process stored the pull. It is not an ALFRED vintage.
 */
export interface Observation {
  seriesId: string;
  source: string;
  value: number;
  /** Session or release date, YYYY-MM-DD. */
  observationDate: string;
  /** ISO time of the pull that produced this value. */
  fetchedAt: string;
}

export type Comparator = '>=' | '<=' | '>';

export type SignalId = 'liquidity' | 'credit' | 'trend';

export type SignalStatus = 'pass' | 'fail' | 'unknown';

export interface SignalSource {
  seriesId: string;
  observationDate: string;
  fetchedAt: string;
}

export interface SignalResult {
  id: SignalId;
  label: string;
  status: SignalStatus;
  /**
   * Null when `status` is `unknown`. A missing or stale input is never stored as a pass or a fail.
   */
  pass: boolean | null;
  value: number | null;
  threshold: number | null;
  comparator: Comparator;
  unit: string;
  /** Date of the latest observation that entered the value. */
  asOf: string | null;
  /** Earliest observation date that entered the value. */
  oldestObservation: string | null;
  sources: SignalSource[];
  /** 0 when status is unknown. Otherwise the product of freshness, coverage, and margin, in [0, 1]. */
  confidence: number;
  confidenceReasons: string[];
}

export type RegimeStatus = 'green' | 'amber' | 'red' | 'unknown';

export interface RegimeResult {
  id: 'druck-colour';
  /** The decision date the caller asked for. The engine does not read a clock. */
  decisionDate: string;
  status: RegimeStatus;
  /**
   * Oldest observation date that entered any signal.
   * Null when no input date was used.
   */
  asOf: string | null;
  /** Latest observation date among the signals. */
  latestAsOf: string | null;
  confidence: number;
  confidenceReasons: string[];
  signals: SignalResult[];
}
