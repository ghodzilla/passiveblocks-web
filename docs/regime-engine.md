# Regime signal engine

The page at `/private/regime` renders one pure pipeline. Inputs are stored observations. Outputs are three signals and one colour. The page says that in plain words: a mood, a buying limit from the book caps, and one line per check. Series ids sit in a collapsed Sources section with their observation dates.

This is not the regime-v2 composite, and it is not a gauge. The composite, the paper book, and the themes still run inside the daily refresh. Their rules are unchanged. The page no longer draws them.

## What the page used to show

`app/private/regime/page.tsx` used to call `toDruckPanel` and `toControlRoom`, then `RegimeDashboard`. The colour on that board came from `classifyRead` in `lib/regime/druck.ts`. The pictures around it did not.

These were on the screen and are not engine output:

| What was on screen | Where it was produced | Why it is not a signal |
| --- | --- | --- |
| Gauge needle | `gaugeNeedle` in `lib/regime/controlRoom.ts` | A 0–1 position on a fixed scale. Liquidity uses ±0.40 around +0.10 (`LIQUIDITY_GAUGE_HALF`). Spreads use at least 1 point either side of the old level (`SPREAD_GAUGE_FLOOR`). The S&P uses ±10% of the 200-day (`TREND_GAUGE_HALF`). None of those scales is the pass rule. |
| Split arc, tick, donut | `SemiGauge` and the book card in `components/regime/RegimeDashboard.tsx` | Drawn in the component. The engine does not emit an arc or a needle. |
| "N of 3 checks pass" | `room.checks.filter` in the component | A count of the same three booleans. The booleans themselves come from the stored book checks. |
| Book value, invested, cash, cap label, gain versus cost | `toControlRoom` | Paper-book display. Not a regime signal. |
| Since-start book versus 60/40 versus QQQ | `walkSixtyForty` | Needs two filled weeks. The 60/40 line is SPY plus IEF, not the S&P index. |
| Holdings, thesis, sell-if, waiting chips, IBKR order card | `ControlRoomModel` | Orders are text for a person to type. Nothing is sent. |
| 13F, shadow, freshness, scorecard, retired books | folds in `RegimeDashboard` | Context. The shadow book is a different rule. See below. |
| Fallback pass flags | `checksFor` | If a stored check is missing, the component re-derives the boolean. Trend uses `price >= average`. The book uses `price > average`. Equality therefore passed on the gauge and fails in the book. |
| Sample red week | `lib/regime/previewFixture.ts` via `/dev/regime-preview` | Fixture data. The route calls `notFound()` unless `NODE_ENV !== 'production'` and `REGIME_FIXTURE_PREVIEW=1`. It cannot render in production. |
| Backtest sentences | `DRUCK_BACKTEST` in `lib/regime/druck.config.ts` | Hardcoded copy. Not a live observation. |

The dashboard component is still in the repo for that gated preview. The production page does not import it.

## Two different regimes

Do not mix these up.

**regime-v2** (`lib/regime/model.ts`, `lib/regime/classify.ts`, `RULES_VERSION` in `lib/regime/constants.ts`) is a weighted composite of six z-scores: liquidity, policy, credit, growth, positioning, and AI. Labels are risk-on, transitional, tightening, and crisis. `MODEL_BUDGET` gives risk-on a max gross of 1.5. That budget is not the paper book, and this page does not apply it. The paper book stays long-only and unleveraged.

**The live colour** is `classifyRead`. Three checks. Zero fails is green, one is amber, two or more is red. A missing input returns no colour. It is not stored as a fail, and it is not turned into red. The new `combine` keeps that rule.

`classifyReadV2` adds rates, the dollar, and a second liquidity check. Green is zero fails, amber is one or two, red is three or more. The comment on the function says the live book does not call it. It stays a shadow rule. It was not copied into the page.

## Inputs

The live colour uses three series groups. The refresh also fetches other series for the composite and the themes. Those others are listed so a reader can see they do not enter this pipeline.

| Series | Source | Used by this pipeline | Fetched | Stored before this change |
| --- | --- | --- | --- | --- |
| `WALCL` | FRED, Fed total assets, millions of USD, weekly | Liquidity | `fetchFredSeries` in `lib/regime/fred.ts`, from `FRED_OBSERVATION_START` (`2012-01-01`) | Only the latest freshness row and the computed liquidity z on the snapshot. The history was dropped. |
| `WTREGEN` | FRED, Treasury General Account, millions, weekly | Liquidity | same | same |
| `RRPONTSYD` | FRED, overnight reverse repo, billions of USD, daily | Liquidity. Multiplied by 1000 to get millions. | same | same |
| `BAMLH0A0HYM2` | FRED, ICE BofA US high-yield OAS, percent, daily | Credit | same | Latest freshness value only. Not the print from three months earlier. |
| `SPY` | Yahoo chart, adjusted close | Trend. This is the fund, not the index level. | `fetchYahooBars('SPY')` in `lib/regime/engine.ts` (the fetch module), default range 5 years | Price-book bars when SPY is in the book. Not a guaranteed 200 closes on every old row. |

Also fetched, and not inputs to this pipeline: `DGS2`, `DFEDTARU`, `DFF`, `T10Y2Y`, `USALOLITOAASTSAM`, `AUSLOLITOAASTSAM`, `IPG3344S`, `DFII10`, `DTWEXBGS`, CFTC positioning, RSP, SMH, AUDUSD, and the rest of the price book.

`fetchFredSeries` puts `FRED_API_KEY` on the request and does not copy it into errors. The key is not in this repo.

FRED's own note, confirmed by the file pulled on 4 Dec 2026, says that from April 2026 `BAMLH0A0HYM2` includes about three years of observations. The live graph file from that pull runs from 2023-12-05 to 2026-12-03. Older credit prints are not on that file. See "What could not be sourced".

The fetch is the latest revised print. `lib/regime/alfredAsOf.ts` can read an ALFRED vintage, and the research replay uses vintages. The live refresh does not. A historical test here is what the formula says about the revised series, not what the book would have printed that morning.

## Where a print is stored

No SQL migration. `regime_refresh` is still one row, `id = 1`, payload JSON. The next successful refresh adds `payload.observations[]`. Each element is `{ seriesId, source, value, observationDate, fetchedAt }`. `fetchedAt` is when that refresh pulled the value. It is not an ALFRED vintage.

`lib/regime/refreshRun.ts` builds that array from the WALCL, WTREGEN, RRPONTSYD, BAMLH0A0HYM2, and SPY series the refresh already fetched. A failed fetch keeps the previous array. Rows written before this field have no array. The page then shows unknown for liquidity and credit. If that older row has SPY bars on the price book, the trend can use those bars. It does not invent the Fed series from the stored z-score.

`regime_refresh_attempts` still stores health only. `regime_druck` still stores the paper-book snapshot. Neither was altered.

## Transforms and thresholds

The functions live in `lib/regime/engine/`. They take observations and a decision date. They do not read the clock, the environment, or the network. The page passes `snapshot.today` from the stored refresh as the decision date. It does not call `Date.now` inside the engine.

**Liquidity.** Net liquidity in millions is `WALCL − WTREGEN − RRPONTSYD × 1000`, on each WALCL week that has both of the other prints on or before it (`netLiquidityMillions`). The signal is the z-score of the change across 13 observations, not across 91 calendar days. The window is 156 changes, minimum 52, sample standard deviation with n − 1, current point included, result capped at ±3 (`zScoreSeries`). Pass when the score is at least `+0.10` (`DRUCK_LIQUIDITY_MIN`), with the book's existing tolerance of `1e-12`.

**Credit.** Latest `BAMLH0A0HYM2` on or before the decision, against the print on or before three calendar months earlier (`threeMonthsBefore`: 31 March goes to 31 December, 31 May goes to 28 or 29 February). Pass when `now <= then`, with the book's tolerance of `1e-9`. A print more than 10 days before the date it is standing in for is unknown.

**Trend.** Last 200 positive SPY adjusted closes on or before the decision. Pass only when the close is strictly above their mean. A close equal to the mean fails. Fewer than 200 closes is unknown.

**Stale.** The book refuses a liquidity score or a high-yield print older than 10 days (`STALE_AFTER_DAYS.daily`), and an SPY close more than 5 days before the decision (`seriesProblems` in `lib/regime/druck.ts`). Those cutoffs are kept. The macro model's 21-day weekly limit is not used for this colour. Age equal to the cutoff is still a result. One day past it is unknown.

**Colour.** `combine` counts fails. Zero is green, one is amber, two or more is red. Any unknown signal makes the colour unknown. Unknown is not counted as a fail, so two failing signals plus one missing series stay unknown rather than becoming red.

## Confidence

Confidence is the product of three factors, each from 0 to 1, rounded to 6 decimal places. There is no fitted weight.

1. **Freshness.** 1 when the print is inside its expected cadence: 7 days for the weekly liquidity score, 3 days for the daily spread and for SPY (a Friday close is still the latest close on Monday). It falls in a straight line to 0 at the stale cutoff above. Past the cutoff the signal is unknown, not a pass with confidence 0. On the cutoff itself the result stands and this factor is 0.
2. **Coverage.** Liquidity is the number of changes in the window divided by 156. Fewer than 52 is unknown. Credit is 1 when both prints sit inside the 10-day gap, otherwise unknown. Trend is 1 when all 200 closes exist, otherwise unknown. A short history is never a low-confidence pass.
3. **Margin.** Distance from the line, divided by a fixed scale, and capped at 1.
   - Liquidity is already a z-score, so the scale is 1. Margin is `|z − 0.10|`, capped at 1.
   - Credit is `|spread now − spread then|` divided by the sample standard deviation of three-month changes over up to 252 prints. Fewer than 20 such changes, or a flat history, uses 0.5 and the reason says so.
   - Trend is `|close − average|` divided by the sample standard deviation of the 200 closes. A flat window uses 0.5 and the reason says so.

A signal that is unknown has confidence 0 and `pass: null`. The regime confidence is the lowest of the three signal confidences. The regime `asOf` is the oldest observation date that entered any signal. Each signal's own `asOf` is the date of its latest print.

Sitting on the line is a real result with margin 0. An equal spread passes (`<=`) with confidence 0. An equal SPY close fails (`>`) .

## Inconsistencies that were not silently changed

- The page colour is the three-check book rule. The regime-v2 composite and `classifyReadV2` are different rules and stay off this page.
- In late October 2008 and on 23 March 2020 the liquidity z-score is capped at +3 and passes, because the Fed balance sheet jumped. The colour is still red because credit and the trend fail. A liquidity pass is not a calm market.
- 30 June 2017 was a calm bull market and the colour is amber, not green. The liquidity z-score was −1.127, under +0.10. Spreads and the trend passed.
- 14 October 2022 is red because liquidity and the trend fail. The two sourced spread prints pass: 5.15 was tighter than 5.53 three months earlier.
- The book uses a 10-day limit on a weekly liquidity score. The composite uses 21 days for weekly series. The signal engine follows the book.
- "13 weeks" means 13 observations.
- The old gauge fallback treats SPY equal to its average as a pass. The book and this engine treat it as a fail.
- Gauge scales are not thresholds.
- `MODEL_BUDGET` max gross of 1.5 is not a paper-book cap. The book caps remain 100% / 50% / 25% and are not applied by this page.
- Missing data is unknown, matching the book's "no colour, no new buys". It is not rewritten as red.

## Historical cases

Fixtures are in `lib/regime/engine/fixtures.json`. Each observation has its series id and observation date. The tests in `lib/regime/engine/engine.test.ts` recompute the z-score, the two spread prints, and the 200-close mean from those rows.

| Case | Decision | Liquidity | Credit | Trend | Colour |
| --- | --- | --- | --- | --- | --- |
| GFC | 2008-10-31 | Pass. Score +3.0000 (raw z about +6.41, capped). Week 2008-10-29. | Fail. 16.17 versus 8.00 on 2008-07-31. | Fail. SPY 69.89 versus a 200-day mean of about 91.52. | Red. Confidence 1. |
| Covid | 2020-03-23 | Pass. Score +3.0000 (raw z about +4.28, capped). Week 2020-03-18. | Fail. 10.87 versus 3.52 on 2019-12-23. | Fail. SPY 203.91 versus a 200-day mean of about 274.38. | Red. Confidence 1. |
| Calm bull | 2017-06-30 | Fail. −1.1270. Week 2017-06-28. | Pass. 3.77 versus 3.85 on 2017-03-30. Confidence 0.199783, because the move is small next to the historical variation. | Pass. SPY 209.63 above a mean of about 196.95. | Amber. Confidence 0.199783, the credit signal. |
| Bear | 2022-10-14 | Fail. −0.6478. Confidence 0.747828, which is the distance from +0.10. Week 2022-10-12. | Pass. 5.15 versus 5.53 on 2022-07-14. Confidence 0.50 because the daily history needed to scale the move was not available. | Fail. SPY 339.55 versus a mean of about 391.30. | Red. Confidence 0.50. |
| Liquidity line | 2015-10-07 | Pass. z = 0.100355, which is above +0.10 by 0.000355. Confidence is that distance. | Fail on the revised prints for that day. | Fail. | Red, because the other two fail. The liquidity signal itself is the boundary. |
| Credit line | 1997-06-06 | Unknown. WALCL starts in 2002. | Pass. 2.70 versus 2.70. Confidence 0, because the distance is 0. | Unknown. SPY history used here starts in 2007. | Unknown. One missing signal blocks the colour. |
| Trend line | 2008-05-06 | Fail on that day's revised score. | Pass. 6.70 versus 7.09. | Pass. SPY 101.427368 versus a mean of 101.422183. Confidence 0.001055. | Amber. The trend confidence is the lowest. |

Separate tests, not historical dates: a liquidity week exactly 10 days old is still a pass and its freshness factor is 0. One day older is unknown. A high-yield gap wider than 10 days around the three-month date is unknown. Fewer than 200 SPY closes is unknown. An empty input list is unknown on every signal, and `pass` is null. One unknown signal keeps the colour unknown even when the other two would have been red. Two hundred identical SPY closes fail, because the close is not strictly above the mean.

## What could not be sourced

Pulled on 4 Dec 2026:

- `WALCL`, `WTREGEN`, and `RRPONTSYD` came from `https://fred.stlouisfed.org/graph/fredgraph.csv?id=SERIES`. Those files include 2002 onward (RRP from 2003). Many early RRP rows are blank. The formula skips a week only when no earlier print exists.
- SPY adjusted closes came from the Yahoo chart, 2007-01-03 through 2025-12-03. The request window ended in December 2025. That covers every trend case above.
- The live `BAMLH0A0HYM2` graph file contains only 2023-12-05 through 2026-12-03. FRED says that from April 2026 the public series keeps about three years.
- Older high-yield prints came from `https://github.com/csaladenes/eco-archive/blob/main/BAMLH0A0HYM2.csv` (through 2021-03-19). That file matches Equibles on 2020-01-02 (3.56), 2020-03-23 (10.87), and 2021-03-19 (3.67). Equibles matches the live FRED file on 2024-06-03 (3.17), 2025-12-03 (2.89), and 2026-12-02 (3.48). The 2008 and 2017 prints, and 3.52 on 2019-12-23, are in the archive and not in the live file. Equibles does not publish 2019-12-23.
- 14 October 2022 and 14 July 2022 were read from `https://equibles.com/economicdata/bamlh0a0hym2/2022-10-14` (5.15) and `.../2022-07-14` (5.53). The days between the archive's end (2021-03-19) and the live file's start (2023-12-05) were not pulled one by one, so the October 2022 credit signal does not have a volatility scale. Its confidence stays at 0.5 for that reason. The pass/fail uses the two sourced prints only.
- No ALFRED vintage was available from this host (the vintage URL returned no bytes). These cases are revised history.
- Production Neon was not read and was not written. Until the next refresh, a stored row has no `observations` array, and the page says so.

## How to trace a number

Worked example: the credit value **10.87** on the 23 March 2020 case. The same fields are what the table renders.

1. The line reads “Junk-bond spreads · Fail · 10.87% is wider than 3.52% three months ago · data from 23 Mar”. The 10.87 is `signal.value` from `creditSignal`. The 3.52 is that signal’s threshold, the print from three months earlier. Open Sources for `BAMLH0A0HYM2` on 23 Mar 2020 and 23 Dec 2019.
2. Those two dates are the observations that entered the comparison. 10.87 is the print on 2020-03-23. 3.52 is the print on 2019-12-23, which is three calendar months before 2020-03-23. 10.87 is greater than 3.52, so the signal fails.
3. On a refresh written after this change, the same objects are elements of the Neon row `regime_refresh` where `id = 1`, inside `payload.observations`, with `seriesId` `BAMLH0A0HYM2`. `fetchedAt` on each element is the pull time. There is still one row. There is no new table.
4. `fetchLiveRefresh` copies them from `fetchFredSeries('BAMLH0A0HYM2')`, which requests `https://api.stlouisfed.org/fred/series/observations?series_id=BAMLH0A0HYM2`. The public series page is `https://fred.stlouisfed.org/series/BAMLH0A0HYM2`.
5. The live graph no longer returns 23 March 2020. The 10.87 in the fixture was the eco-archive value, and Equibles publishes the same 10.87 for that date. A refresh run today stores only the three years FRED still serves. The pipeline is the same either way: the page does not substitute a sample when the print is absent. It shows unknown.

## Operations

The page is owner-only. It is not linked from the public nav. Sign-in, the session cookie, and the cron are unchanged.

Do not commit secrets. `FRED_API_KEY`, `REGIME_DATABASE_URL`, `REGIME_PASSWORD_HASH`, `REGIME_SESSION_SECRET`, and `CRON_SECRET` stay in the host environment. The database URL is the pooled Neon string. The app does not run the SQL in `db/regime/`. No migration is required for the observations array.

Without `REGIME_DATABASE_URL`, or if Neon cannot be read, the page says so and every signal is unknown. It does not fetch FRED during the page render, and it does not invent a level.

The daily cron remains `GET /api/regime/refresh` at 13:15 UTC. That job still computes the composite and the paper book. It now also stores the five series above. This change does not trigger that job.

`/dev/regime-preview` still serves the old fixture board only when the process is not production and `REGIME_FIXTURE_PREVIEW=1`. Otherwise it 404s.
