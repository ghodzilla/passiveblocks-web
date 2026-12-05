'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { IdeasPayload } from '@/lib/ideas/types';
import { EM, shortDate } from '@/lib/ideas/format';
import { showsExampleBanner } from '@/lib/ideas/parse';
import { Dashboard } from './Dashboard';
import { IdeasTable } from './IdeasTable';
import { SourcesList } from './SourcesList';
import styles from './ideas.module.css';

type View = 'ideas' | 'sources';

const MOOD_CLASS = {
  Green: 'border-[#7dcea0]/30 bg-[#7dcea0]/10 text-[#8fd4a8]',
  Amber: 'border-[#e4c27a]/30 bg-[#e4c27a]/10 text-[#e4c27a]',
  Red: 'border-[#f0a3a8]/30 bg-[#f0a3a8]/10 text-[#f0a3a8]',
} as const;

function Logout() {
  return (
    <form method="POST" action="/api/regime/logout">
      <button type="submit" className="text-xs text-[#b7c0ce] hover:text-white">
        Log out
      </button>
    </form>
  );
}

export function IdeasApp({
  payload,
  source,
  storedAsOf,
  notice,
}: {
  payload: IdeasPayload;
  source: 'database' | 'example' | 'none';
  storedAsOf: string | null;
  notice: { title: string; body: string } | null;
}) {
  const [view, setView] = useState<View>('ideas');
  const [intro, setIntro] = useState(true);
  const asOf = payload.meta?.as_of ?? storedAsOf;
  const mood = payload.meta?.mood ?? null;

  useEffect(() => {
    if (window.location.hash === '#sources') setView('sources');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setIntro(false);
      return;
    }
    const timer = window.setTimeout(() => setIntro(false), 700);
    return () => window.clearTimeout(timer);
  }, []);

  function select(next: View) {
    setView(next);
    const hash = next === 'sources' ? '#sources' : '#ideas';
    window.history.replaceState(null, '', hash);
  }

  const nav = [
    { id: 'mood' as const, label: 'Market mood' },
    { id: 'ideas' as const, label: 'Ideas' },
    { id: 'sources' as const, label: 'Sources' },
  ];

  return (
    <div className={`${styles.page} min-h-screen lg:grid lg:grid-cols-[220px_minmax(0,1fr)]`} data-source={source}>
        <aside className="border-b border-white/[0.08] bg-[#0c0d12] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#5b4ee0] text-lg font-semibold text-white" aria-hidden>
                P
              </div>
              <div>
                <p className="text-sm font-semibold leading-tight text-[#f4f6fb]">Ideas</p>
                <p className="text-[11px] text-[#b7c0ce]">Private book</p>
              </div>
            </div>
            <div className="lg:hidden"><Logout /></div>
          </div>
          <nav aria-label="Sections" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:px-2">
            {nav.map((item) => {
              const active = item.id === 'ideas' ? view === 'ideas' : item.id === 'sources' ? view === 'sources' : false;
              const className = `shrink-0 rounded-md border-l-2 px-3 py-2 text-left text-sm lg:w-full ${
                active
                  ? 'border-[#8b7cf6] bg-white/[0.04] text-white'
                  : 'border-transparent text-[#b7c0ce] hover:bg-white/[0.03] hover:text-white'
              }`;
              if (item.id === 'mood') {
                return (
                  <Link key={item.id} href="/private/regime" className={className}>
                    {item.label}
                  </Link>
                );
              }
              return (
                <button key={item.id} type="button" onClick={() => select(item.id)} className={className} aria-current={active ? 'page' : undefined}>
                  {item.label}
                </button>
              );
            })}
          </nav>
          <div className="mt-auto hidden px-5 py-4 lg:block"><Logout /></div>
        </aside>

        <main className="min-w-0 px-4 py-5 lg:px-6 lg:py-6">
          <header>
            {showsExampleBanner(source) ? (
              <p className="mb-4 rounded-lg border border-[#e4c27a]/30 bg-[#e4c27a]/10 px-3 py-2 text-sm leading-6 text-[#e4c27a]">
                Example data for layout review. Tickers such as DEMO1 are made up. This is not the live book.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-[#f4f6fb]">Ideas</h1>
              {mood ? (
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${MOOD_CLASS[mood]}`}>{mood}</span>
              ) : null}
            </div>
            <p className="mt-1 text-sm tabular-nums text-[#b7c0ce]">As of {shortDate(asOf) === EM && !asOf ? EM : shortDate(asOf)}</p>
          </header>

          {notice ? (
            <div className="mt-6 max-w-xl">
              <h2 className="text-lg font-semibold text-[#f4f6fb]">{notice.title}</h2>
              <p className="mt-2 text-sm leading-6 text-[#c5cdd8]">{notice.body}</p>
            </div>
          ) : (
            <>
              <div hidden={view !== 'ideas'}>
                <Dashboard payload={payload} intro={intro} />
                <IdeasTable ideas={payload.ideas} intro={intro} />
              </div>
              <div hidden={view !== 'sources'}>
                <SourcesList ideas={payload.ideas} />
              </div>
            </>
          )}
        </main>
      </div>
  );
}
