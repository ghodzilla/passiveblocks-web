'use client';

import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import type { Idea, Verdict } from '@/lib/ideas/types';
import { ACTIONS } from '@/lib/ideas/types';
import {
  EM,
  divergenceFlagged,
  gapPct,
  moneyText,
  pctText,
  rangeText,
  signedPct,
} from '@/lib/ideas/format';
import {
  NUMERIC_SORT,
  filterRows,
  ideaRows,
  marketOptions,
  rowDelay,
  sortRows,
  themeOptions,
  verdictOptions,
  type IdeaFilters,
  type SortDir,
  type SortKey,
} from '@/lib/ideas/view';
import { Sparkline } from './charts';
import { DetailPanel } from './DetailPanel';
import { Unfold } from './motion';
import styles from './ideas.module.css';

const COLUMNS: { key: SortKey; label: string; align: 'left' | 'right' }[] = [
  { key: 'ticker', label: 'Ticker', align: 'left' },
  { key: 'name', label: 'Name', align: 'left' },
  { key: 'market', label: 'Mkt', align: 'left' },
  { key: 'theme', label: 'Theme', align: 'left' },
  { key: 'action', label: 'Action', align: 'left' },
  { key: 'weight', label: 'Weight', align: 'right' },
  { key: 'price', label: 'Price', align: 'right' },
  { key: 'spark', label: '1y', align: 'left' },
  { key: 'intrinsic', label: 'Intrinsic', align: 'right' },
  { key: 'gap', label: 'Gap', align: 'right' },
  { key: 'verdict', label: 'Verdict', align: 'left' },
  { key: 'range', label: 'Range', align: 'right' },
  { key: 'model', label: 'Model', align: 'left' },
  { key: 'divergence', label: 'Div.', align: 'right' },
  { key: 'conviction', label: 'Conv.', align: 'right' },
  { key: 'macro', label: 'Macro fit', align: 'left' },
];

function modelClass(value: string): string {
  const key = value.toLowerCase();
  if (key === 'high') return 'border-[#7dcea0]/30 bg-[#7dcea0]/10 text-[#8fd4a8]';
  if (key === 'medium') return 'border-[#e4c27a]/30 bg-[#e4c27a]/10 text-[#e4c27a]';
  if (key === 'low') return 'border-[#f0a3a8]/30 bg-[#f0a3a8]/10 text-[#f0a3a8]';
  return 'border-white/10 bg-white/[0.04] text-[#b7c0ce]';
}

const VERDICT_CLASS: Record<Verdict, string> = {
  Under: 'border-[#7dcea0]/30 bg-[#7dcea0]/10 text-[#8fd4a8]',
  Fair: 'border-white/15 bg-white/5 text-[#c5cdd8]',
  Over: 'border-[#f0a3a8]/30 bg-[#f0a3a8]/10 text-[#f0a3a8]',
  Mixed: 'border-[#e4c27a]/30 bg-[#e4c27a]/10 text-[#e4c27a]',
  'Not enough data': 'border-white/10 bg-white/[0.04] text-[#b7c0ce]',
};

const ACTION_CLASS: Record<string, string> = {
  'Buy now': 'text-[#8fd4a8]',
  'Buy on dip': 'text-[#e4c27a]',
  Watch: 'text-[#c5cdd8]',
};

function cell(idea: Idea, key: SortKey) {
  const market = idea.market;
  switch (key) {
    case 'ticker':
      return <span className="font-semibold text-[#f4f6fb]">{idea.ticker ?? EM}</span>;
    case 'name':
      return (
        <span>
          {idea.name ?? EM}
          {idea.self_promotion ? <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#e4c27a]">Self</span> : null}
        </span>
      );
    case 'market':
      return idea.market ?? EM;
    case 'theme':
      return idea.theme ?? EM;
    case 'action':
      return idea.action
        ? <span className={ACTION_CLASS[idea.action]}>{idea.action}</span>
        : EM;
    case 'weight':
      return pctText(idea.weight, idea.weight != null && idea.weight < 2 ? 1 : 0);
    case 'price':
      return moneyText(idea.price, market, idea.price_currency);
    case 'spark':
      return <Sparkline points={idea.sparkline} />;
    case 'intrinsic':
      return moneyText(idea.valuation?.intrinsic_value, market, idea.price_currency);
    case 'gap': {
      const gap = gapPct(idea.price, idea.valuation?.intrinsic_value);
      const tone = gap == null || gap === 0 ? 'text-[#c5cdd8]' : gap > 0 ? 'text-[#8fd4a8]' : 'text-[#f0a3a8]';
      return <span className={tone}>{signedPct(gap)}</span>;
    }
    case 'verdict': {
      const verdict = idea.valuation?.verdict;
      if (!verdict) return EM;
      return (
        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${VERDICT_CLASS[verdict]}`}>
          {verdict}
        </span>
      );
    }
    case 'range':
      return rangeText(idea.validation?.range_min, idea.validation?.range_max, market, idea.price_currency);
    case 'model': {
      const confidence = idea.valuation?.model_confidence;
      if (!confidence) return EM;
      return (
        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${modelClass(confidence)}`}>
          {confidence}
        </span>
      );
    }
    case 'divergence': {
      const gap = idea.validation?.divergence_pct ?? null;
      if (gap == null) return EM;
      const flagged = divergenceFlagged(gap);
      return (
        <span className={flagged ? 'text-[#f0a3a8]' : 'text-[#c5cdd8]'} title={flagged ? 'Absolute gap is above 20%' : undefined}>
          {signedPct(gap)}
        </span>
      );
    }
    case 'conviction':
      return idea.conviction == null ? EM : String(Math.round(idea.conviction));
    case 'macro':
      return idea.macro_fit ?? EM;
    default:
      return EM;
  }
}

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-[12px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8b7cf6] ${
        pressed
          ? 'border-[#8b7cf6] text-[#f4f6fb]'
          : 'border-white/10 text-[#b7c0ce] hover:border-white/20 hover:text-[#f4f6fb]'
      }`}
    >
      {children}
    </button>
  );
}

export function IdeasTable({ ideas, intro }: { ideas: Idea[] | null; intro: boolean }) {
  const rows = ideaRows(ideas);
  const [filters, setFilters] = useState<IdeaFilters>({
    action: 'All',
    market: 'All',
    theme: 'All',
    verdict: 'All',
  });
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'weight', dir: 'desc' });
  const [panel, setPanel] = useState<{ key: string; open: boolean } | null>(null);

  const base = filterRows(rows, { ...filters, action: 'All' });
  const counts: Record<(typeof ACTIONS)[number] | 'All', number> = {
    All: base.length,
    'Buy now': base.filter((row) => row.idea.action === 'Buy now').length,
    'Buy on dip': base.filter((row) => row.idea.action === 'Buy on dip').length,
    Watch: base.filter((row) => row.idea.action === 'Watch').length,
  };
  const shown = sortRows(
    base.filter((row) => filters.action === 'All' || row.idea.action === filters.action),
    sort.key,
    sort.dir,
  );

  const close = useCallback(() => {
    setPanel((current) => (current ? { ...current, open: false } : current));
  }, []);
  const exited = useCallback(() => {
    setPanel((current) => (current && !current.open ? null : current));
  }, []);

  function toggle(key: string) {
    setPanel((current) => (current?.key === key && current.open ? { key, open: false } : { key, open: true }));
  }

  function onSort(key: SortKey) {
    setSort((current) => {
      if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
      return { key, dir: NUMERIC_SORT.has(key) ? 'desc' : 'asc' };
    });
  }

  const themes = themeOptions(rows.map((row) => row.idea));
  const markets = marketOptions(rows.map((row) => row.idea));
  const verdicts = verdictOptions(rows.map((row) => row.idea));

  return (
    <section aria-label="Ideas" className="mt-6" id="ideas">
      <h2 className="sr-only">Ideas</h2>
      <div role="tablist" aria-label="Action" className="flex gap-1 overflow-x-auto border-b border-white/10">
        {(['All', ...ACTIONS] as const).map((action) => {
          const selected = filters.action === action;
          return (
            <button
              key={action}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setFilters((current) => ({ ...current, action }))}
              className={`shrink-0 border-b-2 px-3 py-2 text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8b7cf6] ${
                selected ? 'border-[#8b7cf6] text-[#f4f6fb]' : 'border-transparent text-[#b7c0ce] hover:text-[#f4f6fb]'
              }`}
            >
              {action} <span className="tabular-nums">{counts[action]}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Chip pressed={filters.market === 'All'} onClick={() => setFilters((current) => ({ ...current, market: 'All' }))}>All markets</Chip>
        {markets.map((market) => (
          <Chip
            key={market}
            pressed={filters.market === market}
            onClick={() => setFilters((current) => ({ ...current, market: current.market === market ? 'All' : market }))}
          >
            {market}
          </Chip>
        ))}
        <Chip pressed={filters.theme === 'All'} onClick={() => setFilters((current) => ({ ...current, theme: 'All' }))}>All themes</Chip>
        {themes.map((theme) => (
          <Chip
            key={theme}
            pressed={filters.theme === theme}
            onClick={() => setFilters((current) => ({ ...current, theme: current.theme === theme ? 'All' : theme }))}
          >
            {theme}
          </Chip>
        ))}
        <Chip pressed={filters.verdict === 'All'} onClick={() => setFilters((current) => ({ ...current, verdict: 'All' }))}>All verdicts</Chip>
        {verdicts.map((verdict) => (
          <Chip
            key={verdict}
            pressed={filters.verdict === verdict}
            onClick={() => setFilters((current) => ({ ...current, verdict: current.verdict === verdict ? 'All' : verdict }))}
          >
            {verdict}
          </Chip>
        ))}
      </div>

      <div className={`mt-3 rounded-xl border border-white/[0.08] ${styles.scroller}`}>
        <div className={styles.table} aria-label="Investment ideas">
          <div className={`${styles.cols} ${styles.head} text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9aa3b5]`}>
            {COLUMNS.map((column) => {
              const active = sort.key === column.key;
              return (
                <div
                  key={column.key}
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className={`${column.align === 'right' ? 'text-right' : 'text-left'} ${column.key === 'ticker' ? styles.headSticky : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => onSort(column.key)}
                    className={`inline-flex items-center gap-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8b7cf6] ${column.align === 'right' ? 'justify-end' : ''}`}
                  >
                    {column.label}
                    <span aria-hidden className="inline-block w-3 text-[10px]">{active ? (sort.dir === 'asc' ? '↑' : '↓') : ''}</span>
                  </button>
                </div>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <p className="px-3 py-6 text-sm text-[#c5cdd8]">No ideas match these filters.</p>
          ) : shown.map((row, index) => {
            const open = panel?.key === row.key && panel.open;
            return (
              <div key={row.key}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`detail-${row.key}`}
                  onClick={() => toggle(row.key)}
                  className={`${styles.rowButton} ${open ? styles.rowOpen : ''} ${intro ? styles.rowIntro : ''}`}
                  style={intro ? { animationDelay: `${rowDelay(index, shown.length)}ms` } : undefined}
                >
                  <span className={`${styles.cols} text-left text-[13px] leading-5 text-[#c5cdd8]`}>
                    {COLUMNS.map((column) => (
                      <span
                        key={column.key}
                        className={`${column.align === 'right' ? 'text-right tabular-nums' : 'text-left'} ${column.key === 'ticker' ? styles.sticky : ''} ${column.key === 'name' ? 'min-w-0 whitespace-normal break-words' : ''} ${column.key === 'macro' ? 'line-clamp-2 min-w-0 whitespace-normal' : ''} ${column.key === 'name' || column.key === 'macro' || column.key === 'theme' ? '' : 'whitespace-nowrap'}`}
                        title={column.key === 'macro' && row.idea.macro_fit ? row.idea.macro_fit : undefined}
                      >
                        {cell(row.idea, column.key)}
                      </span>
                    ))}
                  </span>
                </button>
                {panel?.key === row.key ? (
                  <div id={`detail-${row.key}`}>
                    <Unfold open={panel.open} onExited={exited}>
                      <div className={styles.detailPane}>
                        <DetailPanel idea={row.idea} onClose={close} />
                      </div>
                    </Unfold>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-2 text-[12px] leading-5 text-[#b7c0ce]">
        Gap is the estimate minus the price, divided by the price. A positive gap means the price is below the estimate. Div. is the published-value gap. An absolute gap above 20% is marked. Weights under 2% share one Other tile.
      </p>
    </section>
  );
}
