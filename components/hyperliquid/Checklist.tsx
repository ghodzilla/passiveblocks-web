import { AnimatedDetails } from '@/components/motion/AnimatedDetails';
import { TweenFigure } from '@/components/motion/TweenFigure';
import { checklistView, type Dot } from '@/lib/hyperliquid/checklist';
import type { DeskSnapshot } from '@/lib/hyperliquid/types';

const DOT: Record<Dot, string> = {
  green: '#3dd68c',
  amber: '#e8b84a',
  rose: '#fb7185',
  grey: '#8b9cb3',
};

const CARD = 'rounded-2xl border border-white/10 bg-[#101820] pb-card';

export function Checklist({ desk, now = new Date() }: { desk: DeskSnapshot; now?: Date }) {
  const view = checklistView(desk, now);
  const board = view.board;
  const sinceColour = board.sinceUp == null ? '#c5d0e0' : board.sinceUp ? '#3dd68c' : '#fb7185';
  return (
    <div className="space-y-5">
      {desk.banner ? (
        <p className="pb-in pb-d1 rounded-xl border border-[#e8b84a]/40 bg-[#e8b84a]/10 px-4 py-2 text-sm text-[#f4f7fb]">
          {desk.banner}
        </p>
      ) : null}

      <section aria-label="Paper book value" className="pb-in pb-d1 flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-[#93a0b4]">Paper book value</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-4xl font-semibold tracking-tight text-white sm:text-5xl">
              <TweenFigure text={board.equity} />
            </p>
            <p className="text-base sm:text-lg" style={{ color: sinceColour }}>
              <span className="font-semibold"><TweenFigure text={board.sinceAmount} /></span>
              <span className="font-semibold"> (<TweenFigure text={board.sincePct} />)</span>
              <span className="font-normal text-[#93a0b4]"> since start</span>
            </p>
          </div>
          {board.partial ? (
            <p className="mt-2 text-sm text-[#e8b84a]">Today is partial. There is no price at Sydney midnight.</p>
          ) : null}
          {!board.marked ? (
            <p className="mt-2 text-sm text-[#93a0b4]">Open trades are not marked to a fresh price.</p>
          ) : null}
        </div>
        <ul className="flex flex-wrap gap-2 xl:flex-nowrap xl:justify-end">
          {board.chips.map((chip) => (
            <li key={chip.key}>
              <span className="pb-pill inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/10 bg-[#101820] px-3 py-1.5 text-[13px] text-[#e7eef6]">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${chip.key === 'engine' && chip.dot === 'green' ? 'pb-live' : ''}`}
                  style={{ background: DOT[chip.dot] }}
                  aria-hidden
                />
                {chip.text}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <article className={`${CARD} pb-in pb-d2 p-4 sm:p-5`}>
          <h2 className="text-lg font-semibold text-white">Equity since start</h2>
          <EquityChart points={board.points} note={board.historyNote} />
        </article>
        <article className={`${CARD} pb-in pb-d3 p-4 sm:p-5`}>
          <h2 className="text-lg font-semibold text-white">Open trades</h2>
          {board.trades.length === 0 ? (
            <p className="mt-8 text-sm text-[#93a0b4]">No taken paper trade is open.</p>
          ) : (
            <>
            <ul className="mt-4 space-y-4 sm:hidden">
              {board.trades.map((row) => (
                <li key={row.coin} className="pb-row border-t border-white/5 pt-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-base font-medium text-white">{row.coin}</p>
                    <p className="text-sm capitalize" style={{ color: row.side === 'short' ? '#fb7185' : '#3dd68c' }}>{row.side}</p>
                  </div>
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
                    <div><dt className="text-[#93a0b4]">Entry</dt><dd className="tabular-nums text-[#d5deea]">{row.entry}</dd></div>
                    <div><dt className="text-[#93a0b4]">Live</dt><dd className="tabular-nums text-[#d5deea]">{row.live == null ? '—' : <TweenFigure text={row.live} />}{row.delayed ? <span className="mt-0.5 block text-xs text-[#93a0b4]">price delayed</span> : null}</dd></div>
                    <div className="text-right"><dt className="text-[#93a0b4]">P&L</dt><dd className="font-medium" style={{ color: row.up == null ? '#93a0b4' : row.up ? '#3dd68c' : '#fb7185' }}>{row.pnl == null ? '—' : <><TweenFigure text={row.pnl} align="end" />{row.pnlPct ? <span className="block"><TweenFigure text={row.pnlPct} align="end" /></span> : null}</>}</dd></div>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="mt-4 hidden overflow-x-auto sm:block">
              <table className="w-full text-left">
                <thead>
                  <tr className="text-sm text-[#93a0b4]">
                    {['Coin', 'Side', 'Entry', 'Live', 'P&L'].map((heading) => (
                      <th key={heading} className={`pb-3 font-medium ${heading === 'P&L' ? 'text-right' : ''}`}>{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {board.trades.map((row) => (
                    <tr key={row.coin} className="pb-row border-t border-white/5 text-base">
                      <td className="py-3.5 pr-3 font-medium text-white">
                        {row.coin}
                        {row.opened ? <span className="mt-0.5 block text-xs font-normal text-[#93a0b4]">{row.opened}</span> : null}
                      </td>
                      <td className="py-3.5 pr-3 capitalize" style={{ color: row.side === 'short' ? '#fb7185' : '#3dd68c' }}>{row.side}</td>
                      <td className="py-3.5 pr-3 tabular-nums text-[#d5deea]">{row.entry}</td>
                      <td className="py-3.5 pr-3 tabular-nums text-[#d5deea]">
                        {row.live == null ? '—' : <TweenFigure text={row.live} />}
                        {row.delayed ? <span className="mt-0.5 block text-xs text-[#93a0b4]">price delayed</span> : null}
                      </td>
                      <td className="py-3.5 text-right font-medium" style={{ color: row.up == null ? '#93a0b4' : row.up ? '#3dd68c' : '#fb7185' }}>
                        {row.pnl == null ? '—' : (
                          <>
                            <TweenFigure text={row.pnl} align="end" />
                            {row.pnlPct ? <span className="ml-2"><TweenFigure text={row.pnlPct} align="end" /></span> : null}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {board.entered ? <p className="mt-2 text-sm text-[#93a0b4]">{board.entered}</p> : null}
            </div>
            {board.entered ? <p className="mt-3 text-sm text-[#93a0b4] sm:hidden">{board.entered}</p> : null}
            </>
          )}
        </article>
      </div>

      <article className={`${CARD} pb-in pb-d4 px-4 py-4 sm:px-5`}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold text-white">Paper trial: day {board.trialDay} of {board.trialDays}</h2>
          <p className="text-sm tabular-nums text-[#93a0b4]">{board.trialDay} of {board.trialDays} days</p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#1c2836]" role="presentation">
          <div
            className="pb-fill h-full origin-left rounded-full bg-[#3b82f6]"
            style={{ width: `${Math.max(2, Math.min(100, (board.trialDay / board.trialDays) * 100))}%` }}
          />
        </div>
      </article>

      <AnimatedDetails
        className={`${CARD} pb-in pb-d5`}
        summaryClassName="cursor-pointer list-none px-5 py-4 text-base font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7ef0ff] [&::-webkit-details-marker]:hidden"
        bodyClassName="space-y-4 px-5 pb-5"
        summary={(
          <>
            <span className="mr-2 text-[#7ef0ff] group-open:hidden" aria-hidden>▸</span>
            <span className="mr-2 hidden text-[#7ef0ff] group-open:inline" aria-hidden>▾</span>
            What does this mean?
          </>
        )}
      >
        <Meaning dot={view.headline.dot} title={view.headline.title} body={view.headline.body} />
        {view.rows.map((row) => (
          <Meaning key={row.key} dot={row.dot} title={row.title} body={row.body} />
        ))}
        <p className="text-base leading-relaxed text-[#c5d0e0]">{view.trial.note}</p>
        <p className="text-base leading-relaxed text-[#93a0b4]">{view.footer}</p>
      </AnimatedDetails>
    </div>
  );
}

function Meaning({ dot, title, body }: { dot: Dot; title: string; body: string }) {
  return (
    <div className="flex gap-3">
      <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DOT[dot] }} aria-hidden />
      <div>
        <p className="text-base font-semibold text-white">{title}</p>
        <p className="mt-1 text-base leading-relaxed text-[#c5d0e0]">{body}</p>
      </div>
    </div>
  );
}

function EquityChart({ points, note }: { points: { t: number; equity: number }[]; note: string | null }) {
  if (points.length < 2) {
    return (
      <p className="mt-10 text-sm leading-relaxed text-[#93a0b4]">
        {note ?? 'No price tape yet. The line is drawn from stored mids and fills, and it stays empty until those exist.'}
      </p>
    );
  }
  const width = 640;
  const height = 280;
  const left = 72;
  const right = 16;
  const top = 28;
  const bottom = 36;
  const values = points.map((point) => point.equity);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, 1);
  const pad = span * 0.18;
  const yMin = low - pad;
  const yMax = high + pad;
  const ySpan = yMax - yMin || 1;
  const x0 = points[0].t;
  const x1 = points[points.length - 1].t;
  const xSpan = Math.max(x1 - x0, 1);
  const X = (t: number) => left + ((t - x0) / xSpan) * (width - left - right);
  const Y = (value: number) => top + (1 - (value - yMin) / ySpan) * (height - top - bottom);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${X(point.t).toFixed(1)} ${Y(point.equity).toFixed(1)}`).join(' ');
  const area = `${line} L${X(x1).toFixed(1)} ${Y(yMin).toFixed(1)} L${X(x0).toFixed(1)} ${Y(yMin).toFixed(1)} Z`;
  const yTicks = axisTicks(yMin, yMax);
  const xTicks = dateTicks(points);
  const last = points[points.length - 1];
  const label = `$${last.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-2 w-full" role="img" aria-label="Marked paper equity since the start">
        <defs>
          <linearGradient id="paper-equity-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3dd68c" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#3dd68c" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {yTicks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={width - right} y1={Y(tick)} y2={Y(tick)} stroke="rgba(255,255,255,0.08)" />
            <text x={left - 10} y={Y(tick) + 4} textAnchor="end" fill="#93a0b4" fontSize="12">
              {axisMoney(tick)}
            </text>
          </g>
        ))}
        <path className="pb-area" d={area} fill="url(#paper-equity-fill)" />
        <path className="pb-draw" pathLength={1} d={line} fill="none" stroke="#3dd68c" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        <circle className="pb-chart-end" cx={X(last.t)} cy={Y(last.equity)} r="3.5" fill="#3dd68c" />
        <text className="pb-chart-end" x={X(last.t) - 8} y={Y(last.equity) - 10} textAnchor="end" fill="#3dd68c" fontSize="13" fontWeight="600">
          {label}
        </text>
        {xTicks.map((tick) => (
          <text key={tick.t} x={X(tick.t)} y={height - 10} textAnchor="middle" fill="#93a0b4" fontSize="12">
            {tick.label}
          </text>
        ))}
      </svg>
      {note ? <p className="mt-1 text-sm text-[#93a0b4]">{note}</p> : null}
    </div>
  );
}

function axisTicks(low: number, high: number): number[] {
  const span = Math.max(high - low, 0.01);
  const step = span < 12 ? 2.5 : span < 30 ? 5 : niceStep(span / 3);
  const start = Math.ceil((low - 1e-6) / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= high + 1e-6; value += step) ticks.push(Number(value.toFixed(4)));
  return ticks.slice(0, 6);
}

function niceStep(rough: number): number {
  const pow = 10 ** Math.floor(Math.log10(rough));
  const n = rough / pow;
  const f = n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10;
  return f * pow;
}

function axisMoney(value: number): string {
  const digits = Math.abs(value - Math.round(value)) < 0.05 ? 0 : 2;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function dateTicks(points: { t: number }[]): { t: number; label: string }[] {
  const seen: { t: number; label: string }[] = [];
  let previous = '';
  for (const point of points) {
    const label = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney',
      day: 'numeric',
      month: 'short',
    }).format(new Date(point.t));
    if (label === previous) continue;
    seen.push({ t: point.t, label });
    previous = label;
  }
  if (seen.length <= 5) return seen;
  const last = seen.length - 1;
  return [seen[0], seen[Math.round(last / 3)], seen[Math.round((2 * last) / 3)], seen[last]];
}
