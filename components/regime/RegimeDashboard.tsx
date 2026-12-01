import Image from 'next/image';
import Link from 'next/link';
import { Inter } from 'next/font/google';
import { CopyOrders } from '@/components/regime/CopyOrders';
import type { ChartPoint, ControlRoomModel, FilingCardModel, HoldingCard, ScorecardModel, ShadowCardModel } from '@/lib/regime/controlRoom';

const inter = Inter({ subsets: ['latin'], display: 'swap' });

const CARD = 'rounded-2xl border border-white/10 bg-[#121820]';

const GAUGE_TITLE: Record<string, string> = {
  liquidity: 'Liquidity',
  credit: 'Credit spreads',
  trend: 'S&P 500 trend',
};

const BADGE: Record<string, string> = {
  green: 'bg-[#1fa86a]',
  amber: 'bg-[#d89a2b]',
  red: 'bg-[#e14b4b]',
};

const CALL: Record<HoldingCard['actionTone'], string> = {
  buy: 'bg-[#2ebd7a] text-white',
  hold: 'bg-[#243044] text-[#d5deea]',
  trim: 'bg-[#ef6b74] text-white',
  sell: 'bg-[#ef6b74] text-white',
  wait: 'bg-[#d89a2b] text-white',
};

export function RegimeDashboard({
  room,
  csrf,
  retired,
}: {
  room: ControlRoomModel;
  csrf: string | null;
  retired: string[];
}) {
  const passed = room.checks.filter((check) => check.pass).length;
  const since = sinceStart(room);
  const nextCheck = room.nextRun.split(',')[0];
  const investedAud = room.sharesLabel ? room.sharesLabel.replace(/ in shares$/, '') : null;
  const filingChip = room.freshness.find((line) => line.label === 'Duquesne 13F')?.value ?? null;

  return (
    <div className={`${inter.className} relative min-h-screen overflow-x-hidden bg-[#070b10] text-[#f4f7fb]`}>
      <header className="relative border-b border-white/10 bg-[#070b10]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="shrink-0 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3dd68c]">
              <Image src="/passiveblocks_logo_cropped.png" alt="PassiveBlocks" width={168} height={40} className="h-9 w-auto mix-blend-screen" priority />
            </Link>
            <span className="h-5 w-px shrink-0 bg-white/20" aria-hidden />
            <p className="min-w-0 text-sm text-[#d5deea]">Regime book</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/private/hyperliquid" className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-[#f4f7fb] hover:bg-white/10">
              Hyperliquid desk
            </Link>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-[#f4f7fb]">
              <LockIcon />
              Paper only
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-[#f4f7fb]">
              <ShieldIcon />
              Not proven
            </span>
            <form method="POST" action="/api/regime/logout">
              <button type="submit" className="px-2 py-1.5 text-xs text-[#c5d0e0] hover:text-[#f4f7fb]">
                Log out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main id="druck-book" className="relative mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6 sm:py-6" data-druck-colour={room.colour ?? 'none'} data-invested={room.investedLabel ?? 'none'} data-fresh={room.freshTone}>
        {room.banner ? (
          <p role="status" className="rounded-xl border border-[#fb7185]/40 bg-[#fb7185]/15 px-4 py-3 text-sm leading-relaxed text-[#f4f7fb]">
            {room.banner}
          </p>
        ) : null}

        <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between" aria-label="Market read">
          <div className="min-w-0">
            <p className="text-sm text-[#93a0b4]">Market read</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {room.colour && room.colourWord ? (
                <span className={`rounded-md px-3 py-1 text-xl font-bold tracking-wide text-white ${BADGE[room.colour]}`}>
                  {room.colourWord}
                </span>
              ) : (
                <span className="rounded-md bg-[#243044] px-3 py-1 text-xl font-bold tracking-wide text-[#d5deea]">Waiting</span>
              )}
              <p className="text-lg font-semibold tracking-tight text-white">
                {room.checks.length > 0 ? `${passed} of ${room.checks.length} checks pass` : 'No checks yet'}
              </p>
            </div>
            <p className="mt-1 text-sm text-[#93a0b4]">
              {room.capLabel ? room.capLabel : 'No cap until a week is saved'}
              <span className="px-1.5" aria-hidden>·</span>
              next check {nextCheck}
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-4xl font-semibold tracking-tight text-white tabular-nums sm:text-5xl">{room.bookValue ?? '—'}</p>
            <p className="mt-1 text-sm font-semibold tabular-nums" style={{ color: since.colour }}>
              {since.amount ? <span>{since.amount} </span> : null}
              <span className={since.amount ? 'font-medium' : 'font-normal text-[#93a0b4]'}>{since.rest}</span>
            </p>
          </div>
        </section>

        {room.brake ? <p className="text-sm leading-relaxed text-[#fde68a]">{room.brake}</p> : null}
        {room.skipped ? <p className="text-sm leading-relaxed text-[#fde68a]">{room.skipped}</p> : null}

        {room.checks.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {room.checks.map((check) => (
              <article key={check.id} className={`${CARD} px-4 pb-5 pt-4`} aria-label={`${GAUGE_TITLE[check.id] ?? check.label}: ${check.pass ? 'Pass' : 'Fail'}`}>
                <h2 className="text-[15px] font-semibold text-white">{GAUGE_TITLE[check.id] ?? check.label}</h2>
                <SemiGauge needle={check.needle} />
                <p className={`text-center text-3xl font-semibold tabular-nums ${check.pass ? 'text-[#3dd68c]' : 'text-[#fb7185]'}`}>{check.value}</p>
                <p className="mt-1 text-center text-sm text-[#93a0b4]">{check.context}</p>
                <p className="mt-4 text-center">
                  <span className={`inline-flex min-w-[5.5rem] justify-center rounded-full px-5 py-1.5 text-sm font-semibold text-white ${check.pass ? 'bg-[#2ebd7a]' : 'bg-[#ef6b74]'}`}>
                    {check.pass ? 'Pass' : 'Fail'}
                  </span>
                </p>
              </article>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[#93a0b4]">The three checks appear when the first week is saved.</p>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <article className={`${CARD} flex flex-col px-4 py-4 sm:px-5`} aria-label="Book">
            <h2 className="text-[15px] font-semibold text-white">Book</h2>
            <div className="mt-3 flex items-center gap-5">
              <Donut fraction={room.invested} label={room.investedLabel ?? '0%'} />
              <dl className="min-w-0 flex-1 space-y-3 text-sm">
                <div className="flex items-baseline justify-between gap-3 border-b border-white/10 pb-2">
                  <dt className="text-[#93a0b4]">Invested</dt>
                  <dd className="font-medium tabular-nums text-white">{investedAud ?? '—'}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-[#93a0b4]">Cash</dt>
                  <dd className="font-medium tabular-nums text-white">{room.cash?.amountLabel ?? '—'}</dd>
                </div>
              </dl>
            </div>
            <div className="mt-4 border-t border-white/10 pt-3">
              <h3 className="text-xs text-[#93a0b4]">Since start</h3>
              {room.chart.legend ? (
                <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <span className="font-medium tabular-nums" style={{ color: since.colour }}>{room.chart.legend.book}</span>
                  <span className="font-medium tabular-nums text-[#d5deea]">{room.chart.legend.mix}</span>
                  <span className="font-medium tabular-nums text-[#7eb6ff]">{room.chart.legend.qqq}</span>
                </p>
              ) : (
                <p className="mt-1 text-sm text-[#93a0b4]">{room.chart.empty ?? 'First comparison appears after the first filled week'}</p>
              )}
              {room.chart.legend ? <SlimBars points={room.chart.points} /> : null}
              {room.chart.missing ? <p className="mt-1 text-xs text-[#fde68a]">{room.chart.missing}</p> : null}
            </div>
          </article>

          <article className={`${CARD} px-4 py-4 sm:px-5`} aria-label="Holdings">
            <h2 className="text-[15px] font-semibold text-white">Holdings</h2>
            {room.cards.length === 0 ? (
              <p className="mt-6 text-sm text-[#93a0b4]">No holdings yet. Nothing is bought before the first saved week.</p>
            ) : (
              <>
                <ul className="mt-3 space-y-3 sm:hidden">
                  {room.cards.map((card) => (
                    <HoldingRow key={card.id} card={card} stacked />
                  ))}
                </ul>
                <table className="mt-2 hidden w-full text-left text-sm sm:table">
                  <caption className="sr-only">Holdings, weight, gain versus cost, and this week’s call. Open a ticker for the thesis.</caption>
                  <thead className="sr-only">
                    <tr>
                      <th>Ticker</th>
                      <th>Weight</th>
                      <th>Gain</th>
                      <th>Call</th>
                    </tr>
                  </thead>
                  <tbody>
                    {room.cards.map((card) => (
                      <HoldingRow key={card.id} card={card} />
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </article>
        </div>

        {room.watch.length > 0 ? (
          <section aria-label="Waiting">
            <h2 className="text-sm text-[#93a0b4]">Waiting</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {room.watch.map((chip) => (
                <li key={chip.symbol}>
                  <span title={chip.name} className="inline-flex items-baseline gap-2 rounded-full border border-white/10 bg-[#121820] px-3 py-1 text-xs">
                    <span className="font-semibold text-white">{chip.symbol}</span>
                    <span className={chip.below ? 'text-[#fb7185]' : 'text-[#3dd68c]'}>{chip.text}</span>
                    {chip.earningsFlag ? <span className="font-semibold text-[#fbbf24]" data-earnings-flag>{chip.earningsFlag}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {room.orders.length > 0 ? (
          <article className={`${CARD} px-4 py-4 sm:px-5`} aria-label="IBKR orders">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-white">IBKR orders</h2>
              {room.orderText ? <CopyOrders text={room.orderText} /> : null}
            </div>
            <ul className="grid gap-3 sm:hidden">
              {room.orders.map((order) => (
                <li key={`${order.side}-${order.symbol}`} className="border-t border-white/5 pt-3 text-sm">
                  <p className="font-semibold">
                    <span className={order.side === 'BUY' ? 'text-[#3dd68c]' : 'text-[#fb7185]'}>{order.side}</span>
                    {' '}{order.symbol}
                    <span className="font-medium text-[#d5deea]"> · {order.qty}</span>
                  </p>
                  <p className="mt-1 text-[#93a0b4]">Limit {order.limitLabel} · {order.currency} · {order.type} · {order.tif}</p>
                  <p className="mt-1 text-[#93a0b4]">Place by {order.placeBy}</p>
                  <p className="mt-1 font-semibold text-[#fbbf24]">{order.status}</p>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Orders to type into IBKR. Nothing is sent from this page.</caption>
                <thead className="text-xs text-[#93a0b4]">
                  <tr>
                    {['Side', 'Ticker', 'Qty', 'Type', 'Limit', 'Currency', 'Place by', 'Status'].map((heading) => (
                      <th key={heading} className="pb-2 pr-3 font-medium">{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {room.orders.map((order) => (
                    <tr key={`${order.side}-${order.symbol}`} className="border-t border-white/5">
                      <td className={`py-2 pr-3 font-semibold ${order.side === 'BUY' ? 'text-[#3dd68c]' : 'text-[#fb7185]'}`}>{order.side}</td>
                      <td className="py-2 pr-3 font-medium">{order.symbol}</td>
                      <td className="py-2 pr-3 tabular-nums">{order.qty}</td>
                      <td className="py-2 pr-3 text-[#fbbf24]">{order.type}</td>
                      <td className="py-2 pr-3 tabular-nums text-[#fbbf24]">{order.limitLabel}</td>
                      <td className="py-2 pr-3">{order.currency}</td>
                      <td className="py-2 pr-3 text-[#d5deea]">{order.placeBy}</td>
                      <td className="py-2 font-semibold text-[#fbbf24]">{order.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {room.cash?.untilFill ? <p className="mt-3 text-xs leading-relaxed text-[#93a0b4]">{room.cash.untilFill}</p> : null}
            <p className="mt-3 text-xs leading-relaxed text-[#93a0b4]">{room.orderNote}</p>
          </article>
        ) : (
          <p className="text-sm text-[#93a0b4]">{room.ordersEmpty || 'No orders this week.'}</p>
        )}

        <div className="space-y-2 pt-2">
          <Fold label="Freshness" chip={room.freshWord}>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {room.freshness.map((line) => (
                <div key={line.label}>
                  <dt className="text-xs text-[#93a0b4]">{line.label}</dt>
                  <dd className="text-sm text-[#f4f7fb]">{line.value}</dd>
                </div>
              ))}
            </dl>
            {room.chart.note ? <p>{room.chart.note}</p> : null}
            {room.record ? <p>{room.record}</p> : null}
            {csrf ? (
              <form method="POST" action="/api/regime/druck">
                <input type="hidden" name="csrf" value={csrf} />
                <button type="submit" className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-[#f4f7fb] hover:bg-white/10">
                  Update
                </button>
              </form>
            ) : (
              <p className="text-xs">Update needs the session secret on the server.</p>
            )}
          </Fold>

          <Fold label="13F" chip={filingChip} id="druck-13f">
            <Filings card={room.filings} />
          </Fold>

          <Fold label="Shadow rules" id="druck-shadow">
            <ShadowRules card={room.shadow} />
          </Fold>

          <Fold label="Paper rule">
            <p>{room.paperRule}</p>
          </Fold>

          {room.scorecard.rows.length > 0 ? (
            <Fold label="Scorecard">
              <Scorecard card={room.scorecard} />
            </Fold>
          ) : null}

          <Fold label="Not validated">
            {room.about.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </Fold>

          <Fold label="Retired books">
            <ul className="space-y-2" id="retired-books">
              {retired.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Fold>
        </div>
      </main>
    </div>
  );
}

function sinceStart(room: ControlRoomModel): { amount: string | null; rest: string; colour: string } {
  const last = [...room.chart.points].reverse().find((point) => point.book != null);
  if (!last || last.book == null) return { amount: null, rest: 'Since the first filled week', colour: '#93a0b4' };
  const pct = last.book * 100;
  const body = `${Math.abs(pct).toFixed(1)}%`;
  if (pct > 0.0005) return { amount: `+${body}`, rest: 'since start', colour: '#3dd68c' };
  if (pct < -0.0005) return { amount: `−${body}`, rest: 'since start', colour: '#fb7185' };
  return { amount: '0.0%', rest: 'since start', colour: '#3dd68c' };
}

function gainColour(label: string | null): string {
  if (!label) return '#93a0b4';
  if (label.startsWith('+')) return '#3dd68c';
  if (label.startsWith('−') || label.startsWith('-')) return '#fb7185';
  return '#d5deea';
}

function callFace(card: HoldingCard): { word: string; size: string | null; tone: HoldingCard['actionTone'] } {
  const word = card.actionTone === 'buy'
    ? (card.action.startsWith('Add') ? 'Add' : 'Buy')
    : card.actionTone === 'trim'
      ? 'Trim'
      : card.actionTone === 'sell'
        ? 'Sell'
        : card.actionTone === 'wait'
          ? 'Wait'
          : 'Hold';
  const rest = card.action.startsWith(word) ? card.action.slice(word.length).replace(/^[\s·]+/, '') : card.action;
  const size = !rest || rest === 'Hold' ? null : rest;
  return { word, size, tone: card.actionTone };
}

function HoldingRow({ card, stacked = false }: { card: HoldingCard; stacked?: boolean }) {
  const call = callFace(card);
  const name = (
    <details>
      <summary
        className="cursor-pointer list-none font-medium text-white [&::-webkit-details-marker]:hidden"
        title={`${card.thesis} Sell if: ${card.sellIf}`}
      >
        {card.symbol}
      </summary>
      <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#93a0b4]">{card.thesis}</p>
      <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#93a0b4]">Sell if: {card.sellIf}</p>
    </details>
  );
  const flag = card.earnings.flag ? (
    <p className="text-[11px] font-semibold text-[#fbbf24]" data-earnings-flag>{card.earnings.flag}</p>
  ) : null;
  const callCell = (
    <div className="flex flex-col items-end gap-0.5">
      <span className={`inline-flex justify-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${CALL[call.tone]}`}>{call.word}</span>
      {call.size ? <span className="whitespace-nowrap text-[11px] font-normal text-[#93a0b4]">{call.size}</span> : null}
    </div>
  );
  if (stacked) {
    return (
      <li className="border-t border-white/5 pt-3" data-ticker={card.symbol}>
        <div className="flex items-start justify-between gap-3">
          <div>
            {name}
            {flag}
          </div>
          {callCell}
        </div>
        <dl className="mt-2 flex gap-6 text-sm">
          <div>
            <dt className="text-xs text-[#93a0b4]">Weight</dt>
            <dd className="tabular-nums text-[#d5deea]">{card.weightLabel}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#93a0b4]">Gain</dt>
            <dd className="tabular-nums font-medium" style={{ color: gainColour(card.gainLabel) }}>{card.gainLabel ?? '—'}</dd>
          </div>
        </dl>
      </li>
    );
  }
  return (
    <tr className="border-t border-white/5" data-ticker={card.symbol}>
      <td className="py-3 pr-3 align-middle">
        {name}
        {flag}
      </td>
      <td className="py-3 pr-3 align-middle tabular-nums text-[#d5deea]">{card.weightLabel}</td>
      <td className="py-3 pr-3 align-middle tabular-nums font-medium" style={{ color: gainColour(card.gainLabel) }}>
        {card.gainLabel ?? '—'}
      </td>
      <td className="py-3 text-right align-middle">{callCell}</td>
    </tr>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" aria-hidden>
      <rect x="4" y="9" width="12" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" aria-hidden>
      <path d="M10 2.5 16 5v5.2c0 3.2-2.3 5.5-6 7.3-3.7-1.8-6-4.1-6-7.3V5l6-2.5Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function gaugeArc(cx: number, cy: number, r: number, start: number, end: number): string {
  const a1 = Math.PI * (1 - start);
  const a2 = Math.PI * (1 - end);
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy - r * Math.sin(a1);
  const x2 = cx + r * Math.cos(a2);
  const y2 = cy - r * Math.sin(a2);
  return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`;
}

function SemiGauge({ needle }: { needle: number }) {
  const cx = 100;
  const cy = 102;
  const r = 74;
  const clamped = Math.max(0, Math.min(1, needle));
  const angle = Math.PI * (1 - clamped);
  const x = cx + 52 * Math.cos(angle);
  const y = cy - 52 * Math.sin(angle);
  const mark = Math.PI / 2;
  return (
    <svg viewBox="0 0 200 124" className="mx-auto h-[7.25rem] w-full max-w-[230px]" aria-hidden>
      <path d={gaugeArc(cx, cy, r, 0, 0.5)} fill="none" stroke="#fb7185" strokeWidth="14" strokeLinecap="butt" />
      <path d={gaugeArc(cx, cy, r, 0.5, 1)} fill="none" stroke="#3dd68c" strokeWidth="14" strokeLinecap="butt" />
      <line
        x1={cx + (r - 18) * Math.cos(mark)}
        y1={cy - (r - 18) * Math.sin(mark)}
        x2={cx + (r + 8) * Math.cos(mark)}
        y2={cy - (r + 8) * Math.sin(mark)}
        stroke="#f8fafc"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <line x1={cx} y1={cy} x2={x} y2={y} stroke="#f8fafc" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="7" fill="#121820" stroke="#f8fafc" strokeWidth="2.5" />
    </svg>
  );
}

function Donut({ fraction, label }: { fraction: number; label: string }) {
  const radius = 38;
  const circ = 2 * Math.PI * radius;
  const shown = Math.max(0, Math.min(1, fraction));
  return (
    <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" role="img" aria-label={`${label} invested`}>
      <circle cx="60" cy="60" r={radius} fill="none" stroke="#1c2836" strokeWidth="12" />
      <circle
        cx="60"
        cy="60"
        r={radius}
        fill="none"
        stroke="#3dd68c"
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={`${circ * shown} ${circ}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="56" textAnchor="middle" fill="#3dd68c" fontSize="18" fontWeight="700" fontFamily="Inter, system-ui, sans-serif">
        {label}
      </text>
      <text x="60" y="74" textAnchor="middle" fill="#d5deea" fontSize="11" fontFamily="Inter, system-ui, sans-serif">
        invested
      </text>
    </svg>
  );
}

function SlimBars({ points }: { points: ChartPoint[] }) {
  const last = [...points].reverse().find((point) => point.book != null || point.mix != null || point.qqq != null);
  if (!last) return null;
  const rows = [
    { key: 'book', label: 'Book', value: last.book, colour: '#3dd68c' },
    { key: 'mix', label: '60/40', value: last.mix, colour: '#d5deea' },
    { key: 'qqq', label: 'QQQ', value: last.qqq, colour: '#7eb6ff' },
  ];
  const peak = Math.max(...rows.map((row) => Math.abs(row.value ?? 0)), 0.01);
  return (
    <div className="mt-2 space-y-1.5" aria-hidden>
      {rows.map((row) => {
        const value = row.value ?? 0;
        const width = `${Math.max(2, Math.min(100, (Math.abs(value) / peak) * 100))}%`;
        return (
          <div key={row.key} className="flex items-center gap-2">
            <span className="w-10 text-[11px] text-[#93a0b4]">{row.label}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1c2836]">
              <span className="block h-full rounded-full" style={{ width, background: row.colour }} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Fold({
  label,
  chip,
  children,
  id,
}: {
  label: string;
  chip?: string | null;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <details className="group" id={id}>
      <summary className="flex cursor-pointer list-none items-center gap-2 py-1.5 text-sm [&::-webkit-details-marker]:hidden">
        <span className="text-xs text-[#7ef0ff] group-open:hidden" aria-hidden>▸</span>
        <span className="hidden text-xs text-[#7ef0ff] group-open:inline" aria-hidden>▾</span>
        <span className="rounded-full border border-white/15 bg-[#121820] px-2.5 py-1 text-xs font-semibold text-[#f4f7fb]">{label}</span>
        {chip ? <span className="truncate text-xs text-[#93a0b4]">{chip}</span> : null}
      </summary>
      <div className="mb-2 ml-5 space-y-2 rounded-xl border border-white/10 bg-[#121820] px-3 py-3 text-sm leading-relaxed text-[#c5d0e0]">
        {children}
      </div>
    </details>
  );
}

function Scorecard({ card }: { card: ScorecardModel }) {
  return (
    <div>
      <p className="font-semibold text-[#f4f7fb]">{card.title}</p>
      <ul className="mt-2 space-y-2">
        {card.rows.map((row) => (
          <li key={`${row.action}-${row.horizon}`}>
            <p className="text-[#f4f7fb]">{row.action} · {row.horizon} · {row.hitRate}</p>
            <p className="text-xs">Versus SPY {row.extraSpy} · versus AAA.AX {row.extraAaa}</p>
            {row.caution ? <p className="text-xs text-[#fde68a]">{row.caution}</p> : null}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs">{card.footnote}</p>
    </div>
  );
}

function Filings({ card }: { card: FilingCardModel }) {
  return (
    <div data-druck-13f={card.lines.length > 0 ? 'ready' : 'empty'}>
      <p className="text-[#f4f7fb]">{card.headline}</p>
      {card.flags.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {card.flags.map((flag) => (
            <li key={flag} className="text-[#fde68a]" data-druck-13f-flag>{flag}</li>
          ))}
        </ul>
      ) : null}
      {card.lines.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {card.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {card.suggestions.length > 0 ? (
        <ul className="mt-2 space-y-1 text-[#f4f7fb]">
          {card.suggestions.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs">{card.footnote}</p>
    </div>
  );
}

function ShadowRules({ card }: { card: ShadowCardModel }) {
  return (
    <div data-druck-shadow={card.lines.length > 0 ? 'ready' : 'empty'}>
      <p className="text-[#f4f7fb]">{card.headline}</p>
      {card.lines.length > 0 ? (
        <ul className="mt-2 space-y-1 text-[#f4f7fb]">
          {card.lines.map((line) => (
            <li key={line.symbol}>{line.text}</li>
          ))}
        </ul>
      ) : null}
      {card.checks.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs">
          {card.checks.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 font-semibold text-[#f4f7fb]">{card.tableTitle}</p>
      {card.rows.length > 0 ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs text-[#93a0b4]">
              <tr>
                {['Window', 'Book', 'CAGR', 'Worst fall', 'Sharpe', 'Turnover'].map((heading) => (
                  <th key={heading} className="py-1 pr-3 font-medium">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {card.rows.map((row) => (
                <tr key={`${row.period}-${row.book}`} className="border-t border-white/10">
                  <td className="py-1.5 pr-3">{row.period}</td>
                  <td className="py-1.5 pr-3">{row.book}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{row.cagr}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{row.worst}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{row.sharpe}</td>
                  <td className="py-1.5 tabular-nums">{row.turnover}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-2">No backtest numbers are saved yet.</p>
      )}
      <p className="mt-2 text-[#f4f7fb]">{card.note}</p>
      <ul className="mt-2 space-y-1 text-xs">
        {card.caveats.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
