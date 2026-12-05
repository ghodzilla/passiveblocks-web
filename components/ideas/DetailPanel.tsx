'use client';

import type { ReactNode } from 'react';
import type { Idea, Verdict } from '@/lib/ideas/types';
import {
  EM,
  assumptionsText,
  divergenceFlagged,
  gapPct,
  gapWords,
  httpUrl,
  millionsText,
  moneyText,
  shortDate,
  signedPct,
} from '@/lib/ideas/format';
import { MarginLines, PctFigure, RangeTrack, ValueGauge, YearBars } from './charts';

const VERDICT_CLASS: Record<Verdict, string> = {
  Under: 'border-[#7dcea0]/30 bg-[#7dcea0]/10 text-[#8fd4a8]',
  Fair: 'border-white/15 bg-white/5 text-[#c5cdd8]',
  Over: 'border-[#f0a3a8]/30 bg-[#f0a3a8]/10 text-[#f0a3a8]',
  Mixed: 'border-[#e4c27a]/30 bg-[#e4c27a]/10 text-[#e4c27a]',
  'Not enough data': 'border-white/10 bg-white/[0.04] text-[#b7c0ce]',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9aa3b5]">{title}</h4>
      <div className="mt-2">{children}</div>
    </section>
  );
}

export function DetailPanel({ idea, onClose }: { idea: Idea; onClose: () => void }) {
  const market = idea.market;
  const valuation = idea.valuation;
  const validation = idea.validation;
  const gap = gapPct(idea.price, valuation?.intrinsic_value);
  const financials = idea.financials;
  const news = idea.news ?? [];
  const quotes = idea.quotes ?? [];
  const sources = validation?.sources ?? [];
  const listed = (value: number | null | undefined) => moneyText(value, market, idea.price_currency);
  const reported = financials?.reported_currency ?? idea.price_currency;
  const model = valuation?.model_confidence ?? null;
  const publishedGap = validation?.divergence_pct ?? null;

  return (
    <div className="border-b border-white/[0.08] bg-[#0c0d14] px-4 py-4 text-[#c5cdd8]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-base font-semibold text-[#f4f6fb]">
            {idea.ticker ?? EM}
            <span className="ml-2 font-normal text-[#c5cdd8]">{idea.name ?? EM}</span>
          </p>
          <p className="mt-1 text-[13px]">
            Macro fit {idea.macro_fit ?? EM}
            {idea.conviction == null ? null : <span className="ml-3 tabular-nums">Conviction {Math.round(idea.conviction)}</span>}
            {model ? (
              <span className={`ml-3 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${
                model.toLowerCase() === 'high'
                  ? 'border-[#7dcea0]/30 bg-[#7dcea0]/10 text-[#8fd4a8]'
                  : model.toLowerCase() === 'medium'
                    ? 'border-[#e4c27a]/30 bg-[#e4c27a]/10 text-[#e4c27a]'
                    : model.toLowerCase() === 'low'
                      ? 'border-[#f0a3a8]/30 bg-[#f0a3a8]/10 text-[#f0a3a8]'
                      : 'border-white/10 bg-white/[0.04] text-[#b7c0ce]'
              }`}
              >
                Model {model}
              </span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-xs text-[#c5cdd8] hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8b7cf6]"
        >
          Close
        </button>
      </div>

      {idea.self_promotion ? (
        <p className="mt-3 rounded-lg border border-[#e4c27a]/30 bg-[#e4c27a]/10 px-3 py-2 text-sm text-[#e4c27a]">
          Marked as self-promotion.
        </p>
      ) : null}

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <Section title="Financials">
          {financials ? (
            <div className="space-y-4">
              <div>
                <p className="mb-1 text-[12px] text-[#b7c0ce]">Revenue</p>
                <YearBars years={financials.years} values={financials.revenue} market={market} currency={reported} />
              </div>
              <div>
                <p className="mb-1 text-[12px] text-[#b7c0ce]">Margins</p>
                <MarginLines financials={financials} />
              </div>
              <ul className="grid grid-cols-3 gap-2 text-[13px]">
                <li>Debt <span className="mt-0.5 block text-[#f4f6fb]">{millionsText(financials.debt, market, reported)}</span></li>
                <li>Net cash <span className="mt-0.5 block text-[#f4f6fb]">{millionsText(financials.net_cash, market, reported)}</span></li>
                <li>Growth <span className="mt-0.5 block text-[#f4f6fb]"><PctFigure value={financials.growth_yoy} /></span></li>
              </ul>
            </div>
          ) : <p className="text-sm">{EM}</p>}
        </Section>

        <Section title="News">
          {news.length === 0 ? <p className="text-sm">{EM}</p> : (
            <ul className="space-y-3">
              {news.map((item, index) => {
                const href = httpUrl(item.url);
                return (
                  <li key={`${item.url ?? 'news'}-${index}`}>
                    <p className="text-[11px] text-[#b7c0ce]">{shortDate(item.date)} · {item.source ?? EM}</p>
                    {href && item.headline ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm text-[#c4b8ff] underline decoration-white/20 underline-offset-2 hover:decoration-[#c4b8ff]">
                        {item.headline}
                      </a>
                    ) : (
                      <p className="text-sm text-[#f4f6fb]">{item.headline ?? EM}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section title="Estimate">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {valuation?.verdict ? (
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${VERDICT_CLASS[valuation.verdict]}`}>
                {valuation.verdict}
              </span>
            ) : <span>{EM}</span>}
            <span className="text-[13px]">{gapWords(gap)}</span>
          </div>
          <ValueGauge
            price={idea.price}
            intrinsic={valuation?.intrinsic_value ?? null}
            money={listed}
          />
          <p className="mt-3 text-sm leading-6">{assumptionsText(valuation, market)}</p>
          <p className="mt-2 text-sm leading-6 text-[#f4f6fb]">{valuation?.reason ?? EM}</p>
        </Section>

        <Section title="Outside range">
          <RangeTrack
            min={validation?.range_min ?? null}
            max={validation?.range_max ?? null}
            median={validation?.median ?? null}
            mine={valuation?.intrinsic_value ?? null}
            price={idea.price}
            money={listed}
          />
          <p className="mt-3 text-sm">
            {publishedGap == null
              ? null
              : (
                <span className={divergenceFlagged(publishedGap) ? 'text-[#f0a3a8]' : undefined}>
                  Published-value gap {signedPct(publishedGap)}
                  {divergenceFlagged(publishedGap) ? '. Absolute gap is above 20%.' : '.'}
                </span>
              )}
            {publishedGap == null && validation?.divergence_flag == null ? EM : null}
          </p>
          {validation?.divergence_flag == null ? null : (
            <p className="mt-1 text-sm">
              {validation.divergence_flag ? 'Marked as diverging.' : 'Not marked as diverging.'}
            </p>
          )}
          {sources.length === 0 ? <p className="mt-2 text-sm">{EM}</p> : (
            <ul className="mt-3 space-y-2 text-[13px] leading-5">
              {sources.map((source, index) => {
                const href = httpUrl(source.url);
                return (
                  <li key={`${source.name ?? 'source'}-${index}`}>
                    <span className="text-[#f4f6fb]">{source.name ?? EM}</span>
                    {' '}
                    <span className="tabular-nums">{listed(source.value)}</span>
                    {source.method ? <span> · {source.method}</span> : null}
                    {source.date ? <span> · {shortDate(source.date)}</span> : null}
                    {href ? (
                      <>
                        {' · '}
                        <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#c4b8ff] underline decoration-white/20 underline-offset-2">
                          Source
                        </a>
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <div className="lg:col-span-2">
          <Section title="Thesis">
            <p className="max-w-3xl text-sm leading-6 text-[#f4f6fb]">{idea.thesis ?? EM}</p>
            {quotes.length === 0 ? <p className="mt-3 text-sm">{EM}</p> : (
              <ul className="mt-4 space-y-3">
                {quotes.map((quote, index) => {
                  const href = httpUrl(quote.source_url);
                  return (
                    <li key={`${quote.date ?? 'quote'}-${index}`} className="border-l border-white/15 pl-3">
                      <blockquote className="text-sm leading-6 text-[#f4f6fb]">{quote.text ?? EM}</blockquote>
                      <p className="mt-1 text-[12px] text-[#b7c0ce]">
                        {quote.who ?? EM} · {shortDate(quote.date)}
                        {href ? (
                          <>
                            {' · '}
                            <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#c4b8ff] underline decoration-white/20 underline-offset-2">
                              Source
                            </a>
                          </>
                        ) : null}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
