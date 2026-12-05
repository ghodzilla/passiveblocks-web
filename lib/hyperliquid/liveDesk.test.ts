import assert from 'node:assert/strict';
import test from 'node:test';
import { equitySeries } from './marks';
import {
  EQUITY_SERIES_SQL,
  OPEN_POSITIONS_SQL,
  coinSize,
  dailyChangePct,
  deskFromParts,
  downsampleEquityHourly,
  gatedPnl,
  shrunkEdge,
} from './liveDesk';

test('no equity rows means there is no live desk', () => {
  assert.equal(deskFromParts({ equityCount: 0 }), null);
});

test('a live row stays labelled simulation and not validated', () => {
  const desk = deskFromParts({
    equityCount: 4,
    latestEquity: 1000,
    strategies: [
      {
        name: 'tsmom_4h',
        asset_class: 'crypto',
        status: 'shadow',
        weight: 1,
        n: 0,
        mean_r: 0,
        shrunk_edge: 0,
        lcb: 0,
        calibration_slope: null,
        win_rate: null,
        pnl_usdc: 0,
      },
    ],
  });
  assert.ok(desk);
  assert.equal(desk.feed, 'live');
  assert.match(desk.headline, /SIMULATION/);
  assert.match(desk.headline, /NOT VALIDATED/);
  assert.equal(desk.status.validated, false);
  assert.equal(desk.status.mode, 'SIMULATION');
  assert.equal(desk.banner, undefined);
});

test('open trades are the gated book and are not capped at 20 rows', () => {
  const sql = OPEN_POSITIONS_SQL.replace(/\s+/g, ' ');
  assert.match(sql, /exit_px IS NULL/);
  assert.match(sql, /book = 'gated'/);
  assert.doesNotMatch(sql, /LIMIT 20/);
  assert.doesNotMatch(sql, /ORDER BY sh\.id DESC LIMIT/);
});

test('the equity series is the full book in hourly buckets from the first tick', () => {
  const sql = EQUITY_SERIES_SQL.replace(/\s+/g, ' ');
  assert.match(sql, /date_trunc\('hour'/);
  assert.match(sql, /hl\.hl_equity/);
  assert.doesNotMatch(sql, /LIMIT 300/);
  assert.match(sql, /first_tick/);
  const start = '2026-11-28T00:05:00.000Z';
  const laterSameHour = '2026-11-28T00:50:00.000Z';
  const nextHour = '2026-11-28T01:10:00.000Z';
  const afterGap = '2026-11-28T04:15:00.000Z';
  const series = downsampleEquityHourly([
    { t: laterSameHour, equity: 990 },
    { t: start, equity: 1000 },
    { t: nextHour, equity: 988 },
    { t: afterGap, equity: 982.04 },
  ]);
  assert.deepEqual(series.map((point) => point.equity), [1000, 990, 988, 982.04]);
  assert.equal(series[0].t, new Date(start).toISOString());
  assert.equal(series.at(-1)?.equity, 982.04);
  const again = downsampleEquityHourly(series);
  assert.deepEqual(again, series);
  assert.equal(downsampleEquityHourly([]).length, 0);
  assert.ok(!series.some((point, index) => index > 0 && point.t === null));
});

test('a pruned mid tape does not cut equity that starts before it', () => {
  const firstEquity = '2026-11-28T10:31:00.000Z';
  const sameHour = '2026-11-28T10:50:00.000Z';
  const nextDay = '2026-11-29T10:31:00.000Z';
  const midStart = Date.parse('2026-11-30T19:59:00.000Z');
  const prices = Array.from({ length: 200 }, (_, index) => ({
    market: 'BTC',
    at: new Date(midStart + index * 60 * 60 * 1000).toISOString(),
    mid: 90,
  }));
  const series = equitySeries({
    start: 1000,
    fills: [
      { t: firstEquity, equity: 1000 },
      { t: sameHour, equity: 1000 },
      { t: nextDay, equity: 1000 },
    ],
    positions: [{ market: 'BTC', side: 'short', entry: 100, size: 1, opened: firstEquity }],
    prices,
  });
  assert.equal(series.points[0].t, Date.parse(firstEquity));
  assert.equal(series.points[0].equity, 1000);
  const before = series.points.filter((point) => point.t < midStart);
  assert.ok(before.length >= 2);
  assert.ok(before.every((point) => point.equity === 1000));
  const marked = series.points.find((point) => point.t === midStart);
  assert.ok(marked);
  assert.equal(marked.equity, 1010);
});

test('the chart does not draw the 1000 start across the gap before the first stored tick', () => {
  const cliff = equitySeries({
    start: 1000,
    fills: [{ t: '2026-12-04T00:00:00Z', equity: 982.04 }],
    positions: [],
    prices: [
      { market: 'BTC', at: '2026-11-28T00:00:00Z', mid: 100 },
      { market: 'BTC', at: '2026-12-04T00:00:00Z', mid: 100 },
    ],
  });
  assert.ok(cliff.points.length >= 1);
  assert.equal(cliff.points[0].equity, 982.04);
  assert.ok(cliff.points.every((point) => point.equity !== 1000));
});

test('a short gated close uses the sign, the fee and the coin size', () => {
  assert.equal(gatedPnl('short', 100, 110, 2, 0.189, 0), -20.189);
  assert.equal(gatedPnl('long', 100, 110, 2, 0, 0), 20);
  assert.equal(gatedPnl('flat', 100, 110, 2, 0, 0), 0);
  assert.equal(gatedPnl('short', 100, 90, 0, 1, 0), 0);
  assert.ok(Math.abs(coinSize(100, 0, 0.09) - 2) < 1e-9);
  assert.equal(coinSize(100, 1.5, 0.09), 1.5);
  const ranked = shrunkEdge(1, 10, 0);
  assert.ok(ranked.edge > 0 && ranked.edge < 1);
  assert.deepEqual(shrunkEdge(1, 0, 1), { edge: 0, lcb: 0 });
  assert.ok(Math.abs(dailyChangePct(982.04, 1000) - -0.01796) < 1e-9);
  assert.equal(dailyChangePct(982.04, null), 0);
  assert.equal(dailyChangePct(982.04, 0), 0);
});
