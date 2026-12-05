'use client';

import { EM, httpUrl, moneyText, shortDate } from '@/lib/ideas/format';
import type { Idea } from '@/lib/ideas/types';
import { sourceLines } from '@/lib/ideas/view';

export function SourcesList({ ideas }: { ideas: Idea[] | null }) {
  const lines = sourceLines(ideas);
  return (
    <section id="sources" aria-label="Sources" className="mt-5">
      <h2 className="text-lg font-semibold text-[#f4f6fb]">Sources</h2>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-[#c5cdd8]">
        Names cited on the estimates, the headlines, and the quotes in this snapshot.
      </p>
      {lines.length === 0 ? (
        <p className="mt-4 text-sm text-[#c5cdd8]">{EM}</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-white/[0.08]">
          <table className="w-full min-w-[760px] border-collapse text-left text-[13px] text-[#c5cdd8]">
            <thead className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9aa3b5]">
              <tr className="border-b border-white/10">
                {['Ticker', 'Kind', 'Name', 'Detail', 'Method', 'Date', 'Link'].map((label) => (
                  <th key={label} scope="col" className="px-3 py-2 font-semibold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const href = httpUrl(line.url);
                const detail = line.kind === 'Validation' ? moneyText(line.value, line.market, line.currency) : (line.detail ?? EM);
                return (
                  <tr key={line.key} className="border-b border-white/[0.08] align-top hover:bg-white/[0.03]">
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-[#f4f6fb]">{line.ticker ?? EM}</td>
                    <td className="whitespace-nowrap px-3 py-2">{line.kind}</td>
                    <td className="px-3 py-2">{line.name ?? EM}</td>
                    <td className="px-3 py-2 leading-5">{detail}</td>
                    <td className="px-3 py-2">{line.method ?? EM}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{shortDate(line.date)}</td>
                    <td className="px-3 py-2">
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#c4b8ff] underline decoration-white/20 underline-offset-2">
                          Source
                        </a>
                      ) : EM}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
