import { checklistView, type Dot } from '@/lib/hyperliquid/checklist';
import type { DeskSnapshot } from '@/lib/hyperliquid/types';

const DOT: Record<Dot, string> = {
  green: '#3dd68c',
  amber: '#f5c451',
  rose: '#fb7185',
  grey: '#8b9cb3',
};

export function Checklist({ desk, now = new Date() }: { desk: DeskSnapshot; now?: Date }) {
  const view = checklistView(desk, now);
  return (
    <section aria-label="Paper desk" className="mx-auto max-w-3xl">
      {desk.banner ? (
        <p className="mb-3 rounded-xl border border-[#f5c451]/40 bg-[#f5c451]/10 px-3 py-2 text-sm text-[#f4f7fb]">
          {desk.banner}
        </p>
      ) : null}
      <article className="overflow-hidden rounded-2xl border border-white/10 bg-[#10192b]/95">
        <StatusRow dot={view.headline.dot} title={view.headline.title} body={view.headline.body} lead />
        {view.rows.map((row) => (
          <StatusRow key={row.key} dot={row.dot} title={row.title} body={row.body} />
        ))}
        {view.tape.length ? (
          <div className="border-t border-white/10 px-4 py-3 sm:px-5">
            <ul className="space-y-2">
              {view.tape.map((row) => (
                <li key={row.market} className="flex items-center justify-between gap-3 text-sm text-[#d5deea]">
                  <span>{row.text}</span>
                  <Spark values={row.spark} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="border-t border-white/10 px-4 py-4 sm:px-5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-semibold text-[#f4f7fb]">{view.trial.label}</p>
            <p className="font-mono text-xs text-[#c5d0e0]">{view.trial.day} of {view.trial.days} days</p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1c2836]" role="presentation">
            <div
              className="h-full rounded-full bg-[#4aa3ff]"
              style={{ width: `${Math.max(2, Math.min(100, (view.trial.day / view.trial.days) * 100))}%` }}
            />
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#c5d0e0]">{view.trial.note}</p>
        </div>
      </article>
      <p className="mx-auto mt-4 max-w-xl text-center text-sm leading-relaxed text-[#8ea0b8]">{view.footer}</p>
    </section>
  );
}

function StatusRow({ dot, title, body, lead = false }: { dot: Dot; title: string; body: string; lead?: boolean }) {
  return (
    <div className="flex gap-3 border-t border-white/10 px-4 py-3 first:border-t-0 sm:px-5">
      <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DOT[dot] }} aria-hidden />
      <div>
        <p className={lead ? 'text-base font-semibold text-[#f4f7fb]' : 'text-sm font-semibold text-[#f4f7fb]'}>{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-[#c5d0e0]">{body}</p>
      </div>
    </div>
  );
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 72;
  const height = 22;
  const path = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 2) - 1;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="shrink-0">
      <path d={path} fill="none" stroke="#7eb6ff" strokeWidth="1.6" />
    </svg>
  );
}
