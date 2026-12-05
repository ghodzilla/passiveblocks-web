import React from 'react';
import { AnimatedDetails } from '@/components/motion/AnimatedDetails';
import { TweenFigure } from '@/components/motion/TweenFigure';
import { DRUCK_CAPS } from '@/lib/regime/druck.config';
import type { RegimeResult, RegimeStatus, SignalId, SignalResult, SignalStatus } from '@/lib/regime/engine/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const CHECK_NAME: Record<SignalId, string> = {
  liquidity: 'Fed liquidity',
  credit: 'Junk-bond spreads',
  trend: 'S&P 500 trend',
};

const RESULT_WORD: Record<SignalStatus, string> = {
  pass: 'Pass',
  fail: 'Fail',
  unknown: 'Waiting for data',
};

const SERIES_NAME: Record<string, string> = {
  WALCL: 'Fed assets',
  WTREGEN: 'Treasury cash',
  RRPONTSYD: 'Overnight reverse repo',
  BAMLH0A0HYM2: 'US junk-bond spread',
  SPY: 'S&P 500 fund',
};

const MOOD_CLASS: Record<RegimeStatus, string> = {
  green: 'text-green-800',
  amber: 'text-amber-800',
  red: 'text-red-800',
  unknown: 'text-neutral-700',
};

const MOOD_HEX: Record<RegimeStatus, string> = {
  green: '#166534',
  amber: '#92400e',
  red: '#991b1b',
  unknown: '#404040',
};

/** The daily refresh is 13:15 UTC, which is 12:15am Australian Eastern Daylight Time. */
export const WAITING_FOR_REFRESH = "Waiting for tonight's data refresh (12:15am AEDT).";

/**
 * Plain words for the engine's 0–1 confidence. This does not change the score.
 * None is 0. Low is under one third, Medium is under two thirds, and High is the rest.
 */
export function confidenceWord(confidence: number): 'High' | 'Medium' | 'Low' | 'None' {
  if (!(confidence > 0)) return 'None';
  if (confidence < 1 / 3) return 'Low';
  if (confidence < 2 / 3) return 'Medium';
  return 'High';
}

/** Whole percent. A score above 0 that rounds to 0% is shown as under 1%, never as six decimals. */
export function confidencePercent(confidence: number): string {
  if (!(confidence > 0)) return '0%';
  const percent = Math.round(Math.min(1, confidence) * 100);
  if (percent === 0) return '<1%';
  return `${percent}%`;
}

function moodWord(status: RegimeStatus): string {
  if (status === 'green') return 'Green';
  if (status === 'amber') return 'Amber';
  if (status === 'red') return 'Red';
  return 'Not decided yet';
}

/**
 * Buying limit from the live book caps in `DRUCK_CAPS` (green 100%, amber 50%, red 25%).
 * Same sentence as the book rules: green may invest up to the cap, amber and red stop there.
 */
export function buyingSentence(status: RegimeStatus): string {
  if (status === 'green') return `This book may invest up to ${DRUCK_CAPS.green * 100}%.`;
  if (status === 'amber') return `This book stops at ${DRUCK_CAPS.amber * 100}% invested.`;
  if (status === 'red') return `This book stops at ${DRUCK_CAPS.red * 100}% invested.`;
  return WAITING_FOR_REFRESH;
}

function spokenDate(iso: string, withYear: boolean): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return iso;
  const day = String(Number(match[3]));
  return withYear ? `${day} ${month} ${match[1]}` : `${day} ${month}`;
}

function dataFrom(asOf: string | null, decisionDate: string): string | null {
  if (!asOf) return null;
  const withYear = asOf.slice(0, 4) !== decisionDate.slice(0, 4);
  return `data from ${spokenDate(asOf, withYear)}`;
}

function plainNumber(value: number, other: number): string {
  const digits = value.toFixed(2) === other.toFixed(2) && value !== other ? 4 : 2;
  return value.toFixed(digits);
}

function versus(signal: SignalResult): string | null {
  if (signal.value == null || signal.threshold == null) return null;
  const value = plainNumber(signal.value, signal.threshold);
  const bar = plainNumber(signal.threshold, signal.value);
  if (signal.id === 'liquidity') {
    if (signal.value > signal.threshold) return `${value} is above the bar of ${bar}`;
    if (signal.value < signal.threshold) return `${value} is below the bar of ${bar}`;
    return `${value} is level with the bar of ${bar}`;
  }
  if (signal.id === 'credit') {
    if (signal.value < signal.threshold) return `${value}% is tighter than ${bar}% three months ago`;
    if (signal.value > signal.threshold) return `${value}% is wider than ${bar}% three months ago`;
    return `${value}% matches ${bar}% three months ago`;
  }
  if (signal.value > signal.threshold) return `${value} is above its 200-day average of ${bar}`;
  if (signal.value < signal.threshold) return `${value} is below its 200-day average of ${bar}`;
  return `${value} is level with its 200-day average of ${bar}`;
}

export function checkLine(signal: SignalResult, decisionDate: string): string {
  const parts = [CHECK_NAME[signal.id], RESULT_WORD[signal.status]];
  const comparison = versus(signal);
  if (comparison) parts.push(comparison);
  const dated = dataFrom(signal.asOf, decisionDate);
  if (dated) parts.push(dated);
  return parts.join(' · ');
}

function seriesLabel(seriesId: string): string {
  const name = SERIES_NAME[seriesId];
  return name ? `${name} (${seriesId})` : seriesId;
}

export function RegimeSignals({
  regime,
  note,
}: {
  regime: RegimeResult;
  note: string | null;
}) {
  const mood = moodWord(regime.status);
  return (
    <main className="min-h-screen bg-white text-neutral-900">
      <div className="mx-auto max-w-5xl px-4 py-6">
        <header className="pb-in pb-d0 mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3">
          <p className="text-sm text-neutral-600">PassiveBlocks</p>
          <form method="POST" action="/api/regime/logout">
            <button type="submit" className="text-sm text-neutral-700 underline">
              Log out
            </button>
          </form>
        </header>

        {note ? <p className="pb-in pb-d1 mb-4 text-base leading-6">{note}</p> : null}

        <h1 className="pb-in pb-d1 text-2xl font-semibold leading-tight">
          Market mood:{' '}
          <span
            className={`${MOOD_CLASS[regime.status]} pb-mood whitespace-nowrap`}
            style={{ '--pb-mood': MOOD_HEX[regime.status] } as React.CSSProperties}
          >
            {mood}
          </span>
        </h1>
        <p className="pb-in pb-d2 mt-2 text-base leading-6">{buyingSentence(regime.status)}</p>
        <p className="pb-in pb-d3 mt-3 text-base leading-6">
          Confidence <span className="font-semibold">{confidenceWord(regime.confidence)}</span>{' '}
          <span className="text-xs text-neutral-500">
            <TweenFigure text={confidencePercent(regime.confidence)} />
          </span>
        </p>

        <ul className="pb-in pb-d4 mt-6 divide-y divide-neutral-200 border-y border-neutral-200">
          {regime.signals.map((signal) => (
            <li key={signal.id} className="pb-check py-3 text-base leading-6 break-words">
              {checkLine(signal, regime.decisionDate)}
            </li>
          ))}
        </ul>

        <AnimatedDetails
          className="pb-in pb-d5 mt-6"
          summaryClassName="cursor-pointer py-2 text-base font-semibold"
          bodyClassName="mt-2 space-y-3 text-sm leading-6 text-neutral-700 break-words"
          summary="Sources"
        >
            <p>
              {regime.decisionDate
                ? `Checked for ${spokenDate(regime.decisionDate, true)}.`
                : 'No check date was saved.'}
              {regime.asOf ? ` Oldest input used: ${spokenDate(regime.asOf, true)}.` : ''}
            </p>
            {regime.signals.map((signal) => (
              <div key={`${signal.id}-sources`}>
                <p className="font-medium text-neutral-900">{CHECK_NAME[signal.id]}</p>
                {signal.sources.length === 0 ? (
                  <p>No saved reading.</p>
                ) : (
                  <ul className="list-disc pl-5">
                    {signal.sources.map((source) => (
                      <li key={`${signal.id}-${source.seriesId}-${source.observationDate}`}>
                        {seriesLabel(source.seriesId)}, {spokenDate(source.observationDate, true)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
        </AnimatedDetails>
      </div>
    </main>
  );
}
