# Data schema changelog

Changes to the columns of the exports at `/export/<table>.csv|json`, the bulk
feed at `/export/bulk/manifest.json`, and the JSON envelopes under `/api/*`.
Every one of those states its `schema_version`: a field in a JSON object, and
the `X-Schema-Version` header on a CSV or a JSON array. The same history is on
[/data](https://frontierterm.com/data#schema) and in `changelog` at
`/export/dictionary.json`.

## The promise

- Adding a table or a column is a minor version (1.0.0 to 1.1.0). Code that
  reads columns by name keeps working.
- Removing or renaming a table or a column is a major version (1.x to 2.0.0).
  It's listed here 90 days before it ships.
- Changing what a column holds without renaming it is a minor version, with a
  note saying what changed.
- A release that changes no column (a fix to how a value is read) is a patch.

The test in `layers/core/test/terminal-dictionary.test.ts` fails a build
whose columns or version don't match `schema.lock.json`, or whose version bump
is smaller than its changes need. `bun run schema:lock` rewrites the lock only
when the newest release in `layers/core/server/utils/data-schema.ts` says
exactly which columns changed.

## 1.59.0 (2027-01-02)

`as_of` answers by the day on `/api` and MCP.

- The 12 routes that take `as_of`, and their MCP tools, now answer with the
  payload as it stood at the last midnight UTC at or before the instant asked
  for. They used to rebuild it for that exact instant.
- `point_in_time.version` is that midnight. `point_in_time.requested` stays the
  instant asked for.
- `schema_version` in such an answer is the one in force when that day's payload
  was made, so an older answer can lack a field added since.
- Before our first fetch, prices and hiring answer as of the last Internet
  Archive capture, and exposure as of the last filing day.
- `/export` tables still take `as_of` to the instant.
- No columns changed.

## 1.58.1 (2026-12-20)

OpenAI's incident components go back further.

- OpenAI's status page lists about three months of incidents in its RSS feed
  where its JSON feed holds 25. An incident stored from an earlier read now
  takes its `components` from the RSS item of the same id. Its impact, status
  and times stay as stored.
- `components` is filled on OpenAI's incidents back to late September 2026,
  where it began at 2026-12-01, in `/api/incidents`, `get_incidents` and the
  payload of the incidents export. `coverage_from` on OpenAI's `products` and
  `surfaces` rows moves back with it.
- No columns changed.

## 1.58.0 (2026-12-20)

API and app incidents.

- `/api/incidents` and `get_incidents` add `surfaces`: each lab's incidents by
  the product group its status page files them under, for the three labs whose
  feeds name components. OpenAI: API, ChatGPT, Codex. xAI: API, Grok, Grok
  Build, Grok Bot. DeepSeek: API, Chat app.
- A row has the fields of a `products` row plus `surface` (`api`, `app` or
  `none`) and `group`, the vendor's label. An incident counts in every group it
  names, and each lab's `none` row holds those that name no group.
- No export column changed.

## 1.57.0 (2026-12-20)

Agent products on the status pages.

- `/api/incidents` and `get_incidents` add `products`: the incidents OpenAI
  filed under its Dots component and xAI under Grok Bot, counted over the same
  windows as each lab (`key`, `provider`, `display`, `components`,
  `window_to`, `last_window`, `prior_window`, `minutes_open_last_window`,
  `median_minutes_last_window`, `open`, `coverage_from`, `sources`). A count
  is incidents that name the component, and most name others too.
- OpenAI's incidents now carry `components`, read from its status page's RSS
  feed and joined by incident id. Incidents that started before 2026-12-01
  had left the feed by then and carry none, so `coverage_from` says where a
  product's count begins.
- No export column changed.

## 1.56.0 (2026-12-19)

Agent web traffic.

- `/api/adoption` and `get_adoption` add `agent_traffic`: Cloudflare Radar's
  weekly share of the requests it classes as AI assistant traffic, for each
  tracked lab's bots. `weeks` are Mondays (UTC), ascending; each series has
  `key`, `label`, `lab`, `role` and `values` in percent. `rest` sums every
  other bot in the category. `caveats.agent_traffic` has the caveat.
- `role` is `agent` (ChatGPT agent, Muse, Grok Bot, Claude-Agent,
  Google-Agent) or `fetcher` (a bot that loads a page a chat asked for).
- Cloudflare's data is CC BY-NC 4.0 at every age, so the rows of its recipe,
  `radar-agent-traffic`, are not in `/export`. No export column changed.

## 1.55.0 (2026-12-17)

Capability rows join to the price catalog.

- In `/api/capability` and `get_capability`, each row adds `price_key`: the
  `entity_key` of the standard-tier price row the lab sells the model under,
  delisted rows included, or null.
- `price_match` says how the row was matched: `name`, `undated`, `alias` or
  `curated`. `price_gap` says why a row has no key: `no_price_list`,
  `unpriced`, `preview`, `earlier_release`, `no_api`, `open_weights` or
  `unlisted`. The payload adds `price_method`.
- A row is matched within its lab by name and never across two version
  numbers. The lab's undated or unversioned row goes only to the newest release
  on the index, and a preview never takes the released model's row.
- `capability_prices`: the same join as a table, one row per model.

## 1.54.0 (2026-12-09)

One deal counts once in `capital_raises`.

- `series_key` groups every filing of a deal: a private sale agreed in one 8-K
  and closed in the next, or the same loan in two reports. Before, only a
  convertible's pricing and closing were grouped.
- Two convertibles with the same coupon and maturity year are two deals unless
  their filings are dated within 45 days. A second pricing of another size is a
  tap, its own deal.
- A private sale only agreed has `event` signed. Closed is kept for one that closed.
- A loan's accordion and a recital of an older facility are no longer counted.
  A 6-K of quarterly statements is no raise: Nebius's three, which restated its
  2025 convertibles each quarter, are gone.

In `/api/credit/raises` and `get_capital_raises`, each raise adds `filings`
(every filing of the deal). Each cash-flow period adds `flag`: short where the
raises read fall short of the statement, over where they exceed it by more than
$250 million and a fifth. No column was added or removed.

## 1.53.0 (2026-12-09)

The signal record keeps what it retires.

- `signal_results` regains the rows of the 41 `guidance-surprise-<ticker>` and
  four `guidance-capex-surprise-*` series. They run again and stay retired.
- `hiring-open-roles-xai` and `hiring-open-roles-xai-monthly` read only xAI's
  own board, to its last read on 2026-12-03, and are retired.
  `hiring-open-roles-xai-spacex` and `hiring-open-roles-xai-spacex-monthly`
  read its roles on SpaceX's board from then.
- A series a wave registered holds out from where its cut was on the wave's
  registration day, so its held-out rows only grow.

In `/api/signals` and `get_signals`, `tests` and each wave's `tests` count every
registered cell, with a result or not, and `bonferroni_p` is 0.05 over those.
`results` counts the held-out results `tests` used to. Each series adds
`retired` (date, reason, replaced_by) and `frozen_at`. Each wave adds `commit`
and `pr`, and `wave-xai-spacex` joins. No columns changed.

## 1.52.0 (2026-12-09)

No export column changed. `/api/ground-truth` and `get_ground_truth` score a
press report of a lab's revenue only when its headline names the period: a
year or month, a quarter or half by number ("Q3", "first half"), or nine
months, the year from its date when it names none. Only those can miss.

- A headline that names no period and comes within `tolerance_pct` of a figure
  not yet filed has the new `state` near (`matched_by` nearest). It is listed in
  the new `near` array, counted in `tally.near`, and left out of
  `tally.reports`, `tally.missed`, `tally.median_abs_error_pct` and
  `resolutions`. Before, it was `matched` and counted in all of them.
- A headline that names a quarter or half by number is now held to that period
  whatever its amount. One more than `tolerance_pct` off is `missed`, where it
  was `open` before.
- A deal report whose date doesn't pick its filed figure (an amount added in a
  quarter that had already ended, or a total from `stood_from.day`) is `near`
  within tolerance, counted in `deals.tally.near` and never scored.

## 1.51.0 (2026-12-09)

The preferred-stock sales a lab's registration filing states, and the press's
rounds checked against them. One new table:

- `prospectus_equity_sales`: one row per filing and sale. Each dated sentence
  saying the lab sold shares of a series for cash (`kind` sale), or issued them
  as earlier notes converted (`kind` conversion), with the series, the months,
  the shares and price where stated, the aggregate amount and the sentence.

In `/api/reported`, `get_reported` and the raises payload's `reported_rounds`,
each round adds `filed`: the sale it was checked against, `state` (confirmed,
differs or restated), `error_pct` and `lead_days`. `confirmed` is true when the
filing confirms the round. `/api/ground-truth` and `get_ground_truth` add
`rounds`: the checked rounds and their tally.

In `/api/credit/raises` and `get_capital_raises`, each campus vehicle adds
`found`: true for one the judge found in a filing and the Worker published,
false for one read by hand.

## 1.50.0 (2026-12-09)

The campus vehicles' notes, and the labs' rounds as the press reported them.
One new table:

- `spv_holdings`: each fund's holding of a campus vehicle's notes, from the
  fund's N-PORT report: the note's CUSIP, coupon and maturity, the principal
  held, its value in US dollars and the price per 100 of principal. The
  vehicles are Beignet Investor (Meta's Hyperion campus) and RD Michigan
  Property Owner 1 (Oracle's Saline campus).

`/api/credit/raises` and `get_capital_raises` add `vehicles` (each vehicle's
notes with their quarterly marks, and the filings that tie it to its campus,
tenant and support) and `reported_rounds`. `/api/reported` and `get_reported`
add `rounds`: the private labs' funding rounds, grouped from the headlines that
report them, each `confirmed: false`.

## 1.49.0 (2026-12-09)

No export column changed.

- `/api/signals` and `get_signals` give each series a `page`: the `path` and
  `title` of the page of the site that shows the data the series reads, or
  null when no page shows it.

## 1.48.0 (2026-12-09)

Checks on `capital_raises`, and the raises it missed. Three new tables:

- `financing_lines`: each money-raising line of the companies' cash-flow
  statements in their 10-Qs, 10-Ks and 20-Fs since 2024 (borrowing, short-term
  borrowing, share sales, partners' money), per column as filed, with its XBRL
  element and label.
- `atm_sales`: the shares each company says it sold at the market, and for how
  much, per period, gross or net of fees as the filing says.
- `form_d_filings`: the Form D notices of the private companies that file them
  (Crusoe, Lambda), with each offering's size, amount sold to date and
  investors.

`capital_raises` gains the raises a foreign filer reports on 6-K: Nebius's
convertibles and secured facilities. `/api/credit/raises` and
`get_capital_raises` add, per company, the cash-flow check (what each statement
says was borrowed and sold, beside the raises read, flagged where more than
$250 million and a fifth of it is unexplained), the at-the-market sales and the
periodic reports read, plus the private companies' rounds.

## 1.47.0 (2026-12-09)

Two daily number rules that broke on production. No export column changed;
migration 0083 corrects stored rows.

- Stored rows: 30 `filed_guidance` rows the reader misread now hold what the
  call said: a "plus or minus" band, a year-over-year rate filed as
  sequential, margins given "respectively", a range a line break cut in two,
  the business line or the period the figure was for, and four more Super
  Micro ranges a raise replaced. 21 rows that were never guidance are removed:
  a revenue milestone, a part of a total, the figure a change was measured
  from, a loss or margin of another measure. Their `guidance_resolutions` are
  rescored.
- `/api/call-guidance` folds a midpoint or a floor that restates the same
  call's range for the same line into that range, as one more source for it.
- `/api/theses` marks the day a lab joined a sum of open roles
  (`detail.lab_set_changed`) and the job board it moved from
  (`detail.board_changed`): xAI on Dec 3, 2026, read from SpaceX's board since
  its own was retired.

## 1.46.0 (2026-12-09)

Capital raises. `capital_raises` is a new table: every raise the companies
behind the AI build reported since 2024 other than straight notes, read from
the filings the SEC requires (8-Ks with Item 2.03 or 3.02, and prospectus
supplements on Forms 424B2 to 424B7) and from the convertibles an 8-K
pricing release prices. One row per raise per filing: convertible notes,
mandatory convertible preferred, preferred, shares sold to the public or
privately (with any warrants), at-the-market programs and loans signed. Each has
its amount and what the amount is (principal, gross proceeds, a loan's
commitment or a program's cap), shares, price, the last sale price before it,
conversion terms and the filing's words. `series_key` ties a convertible's
pricing to its closing. `debt_offerings` and `debt_tranches` gain the straight
notes a closing 8-K states that no pricing release announced (`basis`
`closing-8k`), with a derived spread. `/api/credit/raises` and
`get_capital_raises` serve both per company, with the filings not yet read. A
rule joins: `raise-floor`, a new raise on the credit axis, critical when it is
the company's first of its kind since 2024.

- `capital_raises`: new table.

## 1.45.0 (2026-12-09)

Numbers that disagreed between pages. No export column changed; some `/api`
envelopes gain fields, and migration 0080 corrects stored rows.

- Stored rows: nine Super Micro `filed_guidance` rows now hold the range a
  raise or cut replaced the old one with, one "at least" outlook is bound
  `at_least`, and a Nebius slide cell repeating a stated 2027 capex range is
  removed; their `guidance_resolutions` are rescored. Two press reports misread
  as Anthropic valuations ("$14B", "$90 billion IPO") are withdrawn in
  `reported_figures`.
- `/api/call-guidance` reads "to a new range of $X to $Y" as the new range
  and "at least $X" as a floor.
- `/api/reported` adds `outside` to each quarter and `recent` block: the
  reports under a quarter or over four times the median, which `low` and
  `high` leave out.
- `/api/alerts` counts `total` after hiding repeats, so it matches the rows a
  reader can page through.
- `/api/datacenters` counts a site for the lab that uses it unless a tracked
  owner of the site uses it too (Colossus 1 now counts for Anthropic).
- `/api/signals` keeps the first call per company, metric, period and line:
  hand and guidance calls are one line, prints-ratio calls another.
- `/api/theses` marks the day a claim's set of labs or providers changed
  (`detail.lab_set_changed`).

## 1.44.0 (2026-12-08)

Fixes to how stored rows are read. No export column changed; some `/api`
envelopes gain fields.

- `/api/ground-truth` compares a headline that names a quarter, half or nine
  months only with a filed figure for that kind of period. A report whose
  period wasn't filed gets `state` `mismatch` and is never scored;
  `period_kind` says what the headline covers and `tally.mismatched` counts
  them. An amount given only for comparison ("up from $1.1 billion a year
  ago") is no longer read as the reported figure.
- `/api/reported` splits each series by `period_kind` (quarter, half,
  nine-month, annual, run-rate, or none). `recent` holds the median, range and
  count of its reports over the 30 days to its newest; `latest` stays beside
  it. A revenue headline that says run rate counts as `revenue_run_rate`.
- `/api/signals` shows the first forward call per company, metric and period,
  and drops guidance calls whose period ends more than two years after the
  call. The `forward_calls` export keeps every stored row.
- `/api/credit` reads a guarantee whose own sentence says backstop as
  `credit-backstop`, and shows one row per figure and quote.
- `/api/datacenters` counts a site for the lab that owns it (#confident or
  #likely) when that lab is named as a user only at #speculative; `by_owner`
  on each lab row counts them.
- `/api/alerts` hides an alert whose every cited change another alert that day
  already cites, and takes `company=` (a ticker) beside `lab=`, which now also
  finds company alerts tied to a lab (SpaceX to xAI).
- `/api/releases` lists a model once across a vendor's pages, so a page move
  no longer re-lists old models.

## 1.43.0 (2026-12-05)

Stated token volumes. `token_claims` is a new table: each token figure a
company stated in its own words, read from the earnings calls we hold and
hand-read from labs' and inference clouds' own pages. Each row has `tokens`,
the period it covers (`per`), `per_day` (the figure spread over its period,
null for a running total), the company's `qualifier` and a `quote` of at most
25 words. A new alert rule, `token-claim-floor`, sets a newly stated figure
beside the company's previous one over the same period.

## 1.42.0 (2026-12-04)

Filing deadlines. `report_deadlines` is a new table: for each filer with a
submissions feed, the latest 10-Q, 10-K or 20-F it filed and the next one due.
Each row has the period end, the deadline under the SEC's filing periods for
the filer's EDGAR category (moved past weekends and federal holidays), any NT
notice and the deadline it moved, and a `status`: `due`, `extended`, `overdue`,
`filed` or `filed_late`. The status moves under the same row.

Two alert rules join `alerts.rule`: `late-filing-floor`, a new NT 10-Q, NT 10-K
or NT 20-F, and `missed-deadline-floor`, a deadline passed with no report on
EDGAR. Both are critical.

## 1.41.0 (2026-12-04)

A fix to press revenue figures. The judge had labeled one product's revenue as
the lab's own (OpenAI's ad business at a $1 billion run rate, Claude Code at
$1 billion) and an amount given per month as a run rate or a year's revenue. It
now leaves out both, and the Worker refuses a revenue label whose amount the
headline gives per month, week or day. Every headline with a revenue label is
read again under these rules.

- `reported_figures` gains `withdrawn_at`, set on a label the second reading
  dropped. Such a row stays in the table and leaves every payload from that
  time on; `as_of` before it still counts it. A row is edited only to set
  `withdrawn_at`, once, so sync it by `withdrawn_at` as well as `judged_at`.

## 1.40.0 (2026-12-03)

A check of every signal series for reading a value before it was public found
one.

The four Ramp AI Index series (`ramp-ai-index-anthropic`, `-openai`, `-xai`,
`-overall`) read today's history, which Ramp restates between releases. Each
month now counts at the value its first release gave it, public the day we read
that release. Our record of first releases starts 2026-11-11, so the four
series start again from there, and `signal_results` loses their earlier rows
until enough months arrive. None of those rows had held.

`signal_results` also loses the rows of the four `guidance-capex-surprise-*`
series. They dated each event at the 10-Q or 10-K, after the earnings release,
and are retired. Their ids are never reused.

The grid-load series' source line now says they read EIA's files as revised.
No columns changed.

## 1.39.0 (2026-12-03)

Two changes from running the signal harness over noise.

`t_stat` and `p_value` in `signal_results` are computed differently where
returns overlap: a series tested at a horizon longer than its spacing (a weekly
series at 20 or 60 trading days), and signed events on one stock. The sample
was cut by the whole overlap, which over noise found p < 0.05 in 0 of 960
series where about 48 are expected. It is now cut by as much of the overlap as
the series' own changes repeat. Those cells' p-values are smaller than before.
`estimate` and `n` are unchanged, and no registered wave cell is affected.

Each pooled series on `/api/signals` and `get_signals` gains `permutation`: its
statistic with every event's sign drawn again at random 2,000 times on the same
events and returns, and per horizon the share of draws at least as far from
zero as the real result.

## 1.38.0 (2026-12-03)

Each wave under `families` on `/api/signals` and `get_signals` gains `note`
and `superseded_by`. `note` says what a cell that holds does and doesn't show,
and where the wave's design is weak. `superseded_by` is the id of a later wave
that asks the same question with a better measurement, or null. A replaced
wave keeps running as registered. No wave was removed. No columns changed.

## 1.37.0 (2026-12-02)

`/api/signals` and `get_signals` gain `forward_scoreboard`: the forward calls'
methods grouped by what they rest on (the company's guidance, that guidance
moved by a usual error, a series from outside the company, the company's own
past figures, controls), with each kind's median absolute error over settled
calls and how often it came closer than the company's own past figures. A call
counts once per kind, and a kind's numbers are null until five calls that ran
it have settled.

Calls the guidance rule records from this date also carry the figure before,
held flat, as a baseline, which widens their range. No columns changed.

## 1.36.0 (2026-12-01)

Wave 2 of the alpha program joins the signal scorecard: eight monthly series
read back through the Internet Archive's copies. Open roles by month for
Anthropic, OpenAI, Google DeepMind and xAI (`hiring-open-roles-<lab>-monthly`),
incidents a month on OpenAI's and Anthropic's status feeds
(`incidents-monthly-<lab>`), Lambda's H100 price (`gpu-h100-lambda-archived`),
and the Ramp AI Index for any AI product (`ramp-ai-index-overall`).
`signal_results` gains their rows. A family cell's `direction` on
`/api/signals` and `get_signals` can be `either`, where a wave predicted a
relation and not its sign. No columns changed.

## 1.35.0 (2026-12-01)

`signal_results` loses the rows of 41 series, `guidance-surprise-<ticker>`,
one a company. They dated each event at the 10-Q or 10-K, after the earnings
release had the number, and mixed revenue, capex and margin errors. The pooled
release series from 1.34.0 replace them, and their ids are never reused. The
four `guidance-capex-surprise-*` series stay.

Two pooled series join: `credit-reprice-pooled` and
`credit-reprice-drift-pooled`, every priced term-sheet issuer's new-issue
repricing at once. `tests` on `/api/signals` and `get_signals` counts the
registered series' held-out results. No columns changed.

## 1.34.0 (2026-12-01)

`call_documents` gains `accepted_at`: when EDGAR accepted each earnings
filing, in UTC, so a release filed after the 16:00 Eastern close can be told
from one filed before it. It is null for a transcript, remarks or replay, and
for a filing whose time we haven't read yet.

Also the signal scorecard as it has been since earlier the same day:

- `tests` and `bonferroni_p` on `/api/signals` and `get_signals` count
  held-out results only, which about halves the divisor.
- The hold-out split is each ticker's own history.
- `signal_results` has rows under ticker `POOLED`: one result a horizon for a
  series that tests every company's events at once, each on its own stock,
  averaged by calendar quarter. Those series have `pooled: true` on
  `/api/signals`, and `min_sample` gains `pooled`.
- Six pooled series joined: revenue against guidance at the earnings release,
  and revenue guidance raised or cut. Some are dated to the session that first
  trades the release and measured less the other stocks we price.

## 1.33.0 (2026-11-29)

Campus builders' secured notes join the credit record, and each names the
campus it funds. The 8-K reader also finds a subsidiary's release that says it
"has priced" an offering of notes (TeraWulf, Cipher, Applied Digital, Galaxy,
Hut 8), so `debt_offerings` and `debt_tranches` gain those deals. A fully
amortizing note says so in its label and gets no derived spread.
`/api/credit` and `get_credit` gain `campus` on each deal: the issuing
subsidiary, the campus and the release's sentence on its proceeds, Epoch AI's
names for the sites, and the tenant and backstop the company's lease 8-K
names. `/api/datacenters` and `get_datacenters` gain `debt` on each
`site_list` entry, and `debt_gaps`. No columns changed.

## 1.32.0 (2026-11-29)

One table for what the companies behind the AI build have signed for but keep
off their balance sheets, from their own 10-Qs, 10-Ks and 20-Fs since 2024:
`off_balance_obligations`, one row per figure and date. Leases signed but not
yet started, leases signed for others, maximum exposure under guarantees,
residual value guarantees, backstops of others' leases and power contracts, and
the most a company could lose in entities it doesn't consolidate, each with its
XBRL concept and the filing's own words. `/api/credit/obligations` and
`get_off_balance_obligations` serve them by company and kind.

- `off_balance_obligations`: new table.

## 1.31.0 (2026-11-29)

Two tables for new-issue debt, read from each company's own SEC filing:
`debt_offerings` (one row per deal, with the ratings the issuer printed on it)
and `debt_tranches` (one row per tranche, with its coupon, maturity and spread
over Treasuries). Registered notes come from their pricing term sheets (Form
FWP), notes sold to institutions under Rule 144A from 8-K pricing releases,
with a spread derived from the coupon. `/api/credit` and `get_credit` serve
them with each deal's spread at 5 and 10 years and the market median by
rating. The dictionary's sources gain `credit_sources`.

- `debt_offerings`: new table.
- `debt_tranches`: new table.

## 1.30.0 (2026-11-23)

Wave 1 of the alpha program joins the signal scorecard: hyperscaler capex and
remaining performance obligations from `filed_facts`, each quarter as first
filed (`capex-hyperscalers-yoy`, `capex-orcl-yoy`, `rpo-msft`, `rpo-googl`,
`rpo-amzn`, `rpo-orcl`, `rpo-hpe`, `rpo-cien`). `signal_results` gains their
rows. `/api/signals` and `get_signals` gain `families`: each wave's cells as
registered before they were run, with its own `bonferroni_p` over those cells,
beside the all-tests one. No columns changed.

## 1.29.0 (2026-11-23)

`claim_status_changes` joins the export: the revision trail of every thesis
claim, one row each time its computed status changed, with the status it left,
the reading date and the reason. Rows are append-only; the newest per claim is
its status now. `source_url` is the thesis page and `fetched_at` is when the
change was recorded.

## 1.28.3 (2026-11-22)

PyPI downloads go back further. Each package is read back to its first day
(`anthropic` to 2023-02-09, `openai` to 2020-01-01), where the series began at
2026-04-08. Days before 2026-04-08 come from ClickPy, ClickHouse's public copy
of the PyPI downloads dataset, and later days from pypistats as before. Over
the 181 days both had on 2026-11-22 they matched on 114, and on the rest
ClickPy differed by under 1% on average and 3.2% at most. `source_url` on each
row says which one it came from. `recipe_observations` and `download_series`
gain the older days, and `weekly` on each `/api/adoption` downloads entry is
longer. No columns changed.

## 1.28.2 (2026-11-22)

npm downloads go back further. Each lab package is read back to its first
release (`@anthropic-ai/sdk` to 2023-01-31), and `openai`, the control
packages and `wrangler` to 2022-01-01, where the series began at 2025-05-13. `recipe_observations` and `download_series` gain the older days,
and `weekly` on each `/api/adoption` downloads entry is longer. No columns
changed.

## 1.28.1 (2026-11-21)

`/api/overview` and `get_overview` gain `lab_alerts`: each lab's newest notable
or critical alert, however far back, where `alerts` holds only the newest ten
overall. No columns changed.

## 1.28.0 (2026-11-21)

History before the live record. Two new tables:

- `archived_rate_limits` holds Anthropic's rate limits and usage tiers from
  Internet Archive copies of its rate-limit page, from March 2024 to
  2026-11-04, keyed as the live `limits-anthropic` rows are. `archive_captures`
  gains the axis value `limits`. `/api/limits` and `get_rate_limits` gain
  `archived` on each page: how many copies were read, their span, and each
  limit that moved between two copies.
- `filed_text_facts` holds what Amazon's 10-Qs and 10-Ks said about Anthropic
  in words, from 2023-10 until it tagged `amzn:AnthropicMember` in 2026-04:
  each figure with its sentence, and `primarily` where Amazon says the figure
  includes other companies. `/api/exposure` and `get_exposure` show them as
  series with `basis` `text`, each point quoting its sentence.

The dictionary's sources gain `wayback-limits` and `release-notes`.

## 1.27.0 (2026-11-21)

Forward calls. Two new tables:

- `forward_calls` holds each dated estimate of a company's revenue, capex or
  remaining performance obligations made before the filing, with every method
  run and its inputs as they stood. Rows are inserted once and never edited.
- `forward_call_scores` holds each method's error once a later 10-Q or 10-K
  settles the period, and whether the actual landed inside the call's range.

In `/api/signals`, each of `forward_calls` replaces `prior` with `inputs` and
adds `rule`, `kind`, `fiscal_year`, `fiscal_quarter` and `resolves_from`; the
payload gains `forward_rule`.

## 1.26.0 (2026-11-21)

`hardware_prints` gains Korea's monthly exports of HS 8542 (electronic
integrated circuits) to the world from UN Comtrade, January 2013 on: `series`
`kr_hs8542_exports`, `entity` `kr-semiconductors`, `window` `month`, in USD. It
is narrower than Korea Customs Service's semiconductor figure
(`kr_chip_exports`) and kept as its own series. `published_at` is the
`lastReleased` of Comtrade's dataset for the month; a re-release at a different
figure is the next `vintage`. `yoy_pct` is null, since Comtrade states none.
Each `/api/prints` series entry gains `series`, the series id, since an entity
can now carry two. Attribute "Source: UN Comtrade."

## 1.25.0 (2026-11-21)

Hiring at the listed companies around the labs. Two new tables:

- `listed_jobs` has every role the job boards of CoreWeave, Nebius, Galaxy,
  Hut 8, Cipher Digital, Cerebras, Astera Labs and Credo have listed since our
  first read, and Google's data-center roles, each classed as data-center work,
  infrastructure engineering or other, with when it was first listed and when
  it closed.
- `listed_hiring_reads` has each daily read's counts.

`/api/hiring/listed` and `get_listed_hiring` derive the weekly levels and their
change on the week before. The dictionary's sources gain
`listed_hiring_sources`.

## 1.24.0 (2026-11-21)

What management of the 45 listed companies around the labs guided on each
earnings call, scored against what they filed later. `filed_guidance` gains
the call rows: `source` is `exhibit` (an earnings 8-K or 6-K exhibit),
`transcript` or `remarks` (posted by the company) or `audio` (our machine
transcript of a replay the company posts as a file), with `metric`, `segment`,
`basis`, `unit`, `bound`, `fiscal_quarter`, `period_start`, `period_end`,
`speaker`, `at_ms`, `page`, `call_document_id`, `page_url` and `method`. The
release capex rows read `source` `release` and are otherwise unchanged; `low`
and `high` are now in `unit`. Two new tables: `guidance_resolutions`, the later
10-Q or 10-K figure that settles a row, with `error_share` (actual less the
guided midpoint, over the midpoint), and `call_documents`, every document read.
`/api/call-guidance` and `get_call_guidance` serve them.

## 1.23.0 (2026-11-21)

`hardware_prints` gains Korea's semiconductor exports from Korea Customs
Service: `series` `kr_chip_exports`, `entity` `kr-semiconductors`, for the
first 10 and 20 days of a month (`window` `d10`, `d20`) and the whole month,
in USD, with the stated year-on-year change. `published_at` is the release's
embargo time (보도시점), `ticker` and `due_on` are null. Only releases under
KOGL Type 1 (October 2026 on) are served. Attribute Korea Customs Service and
the release URL in `source_url`.

## 1.22.0 (2026-11-21)

A new table, `hardware_prints`: the monthly revenue of TSMC, Hon Hai, Quanta,
Wistron, Wiwynn, Gigabyte, Accton and Delta, each figure as a source first gave
it. A later, different figure for a month is a new row with the next
`vintage`, never an overwrite. `first_seen_at` is when our read first held it,
`published_at` the release time where the source states one (a 6-K's EDGAR
acceptance), and `due_on` the statutory deadline. TSMC's history from its 6-Ks
starts in 2015 and Accton's from its own page in July 2023. `/api/prints`
serves it with each company's sourced ties, and `get_hardware_prints` returns
the same.

## 1.21.0 (2026-11-21)

Grid load where the lab sites are. Two new tables:

- `grid_load_days` has EIA-930's adjusted hourly demand summed per balancing
  authority and local day, from 2018, for the authorities that hold a lab site.
- `ercot_large_load_facts` has ERCOT's own large-load figures (approved to
  energize, the sum of observed monthly peaks, the large-load queue), one row
  per figure per report, with its sentence.

`/api/grid-load` and `get_grid_load` derive monthly and weekly averages with the
change on a year before. The dictionary's sources gain `grid_load_sources`.

## 1.20.0 (2026-11-21)

A signal scorecard at /signals.

- New table `signal_results`, one row per series, ticker, horizon (1, 5, 20
  and 60 trading days) and sample (`in`, or `out` for the held-out newest
  third). `estimate` is the correlation between the series' change and the
  ticker's return less SPY's, or for an event series the mean abnormal
  return. A result under the minimum sample is `thin`, with no estimate.
- New route `/api/signals` and MCP tool `get_signals`: every registered
  series with its results, the number of tests run, and the forward calls.
- Statistics only. The daily closes behind them are licensed for internal use
  and aren't published.

## 1.19.0 (2026-11-21)

Package downloads made comparable. Raw counts of every growing package rise
together, so each lab package gets two derived reads.

- Five non-AI npm packages (react, typescript, express, lodash, axios) are read
  from 2025-05-13 as controls, under recipe ids `npm-control-*`.
- New table `download_series`, one row per series and day:
  `npm-control-index` (the controls' median, each against its own mean from
  2025-06-02 to 2025-06-29), `<recipe_id>-normalized` (npm downloads ÷ that
  index) and `<recipe_id>-share` (each lab's main SDK as a share of the
  tracked labs' main SDKs, on npm and on PyPI).
- `/api/adoption` gains, on each `downloads` entry, `normalized` and `share`
  per ISO week, `normalized_last_28d`, `normalized_prior_28d`, `share_28d` and
  `series` (the ids above), plus a `controls` block: the basket, its base
  weeks, its weekly index and npm's outage days. `get_adoption` returns them.
- A day npm reported as zero after a package's first download is an outage.
  Its `recipe_observations` row keeps the zero and gains `"outage": true` in
  `payload`. It is left out of weekly totals and 28-day sums, so a week with
  one is partial.
- Anthropic claim 7 and Cloudflare claim 2 read the normalized series.

## 1.18.0 (2026-11-21)

The latency probes now leave from one place, a Cloudflare data center in
eastern North America, instead of whichever data center ran the hourly job (15
in the first day). A lab's times no longer include a varying distance to the
router.

- `latency_probes` gains `placement` (`enam`, or `unpinned` for every probe
  before the change), `served_by_pinned` and `rate_limit_headers`.
- `probe_days` gains `placement`, now part of its key. A day is never read
  across placements, so the changeover day has a row for each. Rows from
  before the change have placement `unpinned`.
- `/api/probes` serves the pinned series as each lab's `days` and `window`,
  and the unpinned history apart, in `other_series`.

## 1.17.0 (2026-11-21)

Status-page incident history from before our status feed checks began
(2026-09-09 for OpenAI, Anthropic and Google, 2026-11-05 for DeepSeek and
xAI), read from the Internet Archive's copies of each lab's own feed. A new
`archived_incidents` table has one row per incident, keyed by the feed's own
id, in the state the newest copy gives it, with that copy as `source_url`.
`archive_captures.axis` can now be `status`, and its new `covers_from` column
says how far back a status copy reaches. The rows are CC BY-NC 4.0, like the
other archived tables, and a licence key doesn't relabel them.
`/api/incidents` gains `archived` (null until the backfill has run):
incidents per lab per month, and how much of each month the copies reach.
## 1.16.0 (2026-11-21)

`/api/utilization` gains `benchmark_rounds`: every stored MLPerf Inference
round side by side (v5.1 and v6.0 today). A row is one accelerator on one
benchmark at one accelerator count, and `results` has one entry per round in
`rounds`, oldest first: the round's fastest result in tokens per second per
accelerator (our division, unverified by MLCommons), with its `result_id`,
`submitter` and `system`, or null where the round has none. `change` is the
newest result over the one before it, less one. Only accelerators with a
like-for-like result in two rounds have rows. `accelerators_left_out` counts
the rest, and `mixed_results` counts results from systems that mix
accelerators. `footnote` is the citation MLCommons requires, and `sources`
cites each round. It is null until two rounds are stored. `implied` still
reads the newest round alone. The MCP tool `get_utilization` returns it too.
No table columns changed.

## 1.15.0 (2026-11-21)

OpenAI moved its misalignment reports from alignment.openai.com to
openai.com/safety-alignment/misalignment-reports/, and its index stopped
printing each report's model and the context it was observed in. Each
report's own page still prints both:

- `disclosure_timelines` gains `model` and `observed_during`, verbatim from
  the report page's first line ("Internal research model · RL training").
- `disclosures.model` and `disclosures.observed_during` are null on OpenAI
  rows from 2026-11-20, and `disclosures.entry_url` points at the new address.
- `disclosure_timelines.disclosed_on` is also read from a "First posted"
  line, which most report pages now print, and `lines` drops "Last updated"
  as it drops "Report updated".

## 1.14.0 (2026-11-21)

`/api/adoption` gains `weekly` on each `downloads` and `agent_prs` entry: the
total per ISO week (Monday to Sunday, UTC, keyed by its Monday) over every
day we have stored, oldest week first. It runs through the newest week whose
Sunday is on record, so the week still running is left out. `days` says how
many of the week's days are stored, and `partial` is true when one is
missing, so its `total` covers fewer days. An `agent_prs` week is also
`retrospective` when any of its days was counted later, from the pull
requests that still existed then. npm history starts 540 days before our
first read and PyPI history 180 days before it. The MCP tool `get_adoption`
returns it too. No table columns changed.

## 1.13.0 (2026-11-20)

GPU rental price history from before our GPU price checks began (2026-11-01),
read from the Internet Archive's weekly copies of each provider's own price
page. A new `archived_gpu_prices` table has one row per priced H100 or B200
configuration per copy, keyed and shaped like the live `gpu-*` rows in
`recipe_observations`, with the copy as `source_url`. `archive_captures.axis`
can now be `gpu`. The rows are CC BY-NC 4.0, like the other archived tables,
and a licence key doesn't relabel them. `/api/gpu-prices` gains `archived`
(null until the backfill has run).

## 1.12.0 (2026-11-20)

`/api/rankings` gains `weekly`: each lab's share of OpenRouter tokens per ISO
week (Monday to Sunday, UTC) over every day we have stored, oldest week
first. Each week has its `tokens` and `share` per lab, `other` included, the
same way `shares` counts them. `from`, `to` and `days` say which days of the
week are on record, so a partial week's share rests on fewer days. The MCP
tool `get_rankings` returns it too. No table columns changed, and the
per-model rows still aren't exported.

## 1.11.0 (2026-11-20)

`power_site_ties` keeps up with new filings. Its first rows were read by
hand. The filings lane now searches EDGAR each day for new 10-Qs, 10-Ks,
8-Ks, 20-Fs, 6-Ks and S-1s (and their press-release exhibits) that name each
of Epoch AI's lab sites, a model picks out the companies tied to the site's
power, and a row is kept only where its quote, the company, the site and any
megawatt figure are in the filing verbatim. Rows from a utility's,
regulator's or company's own page stay read by hand and are re-read weekly.

- New columns: `basis` (`hand` or `judge`), `accession_no`, `first_seen_at`,
  and `ended_at` and `ended_by`, set when the filer's next filing of the same
  periodic form no longer has the quote. An ended row stays in the table.
- Changed: when a newer filing of the same form repeats a quote word for
  word, the row's `source_url`, `published`, `source_title`, `publisher` and
  `fetched_at` move to that filing. The `id` stays the same. A row from a
  page off EDGAR has `fetched_at` moved by the weekly re-read.

## 1.10.0 (2026-11-20)

`supplier_passages` is read from the suppliers' own filings as they are
filed. Its first rows were read by hand. The filings lane now reads each
company's new 10-Q, 10-K, 8-K, 20-F and 6-K, a model picks out the
passages, and a row is kept only where its quote and every figure in it are
in the filing verbatim.

- New columns: `basis` (`hand` or `judge`), `accession_no`, `first_seen_at`,
  and `ended_at` and `ended_by`, set when the company's next filing of the
  same form no longer has the quote. An ended row stays in the table.
- Changed: when a newer filing of the same form repeats a quote word for
  word, the row's `source_url`, `filed`, `period`, `source_title` and
  `fetched_at` move to that filing. The `id` stays the same.

## 1.9.0 (2026-11-20)

Six new tables.

- `latency_probes`: every hourly probe we send each lab's flagship model
  through OpenRouter, with its outcome and the timings we measured. Our own
  measurements, so the whole table is ours to license.
- `probe_days`: the daily strain reading `/api/probes` serves, per lab and UTC
  day, rolled from `latency_probes`.
- `filed_guidance`: the capex guidance in each earnings release Microsoft,
  Alphabet, Amazon, Meta and Oracle furnish, one row per fiscal year, with the
  release's own sentence.
- `dependency_edges`: the lines of the graph on `/dependencies`, one row per
  filed figure a company's XBRL puts on a named counterparty.
- `supplier_passages`: the passages behind `/api/suppliers`, each with its
  quote and the SEC document it's in.
- `power_site_ties`: the companies and grids behind `/api/power-sites`, each
  with its quote and the page it's on.

The dictionary's `sources` gain the `power_site_sources` pages, in a new
`power_sites` group.

## 1.8.1 (2026-11-20)

A fix to how the latency probes in `/api/probes` are read. No columns changed.

- `ttft_ms` is the time to the first text of the answer, and
  `tokens_per_second` counts answer tokens only. Until now a lab that streams
  its reasoning (xAI) was timed to its first reasoning text, and its reasoning
  tokens were counted in throughput. Its readings before 2026-11-20 are not
  comparable with later ones.

## 1.8.0 (2026-11-19)

Press reports of deal sizes. `reported_figures.metric` gains `commitment`,
`investment`, `financing` and `commitment_total`, for the size of a compute,
investment or lending deal between a lab and another company.

- New: `reported_figures.counterparty`, the other company in a deal as the
  headline names it. Rows with the five earlier metrics are unchanged and
  carry a null `counterparty`.

## 1.7.0 (2026-11-11)

A fourth `rights` value, `restricted`: facts a publisher states about itself
on a public page its robots.txt doesn't close, where its site terms restrict
automated reading or we couldn't find them. Our license covers our
compilation of those rows with the restriction disclosed, never the saved
pages. 25 sources moved to it from `not-cleared`, among them the OpenAI,
Anthropic, xAI, Meta, DeepSeek, Alibaba and Moonshot docs. `rights` in
`/api/coverage` can now be `restricted`, and each table's `licensing` in
`/export/dictionary.json` gains a `restricted` list and can answer
`commercial: restricted`. No table columns changed.

## 1.6.0 (2026-11-07)

Press reports of the private labs’ revenue, valuations and funding, in two new
tables. `reported_articles` has each GDELT article whose headline names a lab
we track and an amount of money. `reported_figures` has each figure such a
headline states, labeled by our judge model with its lab, metric
(`revenue_run_rate`, `revenue`, `valuation`, `funding`, `funding_total`) and
basis (`reported`, `sought`, `projected`). A label is kept only when its
amount and lab are in the headline as written. These are unaudited press
figures, kept apart from filed revenue.

## 1.5.1 (2026-11-05)

The Parquet bulk files are compressed with gzip instead of zstd. zstd in the
Workers runtime failed on any page that compressed to more than about 40 KB,
so the largest tables (snapshots, jobs_open) had no Parquet file at all.
Parquet readers pick the codec up from each file, so nothing changes for you.
No columns changed, and a file built under 1.5.0 is still valid.

## 1.5.0 (2026-11-05)

Hiring history from before we read the labs' job boards, read from the
Internet Archive's copies of each lab's own board:

- `archived_hiring`: open roles per copy we could read. Each copy has one
  `board` row with the open roles on the whole board, and one `department`
  row per department when the copy lists every role. `label` is the
  department as the board printed it then. `department` is the live
  department it files under, where the board's own id ties the two.
  `source_url` is the copy, `captured_at` when the Archive saw the board,
  `fetched_at` when we read the copy, and `basis` is always `archived`.
- `archive_captures` gains `axis`: `pricing` (rows in `archived_prices`) or
  `hiring` (rows in `archived_hiring`). Every existing row is `pricing`.

## 1.4.0 (2026-11-05)

Identifiers for joining our tables to a security master:

- `entity_identifiers`: one row per company we name (each lab, each SEC filer
  we read, each comparison company). It has the legal name, country, listing
  status, CIK, LEI, and for a listed company the ticker, exchange, MIC,
  composite FIGI and share-class FIGI. Each identifier has its own
  `_source_url` and `_fetched_at`. A null LEI has its reason in `lei_note`.
  `entity_id` is the value of every `provider` and `company` column, so join
  on it. Tables that carry `cik` or `ticker` join on those too.
- `entity_securities` gains `mic`, `figi`, and `disclosed_in`, the filing that
  discloses a parent or an investor. It also gains a row for Alphabet’s stake
  in Anthropic, from the note purchase agreements in Anthropic’s S-1/A.
- `/api/identifiers` serves both tables, and the MCP server has a
  `get_identifiers` tool.
- The data dictionary now gives each table its grain, update cadence, event
  and knowledge time columns, where its history starts, the identifier
  columns to join on, and whether it can be used commercially.

## 1.3.0 (2026-11-05)

New: every bulk file is also a Parquet file. No table columns changed.

- Each manifest entry gains `parquet`: the URL, rows, bytes, SHA-256, build
  time and schema version of `/export/bulk/<recent|full>/<table>.parquet`.
  It has the same rows and columns as the CSV, in the same order.
- Columns are typed by the data dictionary: text as UTF-8 strings, integers as
  INT64, numbers as DOUBLE, dates as DATE, booleans as BOOLEAN, JSON as JSON,
  and timestamps as UTC instants in microseconds (`TIMESTAMP` with
  `isAdjustedToUTC`). A vendor timestamp's offset is kept in the CSV and JSON
  exports only. Cells are verbatim: the apostrophe the CSV puts before a cell
  a spreadsheet would run as a formula isn't there.
- Compressed with zstd. Each file's key-value metadata has
  `frontier_terminal.table`, `.history`, `.schema_version`, `.generated_at`,
  and `.license` (with `.license_older` where a `license` column labels rows).
  `archived_prices` and `archive_captures` keep CC BY-NC 4.0 on their older
  rows there too, with a key.
- Entries also gain `license_older` (what the `license` column labels rows
  older than the window) and `s3_key`. The keyed manifest gains `s3`.
- The bulk files answer `Range` requests, so a Parquet reader can fetch the
  footer and the columns it needs.
- Licensees can read the full-history files over S3 (Cloudflare R2) with
  read-only credentials issued with their key. The bucket holds
  `full/<table>.csv.gz`, `full/<table>.parquet` and `manifest.json`.

## 1.2.0 (2026-11-04)

Two new tables for API price history from before we watched the labs, read
from the Internet Archive's copies of each lab's own pricing page:

- `archived_prices`: one row per SKU per copy we could read, keyed like the
  live prices. `source_url` is the copy, `captured_at` when the Archive saw
  the page, `fetched_at` when we read the copy, and `basis` is always
  `archived`.
- `archive_captures`: every copy the backfill considered, read or skipped
  with the reason.

## 1.1.0 (2026-11-04)

New: alert webhooks. We POST each new alert at or above the
severity you chose to an https URL you give us. The body is versioned like the
exports, and its `schema_version` field is this one.

- `alert` has the columns of the `alerts` table except `change_ids`, plus
  `permalink`, `source_urls` and `change_count`. `alert.changes` holds the
  cited rows of the `changes` table (up to 100, all of them on the permalink).
- `license` is the same license split a request with your key gets.
- `event`, `delivery_id` and `sent_at` sit beside them, inside the signed body.
- No table columns changed.

## 1.0.0 (2026-11-04)

First versioned schema. Every export, bulk file, and API response states its
`schema_version` from here on.

- Every table keeps the columns it had. The data dictionary lists them.
- A full-history export (`?history=full`) adds a `license` column before
  `source_url`. A rebuilt export (`?as_of=`) adds `as_of_verified` to a table
  of current rows. Neither changes the default columns.
- New: the bulk feed (`/export/bulk/manifest.json`), one gzipped CSV per table,
  rebuilt daily.
