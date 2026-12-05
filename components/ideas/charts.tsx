'use client';

import type { IdeasFinancials, Market } from '@/lib/ideas/types';
import { EM, PCT_CAP, displayPct, finite, millionsText, pctText, type CheckReading } from '@/lib/ideas/format';
import type { ThemeWeight } from '@/lib/ideas/summary';
import { treemap } from '@/lib/ideas/treemap';
import { weightTiles } from '@/lib/ideas/view';
import styles from './ideas.module.css';

const THEME_COLOR: Record<string, string> = {
  AI: '#8b7cf6',
  Growth: '#6ea8fe',
  Credit: '#e4c27a',
  Policy: '#7dcea0',
};

export function themeColor(theme: string | null): string {
  if (!theme) return '#8b93a7';
  return THEME_COLOR[theme] ?? '#8b93a7';
}

export function Dial({
  label,
  value,
  note,
  color,
  delay,
  reading,
}: {
  label: string;
  value: number | null;
  note?: string | null;
  color: string;
  delay: number;
  /** Used only when there is no 0–100 score. */
  reading?: CheckReading | null;
}) {
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const scored = finite(value);
  const state = scored ? null : reading ?? null;
  const ring = state === 'pass' ? '#7dcea0' : state === 'fail' ? '#f0a3a8' : color;
  const clamped = scored ? Math.max(0, Math.min(100, value)) : state ? 100 : 0;
  const target = circumference * (1 - clamped / 100);
  const word = state === 'pass' ? 'Pass' : state === 'fail' ? 'Fail' : null;
  const described = scored
    ? `${label} ${Math.round(value)} out of 100`
    : word
      ? `${label} ${word}${note ? `. ${note}` : ''}`
      : `${label} missing`;
  return (
    <figure className="flex flex-col items-center text-center" style={{ animationDelay: `${delay}ms` }}>
      <div className="relative h-24 w-24" role="img" aria-label={described}>
        <svg viewBox="0 0 100 100" className="h-24 w-24" aria-hidden>
          <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="6" />
          {scored || state ? (
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke={ring}
              strokeWidth="6"
              strokeLinecap="round"
              transform="rotate(-90 50 50)"
              className={styles.dialArc}
              style={{
                strokeDasharray: circumference,
                ['--full' as string]: String(circumference),
                ['--target' as string]: String(target),
                animationDelay: `${delay}ms`,
              }}
            />
          ) : null}
        </svg>
        <p className={`absolute inset-0 flex items-center justify-center font-semibold text-[#f4f6fb] ${word ? 'text-[15px]' : 'text-lg tabular-nums'}`}>
          {scored ? Math.round(value) : word ?? EM}
        </p>
      </div>
      <figcaption className="mt-1">
        <p className="text-xs font-medium text-[#f4f6fb]">{label}</p>
        {note ? <p className="mt-1 max-w-[11rem] text-[11px] leading-snug text-[#b7c0ce]">{note}</p> : null}
      </figcaption>
    </figure>
  );
}

export function PctFigure({ value, digits }: { value: number | null | undefined; digits?: number }) {
  const shown = displayPct(value, digits);
  return (
    <span className="tabular-nums" title={shown.title ?? undefined}>
      {shown.text}
    </span>
  );
}

export function Sparkline({ points }: { points: (number | null)[] | null | undefined }) {
  const series = (points ?? []).slice(-366);
  const present = series.filter((value): value is number => finite(value));
  if (present.length < 2) return <span className="text-[#b7c0ce]">{EM}</span>;
  const min = Math.min(...present);
  const max = Math.max(...present);
  const span = max - min || 1;
  const width = 68;
  const height = 22;
  const paths: string[] = [];
  let path = '';
  series.forEach((value, index) => {
    if (!finite(value)) {
      if (path) paths.push(path);
      path = '';
      return;
    }
    const x = series.length === 1 ? 0 : (index / (series.length - 1)) * width;
    const y = height - 1 - ((value - min) / span) * (height - 2);
    path += `${path ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
  });
  if (path) paths.push(path);
  const up = present[present.length - 1] >= present[0];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="inline-block align-middle">
      {paths.map((d, index) => (
        <path key={index} d={d} fill="none" stroke={up ? '#7dcea0' : '#f0a3a8'} strokeWidth="1.25" />
      ))}
    </svg>
  );
}

export function ThemeBars({ themes }: { themes: ThemeWeight[] }) {
  const total = themes.reduce((sum, theme) => sum + theme.weight, 0);
  if (!(total > 0)) return <p className="text-sm text-[#b7c0ce]">{EM}</p>;
  return (
    <ul className="space-y-2">
      {themes.map((theme) => (
        <li key={theme.theme}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="text-[#f4f6fb]">{theme.theme}</span>
            <span className="shrink-0 tabular-nums text-[#c5cdd8]">
              {pctText(theme.weight, 0)}
              {finite(theme.score) ? <span className="ml-3 text-[#b7c0ce]">score {Math.round(theme.score)}</span> : null}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10">
            <div
              className="h-1.5 rounded-full"
              style={{ width: `${(theme.weight / total) * 100}%`, background: themeColor(theme.theme) }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function WeightTreemap({ ideas }: { ideas: Parameters<typeof weightTiles>[0] }) {
  const items = weightTiles(ideas);
  const rects = treemap(items.map(({ id, value }) => ({ id, value })), 640, 260);
  const byId = new Map(items.map((item) => [item.id, item]));
  if (rects.length === 0) return <p className="text-sm text-[#b7c0ce]">{EM}</p>;
  return (
    <div>
      <svg viewBox="0 0 640 260" className="h-auto w-full" role="img" aria-label="Book weight by ticker">
        {rects.map((rect) => {
          const item = byId.get(rect.id);
          const color = themeColor(item?.theme ?? null);
          const pad = 4;
          const x = rect.x + pad / 2;
          const y = rect.y + pad / 2;
          const w = Math.max(0, rect.w - pad);
          const h = Math.max(0, rect.h - pad);
          const label = item?.label ?? '';
          const showLabel = label.length * 6.6 + 12 < w && h > 16;
          const showWeight = showLabel && h > 36;
          return (
            <g key={rect.id}>
              <title>{item?.hint}</title>
              <rect className={styles.tile} x={x} y={y} width={w} height={h} rx="6" fill={color} stroke={color} />
              {showLabel ? (
                <text x={x + 8} y={y + 16} fill="#f4f6fb" fontSize="12" fontFamily="Inter, sans-serif">
                  {label}
                </text>
              ) : null}
              {showWeight ? (
                <text x={x + 8} y={y + 32} fill="#c5cdd8" fontSize="11" fontFamily="Inter, sans-serif">
                  {pctText(item?.value ?? null, 0)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <ul className="sr-only">
        {items.map((item) => (
          <li key={item.id}>{item.label}, {pctText(item.value, 0)}, {item.theme ?? 'no theme'}</li>
        ))}
      </ul>
    </div>
  );
}

export function YearBars({
  years,
  values,
  market,
  currency,
}: {
  years: (string | null)[] | null;
  values: (number | null)[] | null;
  market: Market | null;
  currency?: string | null;
}) {
  const labels = years ?? [];
  const series = values ?? [];
  const count = Math.max(labels.length, series.length);
  if (count === 0) return <p className="text-sm text-[#b7c0ce]">{EM}</p>;
  const nums = Array.from({ length: count }, (_, index) => (finite(series[index]) ? series[index] : null));
  const present = nums.filter((value): value is number => value != null);
  const max = present.length ? Math.max(...present.map((value) => Math.abs(value))) : 0;
  return (
    <div>
      <div className="flex h-16 items-end gap-2" aria-hidden>
        {nums.map((value, index) => {
          const height = value == null || max <= 0 ? 0 : Math.max(6, (Math.abs(value) / max) * 100);
          return (
            <div key={index} className="flex h-full flex-1 items-end">
              <div className="w-full rounded-sm bg-[#8b7cf6]/80" style={{ height: `${height}%` }} />
            </div>
          );
        })}
      </div>
      <ul
        className="mt-2 grid gap-2 text-center text-[11px] leading-4"
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      >
        {nums.map((value, index) => (
          <li key={index} className="min-w-0">
            <span className="block tabular-nums text-[#f4f6fb]">{millionsText(value, market, currency)}</span>
            <span className="text-[#b7c0ce]">{labels[index] ?? EM}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MarginLines({ financials }: { financials: IdeasFinancials | null }) {
  if (!financials) return <p className="text-sm text-[#b7c0ce]">{EM}</p>;
  const series = [
    { name: 'Gross', color: '#8b7cf6', values: financials.gross_margin },
    { name: 'Operating', color: '#7dcea0', values: financials.op_margin },
    { name: 'Free cash flow', color: '#e4c27a', values: financials.fcf_margin },
  ];
  const count = Math.max(...series.map((item) => item.values?.length ?? 0), 0);
  const present = series.flatMap((item) => (item.values ?? []).filter((value): value is number => finite(value)));
  if (count < 2 || present.length < 2) {
    return (
      <ul className="space-y-1 text-[13px] text-[#c5cdd8]">
        {series.map((item) => {
          const latest = [...(item.values ?? [])].reverse().find((value) => finite(value)) ?? null;
          return (
            <li key={item.name}>{item.name} <PctFigure value={latest} /></li>
          );
        })}
      </ul>
    );
  }
  const plotted = present.map((value) => Math.max(-PCT_CAP, Math.min(PCT_CAP, value)));
  const min = Math.min(...plotted);
  const max = Math.max(...plotted);
  const span = max - min || 1;
  const width = 280;
  const height = 72;
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-20 w-full" aria-hidden>
        {series.map((item) => {
          const values = item.values ?? [];
          let d = '';
          let drawing = false;
          values.forEach((value, index) => {
            if (!finite(value)) {
              drawing = false;
              return;
            }
            const x = (index / (count - 1)) * (width - 8) + 4;
            const capped = Math.max(-PCT_CAP, Math.min(PCT_CAP, value));
            const y = height - 6 - ((capped - min) / span) * (height - 14);
            d += `${drawing ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
            drawing = true;
          });
          return <path key={item.name} d={d} fill="none" stroke={item.color} strokeWidth="1.5" />;
        })}
      </svg>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#c5cdd8]">
        {series.map((item) => {
          const latest = [...(item.values ?? [])].reverse().find((value) => finite(value)) ?? null;
          return (
            <li key={item.name} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-1.5 w-3 rounded-full" style={{ background: item.color }} />
              {item.name} <PctFigure value={latest} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Tick({ x, color }: { x: number; color: string }) {
  return (
    <span
      aria-hidden
      className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2"
      style={{ left: `${Math.max(0, Math.min(100, x))}%`, background: color }}
    />
  );
}

export function ValueGauge({
  price,
  intrinsic,
  money,
}: {
  price: number | null;
  intrinsic: number | null;
  money: (value: number | null) => string;
}) {
  if (!finite(price) && !finite(intrinsic)) return <p className="text-sm text-[#b7c0ce]">{EM}</p>;
  const top = Math.max(price ?? 0, intrinsic ?? 0, 1) * 1.15;
  const at = (value: number) => (value / top) * 100;
  return (
    <div>
      <div className="relative h-8" aria-hidden>
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/15" />
        {finite(price) ? <Tick x={at(price)} color="#f4f6fb" /> : null}
        {finite(intrinsic) ? <Tick x={at(intrinsic)} color="#8b7cf6" /> : null}
      </div>
      <ul className="space-y-1 text-[13px] leading-5 text-[#c5cdd8]">
        <li className="flex items-center gap-2"><span aria-hidden className="inline-block h-2 w-2 bg-[#f4f6fb]" />Price <span className="tabular-nums text-[#f4f6fb]">{money(price)}</span></li>
        <li className="flex items-center gap-2"><span aria-hidden className="inline-block h-2 w-2 bg-[#8b7cf6]" />My estimate <span className="tabular-nums text-[#f4f6fb]">{money(intrinsic)}</span></li>
      </ul>
    </div>
  );
}

export function RangeTrack({
  min,
  max,
  median,
  mine,
  price,
  money,
}: {
  min: number | null;
  max: number | null;
  median: number | null;
  mine: number | null;
  price: number | null;
  money: (value: number | null) => string;
}) {
  const anchors = [min, max, median, mine, price].filter((value): value is number => finite(value));
  if (!finite(min) || !finite(max) || anchors.length < 2) {
    return <p className="text-sm text-[#b7c0ce]">{EM}</p>;
  }
  const lo = Math.min(...anchors);
  const hi = Math.max(...anchors);
  const span = hi - lo || 1;
  const at = (value: number) => ((value - lo) / span) * 100;
  const bandLeft = at(Math.min(min, max));
  const bandWidth = Math.abs(at(max) - at(min));
  return (
    <div>
      <div className="relative h-8" aria-hidden>
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/15" />
        <div
          className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-[#8b7cf6]/30"
          style={{ left: `${bandLeft}%`, width: `${Math.max(bandWidth, 0.8)}%` }}
        />
        {finite(median) ? <Tick x={at(median)} color="#c5cdd8" /> : null}
        {finite(price) ? <Tick x={at(price)} color="#f4f6fb" /> : null}
        {finite(mine) ? <Tick x={at(mine)} color="#8b7cf6" /> : null}
      </div>
      <ul className="space-y-1 text-[13px] leading-5 text-[#c5cdd8]">
        <li>Published range <span className="tabular-nums text-[#f4f6fb]">{money(min)} to {money(max)}</span></li>
        <li className="flex items-center gap-2"><span aria-hidden className="inline-block h-2 w-2 bg-[#c5cdd8]" />Median <span className="tabular-nums text-[#f4f6fb]">{money(median)}</span></li>
        <li className="flex items-center gap-2"><span aria-hidden className="inline-block h-2 w-2 bg-[#8b7cf6]" />My estimate <span className="tabular-nums text-[#f4f6fb]">{money(mine)}</span></li>
        <li className="flex items-center gap-2"><span aria-hidden className="inline-block h-2 w-2 bg-[#f4f6fb]" />Price <span className="tabular-nums text-[#f4f6fb]">{money(price)}</span></li>
      </ul>
    </div>
  );
}
