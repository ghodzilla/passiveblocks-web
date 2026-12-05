import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RegimeSignals, buyingSentence, checkLine, confidencePercent, confidenceWord } from '../../../components/regime/RegimeSignals';
import { threeMonthsBefore } from '../druck';
import { netLiquidityMillions, trailingChange } from '../series';
import { observationsFromRefresh } from './fromStore';
import { combine } from './combine';
import { evaluateRegime } from './evaluate';
import fixtures from './fixtures.json';
import { creditSignal, liquiditySignal, threeCalendarMonthsBefore, trendSignal } from './signals';
import type { Observation, SignalResult } from './types';

interface Scenario {
  id: string;
  decisionDate: string;
  observations: Observation[];
}

const scenarios = fixtures.scenarios as Scenario[];

function scenario(id: string): Scenario {
  const found = scenarios.find((row) => row.id === id);
  if (!found) throw new Error(`missing fixture ${id}`);
  return found;
}

function points(observations: readonly Observation[], seriesId: string): { date: string; value: number }[] {
  const byDate = new Map<string, number>();
  const rows = observations.filter((row) => row.seriesId === seriesId).slice().sort((a, b) => (a.observationDate < b.observationDate ? -1 : 1));
  for (const row of rows) byDate.set(row.observationDate, row.value);
  return Array.from(byDate.entries()).map(([date, value]) => ({ date, value }));
}

/**
 * Hand z-score of the 13-observation change in net liquidity.
 * Net = WALCL − WTREGEN − RRPONTSYD×1000.
 * Sample standard deviation uses n − 1. The published score is capped at ±3.
 */
function handLiquidity(observations: readonly Observation[]): { raw: number; clamped: number; asOf: string; count: number } {
  const net = netLiquidityMillions(points(observations, 'WALCL'), points(observations, 'WTREGEN'), points(observations, 'RRPONTSYD'));
  const changes = trailingChange(net, 13).map((point) => point.value);
  const window = changes.slice(-156);
  const center = window.reduce((sum, value) => sum + value, 0) / window.length;
  let acc = 0;
  for (const value of window) acc += (value - center) ** 2;
  const sd = Math.sqrt(acc / (window.length - 1));
  const raw = sd < 1e-12 ? 0 : (window[window.length - 1] - center) / sd;
  return {
    raw,
    clamped: Math.min(3, Math.max(-3, raw)),
    asOf: trailingChange(net, 13).at(-1)?.date ?? '',
    count: window.length,
  };
}

function handAverage(observations: readonly Observation[]): { price: number; average: number; date: string } {
  const closes = points(observations, 'SPY').slice(-200);
  const average = closes.reduce((sum, point) => sum + point.value, 0) / closes.length;
  const last = closes[closes.length - 1];
  return { price: last.value, average, date: last.date };
}

function signal(result: { signals: SignalResult[] }, id: SignalResult['id']): SignalResult {
  const found = result.signals.find((row) => row.id === id);
  if (!found) throw new Error(id);
  return found;
}

describe('regime signal engine', () => {
  it('keeps the three-month shift identical to the live book', () => {
    for (const date of ['2008-10-31', '2020-03-23', '2017-06-30', '2022-10-14', '2015-10-07', '1997-06-06', '2008-05-06', '2024-03-31', '2024-05-31']) {
      assert.equal(threeCalendarMonthsBefore(date), threeMonthsBefore(date));
    }
  });

  it('does not read a clock, the environment, or the network', () => {
    const source = ['types.ts', 'signals.ts', 'combine.ts', 'evaluate.ts', 'fromStore.ts']
      .map((name) => readFileSync(`lib/regime/engine/${name}`, 'utf8'))
      .join('\n');
    assert.equal(source.includes('Date.now'), false);
    assert.equal(source.includes('process.env'), false);
    assert.equal(source.includes('fetch('), false);
  });

  it('late October 2008 is red: spreads and the S&P fail, the liquidity score is capped at +3', () => {
    // Hand calculation, revised FRED prints and Yahoo SPY adjusted close.
    // Liquidity week 2008-10-29. Raw z of the 13-week net-liquidity change is about +6.41, capped at +3.
    // +3 >= +0.10, so liquidity passes. That pass is the Fed balance sheet exploding, not a calm market.
    // Credit: BAMLH0A0HYM2 16.17 on 2008-10-31 versus 8.00 on 2008-07-31. 16.17 <= 8 is false.
    // SPY adjusted close 69.887 is below the mean of the previous 200 closes (about 91.52).
    // Two fails → red.
    const row = scenario('gfc-2008-10-31');
    const hand = handLiquidity(row.observations);
    const trend = handAverage(row.observations);
    const result = evaluateRegime(row.observations, row.decisionDate);
    assert.ok(hand.raw > 3);
    assert.equal(hand.count, 156);
    assert.equal(signal(result, 'liquidity').value, 3);
    assert.equal(signal(result, 'liquidity').value, hand.clamped);
    assert.equal(signal(result, 'liquidity').status, 'pass');
    assert.equal(signal(result, 'liquidity').asOf, '2008-10-29');
    assert.equal(signal(result, 'credit').value, 16.17);
    assert.equal(signal(result, 'credit').threshold, 8);
    assert.equal(signal(result, 'credit').status, 'fail');
    assert.equal(signal(result, 'trend').value, trend.price);
    assert.equal(signal(result, 'trend').threshold, trend.average);
    assert.equal(trend.price > trend.average, false);
    assert.equal(signal(result, 'trend').status, 'fail');
    assert.equal(result.status, 'red');
    assert.equal(result.asOf, result.signals.map((item) => item.oldestObservation).sort()[0]);
  });

  it('23 March 2020 is red: spreads at 10.87 versus 3.52, SPY far under its 200-day', () => {
    // Credit: 10.87 on 2020-03-23 versus 3.52 on 2019-12-23. 10.87 <= 3.52 is false.
    // Liquidity raw z is about +4.28, capped at +3, which passes +0.10.
    // SPY adjusted close 203.912 versus a 200-day mean of about 274.38. Below, so it fails.
    // Two fails → red.
    const row = scenario('covid-2020-03-23');
    const hand = handLiquidity(row.observations);
    const trend = handAverage(row.observations);
    const result = evaluateRegime(row.observations, row.decisionDate);
    assert.ok(hand.raw > 3);
    assert.equal(signal(result, 'liquidity').value, 3);
    assert.equal(signal(result, 'liquidity').status, 'pass');
    assert.equal(signal(result, 'liquidity').asOf, '2020-03-18');
    assert.equal(signal(result, 'credit').value, 10.87);
    assert.equal(signal(result, 'credit').threshold, 3.52);
    assert.equal(signal(result, 'credit').sources[1]?.observationDate, '2019-12-23');
    assert.equal(signal(result, 'credit').status, 'fail');
    assert.equal(signal(result, 'trend').threshold, trend.average);
    assert.equal(signal(result, 'trend').status, 'fail');
    assert.equal(result.status, 'red');
  });

  it('30 June 2017 is amber: the bull trend and spreads pass, liquidity does not', () => {
    // Liquidity z = (last 13-week change − mean) / sample stdev = −1.126962, which is under +0.10.
    // Credit: 3.77 on 2017-06-30 versus 3.85 on 2017-03-30. 3.77 <= 3.85, so it passes.
    // SPY adjusted close is above the 200-day mean, so the trend passes.
    // One fail → amber. A calm bull market is not automatically green.
    const row = scenario('calm-2017-06-30');
    const hand = handLiquidity(row.observations);
    const trend = handAverage(row.observations);
    const result = evaluateRegime(row.observations, row.decisionDate);
    assert.ok(Math.abs(hand.clamped - (-1.1269624897232486)) < 1e-9);
    assert.equal(signal(result, 'liquidity').value, hand.clamped);
    assert.equal(signal(result, 'liquidity').status, 'fail');
    assert.equal(signal(result, 'credit').value, 3.77);
    assert.equal(signal(result, 'credit').threshold, 3.85);
    assert.equal(signal(result, 'credit').status, 'pass');
    assert.equal(signal(result, 'credit').confidence, 0.199783);
    assert.equal(trend.price > trend.average, true);
    assert.equal(signal(result, 'trend').status, 'pass');
    assert.equal(result.status, 'amber');
    assert.equal(result.confidence, 0.199783);
  });

  it('14 October 2022 is red: liquidity and the S&P fail, the sourced spread does not', () => {
    // Liquidity z = −0.647828, under +0.10.
    // Credit uses the two prints that could be sourced: 5.15 on 2022-10-14 versus 5.53 on 2022-07-14.
    // 5.15 <= 5.53, so credit passes. Daily history for the volatility scale was not available, so margin stays 0.5.
    // SPY adjusted close 339.55 is below the 200-day mean of about 391.30.
    // Two fails → red.
    const row = scenario('bear-2022-10-14');
    const hand = handLiquidity(row.observations);
    const trend = handAverage(row.observations);
    const result = evaluateRegime(row.observations, row.decisionDate);
    assert.ok(Math.abs(hand.clamped - (-0.6478283588942049)) < 1e-9);
    assert.equal(signal(result, 'liquidity').status, 'fail');
    assert.equal(signal(result, 'liquidity').confidence, 0.747828);
    assert.equal(signal(result, 'credit').value, 5.15);
    assert.equal(signal(result, 'credit').threshold, 5.53);
    assert.equal(signal(result, 'credit').status, 'pass');
    assert.equal(signal(result, 'credit').confidence, 0.5);
    assert.match(signal(result, 'credit').confidenceReasons[2], /fewer than 20/);
    assert.equal(trend.price > trend.average, false);
    assert.equal(signal(result, 'trend').status, 'fail');
    assert.equal(result.status, 'red');
    assert.equal(result.confidence, 0.5);
  });

  it('sits just above the liquidity line on 7 October 2015', () => {
    // z = 0.100355. The line is +0.10. 0.100355 >= 0.10, so this is a pass.
    // Margin is |0.100355 − 0.10| = 0.000355, and that is the confidence.
    const row = scenario('boundary-liquidity');
    const hand = handLiquidity(row.observations);
    const result = liquiditySignal(row.observations, row.decisionDate);
    assert.ok(Math.abs(hand.raw - 0.10035549240320414) < 1e-9);
    assert.equal(result.status, 'pass');
    assert.equal(result.value, hand.clamped);
    assert.equal(result.confidence, 0.000355);
    assert.equal(evaluateRegime(row.observations, row.decisionDate).status, 'red');
  });

  it('treats an equal high-yield spread as a pass and an equal S&P close as a fail', () => {
    // 2.70 <= 2.70 is the credit rule. Distance from the line is 0, so confidence is 0, and the status is still a pass.
    const credit = scenario('boundary-credit');
    const spread = creditSignal(credit.observations, credit.decisionDate);
    assert.equal(spread.value, 2.7);
    assert.equal(spread.threshold, 2.7);
    assert.equal(spread.status, 'pass');
    assert.equal(spread.pass, true);
    assert.equal(spread.confidence, 0);
    const combined = evaluateRegime(credit.observations, credit.decisionDate);
    assert.equal(combined.status, 'unknown');
    assert.equal(signal(combined, 'liquidity').status, 'unknown');
    assert.equal(signal(combined, 'trend').status, 'unknown');

    // SPY on 2008-05-06 is 101.427368 versus a 200-day mean of 101.422183. Strictly above, so it passes.
    // Confidence is the distance divided by the sample standard deviation of those 200 closes.
    const trendRow = scenario('boundary-trend');
    const trend = handAverage(trendRow.observations);
    const trendResult = trendSignal(trendRow.observations, trendRow.decisionDate);
    assert.equal(trendResult.value, trend.price);
    assert.equal(trendResult.threshold, trend.average);
    assert.equal(trend.price > trend.average, true);
    assert.equal(trendResult.status, 'pass');
    assert.equal(trendResult.confidence, 0.001055);
    const flat: Observation[] = Array.from({ length: 200 }, (_, index) => ({
      seriesId: 'SPY',
      source: 'test',
      value: 100,
      observationDate: `2020-01-${String(index + 1).padStart(2, '0')}`.slice(0, 10),
      fetchedAt: '2020-08-01T00:00:00.000Z',
    }));
    // 200 identical closes. The last date is not a real calendar; rebuild 200 ISO dates.
    const day = new Date('2019-01-01T00:00:00Z');
    for (let i = 0; i < 200; i++) {
      flat[i].observationDate = day.toISOString().slice(0, 10);
      day.setUTCDate(day.getUTCDate() + 1);
    }
    const equal = trendSignal(flat, flat[flat.length - 1].observationDate);
    assert.equal(equal.value, 100);
    assert.equal(equal.threshold, 100);
    assert.equal(equal.status, 'fail');
    assert.equal(equal.pass, false);
  });

  it('refuses stale and missing inputs instead of passing them', () => {
    const empty = evaluateRegime([], '2020-03-23');
    assert.equal(empty.status, 'unknown');
    assert.equal(empty.signals.every((row) => row.pass === null), true);
    assert.equal(empty.confidence, 0);

    const gfc = scenario('gfc-2008-10-31');
    // Liquidity week is 2008-10-29. Age 10 is still used. Age 11 is unknown.
    const onTheLine = liquiditySignal(gfc.observations, '2008-11-08');
    assert.equal(onTheLine.status, 'pass');
    assert.equal(onTheLine.confidence, 0);
    const stale = liquiditySignal(gfc.observations, '2008-11-09');
    assert.equal(stale.status, 'unknown');
    assert.equal(stale.pass, null);

    const spread: Observation[] = [
      { seriesId: 'BAMLH0A0HYM2', source: 'FRED BAMLH0A0HYM2', value: 4, observationDate: '2024-01-01', fetchedAt: '2024-01-02T00:00:00.000Z' },
      { seriesId: 'BAMLH0A0HYM2', source: 'FRED BAMLH0A0HYM2', value: 3, observationDate: '2023-09-20', fetchedAt: '2024-01-02T00:00:00.000Z' },
    ];
    // Three months before 2024-01-11 is 2023-10-11. The September print is more than 10 days earlier.
    const gapped = creditSignal(spread, '2024-01-11');
    assert.equal(gapped.status, 'unknown');
    assert.match(gapped.confidenceReasons[0], /gap/);

    const short = trendSignal([
      { seriesId: 'SPY', source: 'Yahoo chart SPY', value: 100, observationDate: '2024-01-02', fetchedAt: '2024-01-03T00:00:00.000Z' },
    ], '2024-01-02');
    assert.equal(short.status, 'unknown');
    assert.match(short.confidenceReasons[0], /200/);

    const oneUnknown = combine([
      { ...signal(evaluateRegime(gfc.observations, gfc.decisionDate), 'liquidity'), status: 'unknown', pass: null, confidence: 0, confidenceReasons: ['forced unknown'] },
      signal(evaluateRegime(gfc.observations, gfc.decisionDate), 'credit'),
      signal(evaluateRegime(gfc.observations, gfc.decisionDate), 'trend'),
    ], gfc.decisionDate);
    assert.equal(oneUnknown.status, 'unknown');
    assert.notEqual(oneUnknown.status, 'red');
  });

  it('reads stored observations and does not invent Fed series from an older price book', () => {
    const stored = observationsFromRefresh({
      observations: [
        { seriesId: 'SPY', source: 'Yahoo chart SPY', value: 1, observationDate: '2024-01-02', fetchedAt: '2024-01-03T00:00:00.000Z' },
      ],
      book: { fetchedAt: '2024-01-03T00:00:00.000Z', gaps: [], series: [{ symbol: 'SPY', bars: [{ date: '2024-01-02', close: 999 }], asOf: '2024-01-02', source: 'yahoo', error: null }] },
    });
    assert.equal(stored.length, 1);
    assert.equal(stored[0].value, 1);
    const legacy = observationsFromRefresh({
      book: { fetchedAt: '2024-01-03T00:00:00.000Z', gaps: [], series: [{ symbol: 'SPY', bars: [{ date: '2024-01-02', close: 50 }], asOf: '2024-01-02', source: 'yahoo', error: null }] },
    });
    assert.equal(legacy[0]?.seriesId, 'SPY');
    assert.equal(legacy[0]?.value, 50);
    assert.equal(observationsFromRefresh({ observations: [] }).length, 0);
    assert.equal(observationsFromRefresh(null).length, 0);
  });

  it('renders the engine result in plain words, with series codes only under Sources', () => {
    assert.equal(confidenceWord(0), 'None');
    assert.equal(confidencePercent(0), '0%');
    assert.equal(confidenceWord(0.185588), 'Low');
    assert.equal(confidencePercent(0.185588), '19%');
    assert.equal(confidenceWord(0.5), 'Medium');
    assert.equal(confidencePercent(0.5), '50%');
    assert.equal(confidenceWord(0.666), 'Medium');
    assert.equal(confidenceWord(2 / 3), 'High');
    assert.equal(confidencePercent(0.747828), '75%');
    assert.equal(confidencePercent(0.000355), '<1%');
    assert.equal(buyingSentence('green'), 'This book may invest up to 100%.');
    assert.equal(buyingSentence('amber'), 'This book stops at 50% invested.');
    assert.equal(buyingSentence('red'), 'This book stops at 25% invested.');
    assert.equal(buyingSentence('unknown'), "Waiting for tonight's data refresh (12:15am AEDT).");

    const row = scenario('covid-2020-03-23');
    const regime = evaluateRegime(row.observations, row.decisionDate);
    const trend = signal(regime, 'trend');
    const price = trend.value!.toFixed(2);
    const average = trend.threshold!.toFixed(2);
    assert.equal(checkLine(signal(regime, 'liquidity'), regime.decisionDate), 'Fed liquidity · Pass · 3.00 is above the bar of 0.10 · data from 18 Mar');
    assert.equal(checkLine(signal(regime, 'credit'), regime.decisionDate), 'Junk-bond spreads · Fail · 10.87% is wider than 3.52% three months ago · data from 23 Mar');
    assert.equal(checkLine(trend, regime.decisionDate), `S&P 500 trend · Fail · ${price} is below its 200-day average of ${average} · data from 23 Mar`);

    const html = renderToStaticMarkup(createElement(RegimeSignals, { regime, note: null }));
    const [visible, sources = ''] = html.split('<details');
    assert.match(visible, /Market mood:/);
    assert.match(visible, />Red</);
    assert.match(visible, /This book stops at 25% invested\./);
    assert.match(visible, /Fed liquidity · Pass · 3\.00 is above the bar of 0\.10 · data from 18 Mar/);
    assert.match(visible, /Junk-bond spreads · Fail · 10\.87% is wider than 3\.52% three months ago · data from 23 Mar/);
    assert.match(visible, new RegExp(`S&amp;P 500 trend · Fail · ${price} is below its 200-day average of ${average} · data from 23 Mar`));
    assert.match(visible, /Confidence/);
    assert.match(visible, /High|Medium|Low/);
    assert.match(visible, /\d%|0%/);
    assert.equal(visible.includes('BAMLH0A0HYM2'), false);
    assert.equal(visible.includes('WALCL'), false);
    assert.equal(visible.includes('SPY'), false);
    assert.equal(visible.includes('sample standard deviation'), false);
    assert.match(sources, /Sources/);
    assert.match(sources, /US junk-bond spread \(BAMLH0A0HYM2\), 23 Mar 2020/);
    assert.match(sources, /US junk-bond spread \(BAMLH0A0HYM2\), 23 Dec 2019/);
    assert.match(sources, /S&amp;P 500 fund \(SPY\), 23 Mar 2020/);
    assert.match(sources, /Checked for 23 Mar 2020/);
    assert.equal(html.includes('SemiGauge'), false);
    assert.equal(/\d\.\d{6}/.test(html), false);

    const blank = renderToStaticMarkup(createElement(RegimeSignals, { regime: evaluateRegime([], '2020-03-23'), note: null }));
    assert.match(blank, /Not decided yet/);
    assert.match(blank, /Waiting for tonight(?:'|&#x27;)s data refresh \(12:15am AEDT\)/);
    assert.match(blank, /Fed liquidity · Waiting for data/);
    assert.match(blank, /Junk-bond spreads · Waiting for data/);
    assert.match(blank, /S&amp;P 500 trend · Waiting for data/);
    assert.match(blank, /None/);
    assert.match(blank, /0%/);
    assert.equal(blank.includes('WALCL is missing'), false);
    assert.equal(blank.includes('WALCL'), false);
    assert.equal(blank.includes('>pass<'), false);
    assert.equal(blank.includes('>fail<'), false);
  });

  it('keeps the fixture preview off production', () => {
    const page = readFileSync('app/dev/regime-preview/page.tsx', 'utf8');
    assert.match(page, /NODE_ENV === 'production'/);
    assert.match(page, /notFound\(\)/);
  });
});
