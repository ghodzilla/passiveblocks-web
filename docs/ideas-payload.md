# Ideas snapshot payload

`/private/ideas` reads one row from Postgres. The row is not in git.

The table is `ideas_snapshot`:

| column | type | meaning |
| --- | --- | --- |
| `id` | `serial` primary key | Insert order. |
| `as_of` | `timestamptz` not null, default `now()` | When the row was stored. |
| `payload` | `jsonb` not null | The book, described below. Must be a JSON object. |

The page loads the newest row:

```sql
select as_of, payload
from ideas_snapshot
order by as_of desc, id desc
limit 1;
```

Connection is `REGIME_DATABASE_URL`, the same pooled Neon URL the regime page uses (`lib/regime/db.ts`, `openRegimeSql`). The page only reads. Apply `db/regime/008_ideas_snapshot.sql` yourself with the direct owner URL. The app does not run that file.

If `REGIME_DATABASE_URL` is unset, the page renders `fixtures/ideas.example.json` and says it is example data. That file is fictional (`DEMO1` and the rest). A configured database that is empty or unavailable does not fall back to the fixture.

The TypeScript shape is `IdeasPayload` in `lib/ideas/types.ts`.

## Units

Rates, weights, scores, and the book split are **percent**, not fractions. `8` means 8%. `0.08` would mean 0.08%.

Money is in major units (dollars), not cents. US names are USD. ASX names are AUD.

`revenue`, `debt`, and `net_cash` are **millions** of that currency.

Dates are ISO-8601. A value that is only `YYYY-MM-DD` is printed as that calendar date, with no timezone shift. A timestamp is shown in Australia/Melbourne. `meta.as_of` may be either form. Other dates are calendar dates.

Any field may be null, including nested fields and entries inside arrays. The page renders null as `—`. Unknown enum strings become null. Numeric strings are not coerced.

## `meta`

| field | type | unit |
| --- | --- | --- |
| `as_of` | string or null | ISO-8601. The date printed on the page. If null, the page uses the row's `as_of`. |
| `mood` | `Red`, `Amber`, `Green`, or null | Market mood. |
| `confidence` | number or null | 0–100. The confidence dial. |
| `checks` | array or null | Dial for each item. The book uses three. |
| `checks[].name` | string or null | Dial label. |
| `checks[].score` | number or null | 0–100. When this is null and `note` starts with `Pass` or `Fail`, the dial shows that word. The page does not invent a score. |
| `checks[].note` | string or null | The reading under the dial. |
| `weekly_reading` | string or null | The paragraph under the summary. |
| `theme_scores` | object or null | Scores for `AI`, `Growth`, `Credit`, and `Policy`. Each is 0–100 or null. These are not weights. |
| `book_split` | object or null | Percent of the book in each action. Keys are `Buy now`, `Buy on dip`, and `Watch`. When all three are numbers, the summary cards use them. Otherwise the page sums idea weights. |

## `ideas[]`

| field | type | unit |
| --- | --- | --- |
| `ticker` | string or null | Symbol. |
| `name` | string or null | Company name. |
| `market` | `US`, `ASX`, or null | Listing venue. Sets the currency. |
| `theme` | string or null | Free label. The chart groups by this string. |
| `action` | `Buy now`, `Buy on dip`, `Watch`, or null | |
| `weight` | number or null | Percent of the book. |
| `price` | number or null | Listing currency per share. |
| `price_currency` | string or null | ISO code for the price and the per-share estimates. When null, US is USD and ASX is AUD. |
| `sparkline` | array of numbers or null | Closing prices, oldest first, about one year. The chart draws at most the last 366 points. |
| `conviction` | number or null | 0–100. |
| `macro_fit` | string or null | Short phrase for the column. |
| `thesis` | string or null | Shown in the detail panel. |
| `quotes` | array or null | `{ who, date, text, source_url }`. `source_url` is opened only when it is `http` or `https`. |
| `self_promotion` | boolean or null | True when the note promotes the author's own product, service, or firm. |
| `financials` | object or null | See below. |
| `news` | array or null | `{ date, source, headline, url }`. |
| `valuation` | object or null | See below. |
| `validation` | object or null | See below. |

### `financials`

| field | unit |
| --- | --- |
| `revenue` | Millions of listing currency, oldest year first. |
| `gross_margin` | Percent. Same order as `years`. Margins past 999% in either direction are shown as `>999%` or `<−999%`, with the exact figure on hover. Operating and free-cash-flow margins use the same cap. |
| `op_margin` | Percent. Operating margin. |
| `fcf_margin` | Percent. Free-cash-flow margin. |
| `debt` | Millions of listing currency. |
| `net_cash` | Millions of listing currency. Positive means cash above debt. The page does not recompute it. |
| `growth_yoy` | Percent, year on year. A figure past 999% is shown as `>999%` or `<−999%`, with the exact figure on hover. |
| `years` | Labels for the arrays, oldest first. |
| `reported_currency` | ISO code when the statements are not in the listing currency. Revenue, debt, and net cash use it. |

### `valuation`

| field | unit |
| --- | --- |
| `intrinsic_value` | Listing currency per share. This is the estimate the page plots against the price. |
| `dcf_value` | Listing currency per share. Cash-flow model. |
| `crosscheck_value` | Listing currency per share. Second method. |
| `method` | Short name of the method, in the author's words. |
| `growth_rate` | Percent a year. |
| `discount_rate` | Percent. |
| `terminal_growth` | Percent. |
| `margin_trend` | Short phrase, for example "rising" or "flat". |
| `verdict` | `Under`, `Fair`, `Over`, `Mixed`, or `Not enough data`. |
| `reason` | One or two sentences. |
| `model_confidence` | Short label. Usual words are `High`, `Medium`, and `Low`. Any other short label, such as `OK` or `n/a`, is kept and shown as written. |
| `beta` | Equity beta used in the discount rate. Unitless. |
| `rf_pct` | Risk-free rate, percent a year. `rf` is accepted as the same field when `rf_pct` is absent. |

Gap in the table is `(intrinsic_value - price) / price`, in percent. Positive means the price is below the estimate.

### `validation`

| field | unit |
| --- | --- |
| `sources` | `{ name, value, method, date, url }`. `value` is listing currency per share. |
| `range_min` | Listing currency per share. Low end of the published range. |
| `range_max` | Listing currency per share. High end of the published range. |
| `median` | Listing currency per share. |
| `divergence_flag` | Boolean. The author's flag. The page does not compute it. |
| `divergence_pct` | Percent gap versus the published value. The page marks an absolute gap above 20. It does not compute the number. |

## Saving a row

Build the JSON outside the repo. A minimal object the parser accepts:

```sql
insert into ideas_snapshot (payload)
values ('{
  "meta": {
    "as_of": null,
    "mood": null,
    "confidence": null,
    "checks": [],
    "weekly_reading": null,
    "theme_scores": {"AI": null, "Growth": null, "Credit": null, "Policy": null},
    "book_split": {"Buy now": null, "Buy on dip": null, "Watch": null}
  },
  "ideas": []
}'::jsonb);
```

Keys other than `meta` and `ideas` are ignored. The example file's `_comment` is one of those keys.
