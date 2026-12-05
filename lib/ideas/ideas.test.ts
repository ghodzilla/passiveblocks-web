import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { gapPct, httpUrl, signedPct } from './format';
import { parseIdeasPayload, usesExampleFixture } from './parse';
import { summarize } from './summary';
import { treemap } from './treemap';
import { filterRows, ideaRows, rowDelay, sortRows } from './view';

function src(rel: string): string {
  return readFileSync(path.join(process.cwd(), rel), 'utf8');
}

describe('ideas payload', () => {
  const fixture = JSON.parse(src('fixtures/ideas.example.json')) as unknown;
  const payload = parseIdeasPayload(fixture);

  it('parses the example fixture as fictional DEMO tickers', () => {
    const raw = src('fixtures/ideas.example.json');
    assert.match(raw, /EXAMPLE/);
    assert.equal(raw.includes('postgres://'), false);
    assert.equal(payload.ideas?.length, 12);
    for (const idea of payload.ideas ?? []) {
      assert.match(idea.ticker ?? '', /^DEMO[0-9]+$/);
    }
    const urls = raw.match(/https?:\/\/[^"\s]+/g) ?? [];
    assert.ok(urls.length > 0);
    for (const url of urls) assert.match(url, /^https:\/\/example\.com\//);
    assert.equal(payload.meta?.mood, 'Amber');
    assert.equal(payload.ideas?.some((idea) => idea.price == null), true);
    assert.equal(payload.ideas?.find((idea) => idea.ticker === 'DEMO5')?.sparkline?.includes(null), true);
  });

  it('drops bad enums and numeric strings instead of inventing values', () => {
    const parsed = parseIdeasPayload({
      meta: { mood: 'Blue', confidence: '62', checks: [{ name: 'Trend', score: 10, note: 'n' }] },
      ideas: [
        { ticker: 'DEMO9', weight: '12', market: 'LSE', action: 'Buy', verdict: 'Cheap' },
        'skip',
      ],
    });
    assert.equal(parsed.meta?.mood, null);
    assert.equal(parsed.meta?.confidence, null);
    assert.equal(parsed.meta?.checks?.[0]?.score, 10);
    assert.equal(parsed.ideas?.length, 1);
    assert.equal(parsed.ideas?.[0]?.weight, null);
    assert.equal(parsed.ideas?.[0]?.market, null);
    assert.equal(parsed.ideas?.[0]?.action, null);
    assert.equal(parseIdeasPayload(null).ideas?.length, 0);
    assert.deepEqual(parseIdeasPayload('{"meta":{"mood":"Green"},"ideas":[]}').meta?.mood, 'Green');
  });

  it('summarises the example book from the stated split', () => {
    const summary = summarize(payload);
    assert.equal(summary.count, 12);
    assert.equal(summary.actionPct['Buy now'], 36);
    assert.equal(summary.actionPct['Buy on dip'], 31);
    assert.equal(summary.actionPct.Watch, 33);
    assert.equal(summary.us, 8);
    assert.equal(summary.asx, 4);
    assert.equal(summary.under, 4);
    assert.equal(summary.over, 2);
    assert.equal(summary.divergence, 2);
    assert.deepEqual(summary.themes.map((theme) => [theme.theme, theme.weight]), [
      ['AI', 33],
      ['Growth', 24],
      ['Credit', 22],
      ['Policy', 21],
    ]);
  });
});

describe('ideas formatting and filters', () => {
  it('computes the gap and rejects unsafe links', () => {
    assert.equal(gapPct(40, 50), 25);
    assert.equal(gapPct(0, 10), null);
    assert.equal(gapPct(null, 10), null);
    assert.equal(signedPct(12.5), '+12.5%');
    assert.equal(signedPct(-2), '−2.0%');
    assert.equal(signedPct(null), '—');
    assert.equal(httpUrl('javascript:alert(1)'), null);
    assert.equal(httpUrl('https://example.com/a'), 'https://example.com/a');
    assert.equal(httpUrl('not a url'), null);
    assert.equal(usesExampleFixture(null), true);
    assert.equal(usesExampleFixture('  '), true);
    assert.equal(usesExampleFixture('postgres://local/regime'), false);
  });

  it('sorts nulls last and filters together', () => {
    const rows = ideaRows([
      { ticker: 'DEMO2', name: 'B', market: 'ASX', theme: 'AI', action: 'Watch', weight: null, price: 1, sparkline: null, conviction: null, macro_fit: null, thesis: null, quotes: null, self_promotion: null, financials: null, news: null, valuation: null, validation: null },
      { ticker: 'DEMO1', name: 'A', market: 'US', theme: 'Growth', action: 'Buy now', weight: 5, price: null, sparkline: null, conviction: 10, macro_fit: null, thesis: null, quotes: null, self_promotion: null, financials: null, news: null, valuation: { intrinsic_value: null, dcf_value: null, crosscheck_value: null, method: null, growth_rate: null, discount_rate: null, terminal_growth: null, margin_trend: null, verdict: 'Under', reason: null }, validation: null },
    ]);
    const byWeight = sortRows(rows, 'weight', 'asc').map((row) => row.idea.ticker);
    assert.deepEqual(byWeight, ['DEMO1', 'DEMO2']);
    const filtered = filterRows(rows, { action: 'Buy now', market: 'US', theme: 'All', verdict: 'Under' });
    assert.deepEqual(filtered.map((row) => row.idea.ticker), ['DEMO1']);
    assert.equal(rowDelay(0, 12), 0);
    assert.ok(rowDelay(11, 12) <= 420);
    assert.ok(rowDelay(49, 50) <= 420);
  });

  it('covers the treemap without overlap or leftover area', () => {
    const rects = treemap([{ id: 'a', value: 50 }, { id: 'b', value: 50 }], 100, 80);
    assert.equal(rects.length, 2);
    const area = rects.reduce((sum, rect) => sum + rect.w * rect.h, 0);
    assert.ok(Math.abs(area - 8000) < 1e-6);
    assert.equal(treemap([], 10, 10).length, 0);
  });
});

describe('ideas page stays private', () => {
  it('uses the regime owner guard and does not ship the book in a public page', () => {
    const page = src('app/private/ideas/page.tsx');
    const load = src('lib/ideas/load.ts');
    const migration = src('db/regime/008_ideas_snapshot.sql');
    assert.match(page, /enforceRegimePage\('\/private\/ideas'\)/);
    assert.equal(page.includes('supabase'), false);
    assert.match(load, /ideas_snapshot/);
    assert.match(load, /openRegimeSql/);
    assert.match(load, /usesExampleFixture/);
    assert.match(migration, /CREATE TABLE IF NOT EXISTS ideas_snapshot/);
    assert.match(migration, /payload jsonb NOT NULL/i);
    assert.equal(src('app/page.tsx').includes('/private/ideas'), false);
    assert.equal(src('app/sitemap.ts').includes('/private/ideas'), false);
    assert.equal(src('components/os/OsShell.tsx').includes('/private/ideas'), false);
  });
});
