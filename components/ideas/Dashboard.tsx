'use client';

import type { ReactNode } from 'react';
import type { IdeasPayload, Mood } from '@/lib/ideas/types';
import { checkReading, countText, finite, pctText, readingText } from '@/lib/ideas/format';
import { summarize } from '@/lib/ideas/summary';
import { Dial, ThemeBars, WeightTreemap } from './charts';
import styles from './ideas.module.css';

const MOOD_COLOR: Record<Mood, string> = {
  Green: '#7dcea0',
  Amber: '#e4c27a',
  Red: '#f0a3a8',
};

const ACTION_COLOR = {
  'Buy now': '#7dcea0',
  'Buy on dip': '#e4c27a',
  Watch: '#8b93a7',
} as const;

function Card({
  label,
  delay,
  intro,
  children,
}: {
  label: string;
  delay: number;
  intro: boolean;
  children: ReactNode;
}) {
  return (
    <article
      className={`rounded-xl border border-white/[0.08] bg-[#101118] px-3 py-3 hover:bg-[#171821] ${intro ? styles.card : ''}`}
      style={intro ? { animationDelay: `${delay}ms` } : undefined}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9aa3b5]">{label}</p>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-[#f4f6fb]">{children}</div>
    </article>
  );
}

export function Dashboard({ payload, intro }: { payload: IdeasPayload; intro: boolean }) {
  const summary = summarize(payload);
  const mood = payload.meta?.mood ?? null;
  const checks = payload.meta?.checks ?? [];
  const dials = checks.length > 0
    ? checks
    : [
        { name: 'Check 1', score: null, note: null },
        { name: 'Check 2', score: null, note: null },
        { name: 'Check 3', score: null, note: null },
      ];
  const split = (['Buy now', 'Buy on dip', 'Watch'] as const).map((action) => ({
    action,
    value: summary.actionPct[action],
  }));
  const splitTotal = split.reduce((sum, item) => sum + (item.value != null && item.value > 0 ? item.value : 0), 0);

  return (
    <section aria-label="Summary" className="mt-5">
      <h2 className="sr-only">Summary</h2>
      {payload.meta?.weekly_reading ? (
        <p className="mb-4 max-w-3xl text-sm leading-6 text-[#c5cdd8]">{payload.meta.weekly_reading}</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-7">
        <Card label="Ideas" delay={0} intro={intro}>
          <span className="tabular-nums">{countText(summary.count)}</span>
        </Card>
        {split.map((item, index) => (
          <Card key={item.action} label={item.action} delay={(index + 1) * 40} intro={intro}>
            <span className="tabular-nums">{pctText(item.value, 0)}</span>
          </Card>
        ))}
        <Card label="US / ASX" delay={160} intro={intro}>
          <span className="text-xl tabular-nums">
            {countText(summary.us)}
            <span className="ml-1 text-sm font-medium text-[#b7c0ce]">US</span>
            <span className="mx-1.5 text-sm font-medium text-[#9aa3b5]">/</span>
            {countText(summary.asx)}
            <span className="ml-1 text-sm font-medium text-[#b7c0ce]">ASX</span>
          </span>
        </Card>
        <Card label="Under / over" delay={200} intro={intro}>
          <span className="text-xl tabular-nums">
            {countText(summary.under)}
            <span className="ml-1 text-sm font-medium text-[#7dcea0]">under</span>
            <span className="mx-1.5 text-[#9aa3b5]">·</span>
            {countText(summary.over)}
            <span className="ml-1 text-sm font-medium text-[#f0a3a8]">over</span>
          </span>
        </Card>
        <Card label="Divergence" delay={240} intro={intro}>
          <span className="tabular-nums">{countText(summary.divergence)}</span>
        </Card>
      </div>

      {splitTotal > 0 ? (
        <div className={`mt-3 rounded-xl border border-white/[0.08] bg-[#101118] px-3 py-3 ${intro ? styles.card : ''}`} style={intro ? { animationDelay: '280ms' } : undefined}>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9aa3b5]">Book split</p>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-white/10" role="img" aria-label={split.map((item) => `${item.action} ${item.value == null ? 'missing' : `${Math.round(item.value)} percent`}`).join(', ')}>
            {split.map((item) => (
              item.value != null && item.value > 0 ? (
                <div key={item.action} style={{ width: `${(item.value / splitTotal) * 100}%`, background: ACTION_COLOR[item.action] }} />
              ) : null
            ))}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#c5cdd8]">
            {split.map((item) => (
              <li key={item.action} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: ACTION_COLOR[item.action] }} />
                {item.action}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className={styles.board}>
        <div className={`${styles.moodArea} rounded-xl border border-white/[0.08] bg-[#101118] px-3 py-4 hover:bg-[#171821] ${intro ? styles.card : ''}`} style={intro ? { animationDelay: '80ms' } : undefined}>
          <h3 className="mb-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9aa3b5]">Mood and checks</h3>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Dial
              label="Confidence"
              value={payload.meta?.confidence ?? null}
              note={mood ? `${mood} mood` : null}
              color={mood ? MOOD_COLOR[mood] : '#8b7cf6'}
              delay={80}
            />
            {dials.map((check, index) => {
              const reading = finite(check.score) ? null : checkReading(check.note);
              return (
                <Dial
                  key={`${check.name ?? 'check'}-${index}`}
                  label={check.name ?? 'Check'}
                  value={check.score}
                  note={readingText(check.note, reading)}
                  reading={reading}
                  color="#8b7cf6"
                  delay={120 + index * 40}
                />
              );
            })}
          </div>
        </div>
        <div className={`${styles.themeArea} rounded-xl border border-white/[0.08] bg-[#101118] px-3 py-4 hover:bg-[#171821] ${intro ? styles.card : ''}`} style={intro ? { animationDelay: '140ms' } : undefined}>
          <h3 className="mb-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9aa3b5]">Theme exposure</h3>
          <ThemeBars themes={summary.themes} />
        </div>
        <div className={`${styles.weightArea} rounded-xl border border-white/[0.08] bg-[#101118] px-3 py-4 hover:bg-[#171821] ${intro ? styles.card : ''}`} style={intro ? { animationDelay: '180ms' } : undefined}>
          <h3 className="mb-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9aa3b5]">Weight</h3>
          <WeightTreemap ideas={payload.ideas ?? []} />
        </div>
      </div>
    </section>
  );
}
