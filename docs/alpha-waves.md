# Alpha program — signal waves

## Summary

The alpha program grades every series the terminal stores against the stocks it should lead (`layers/signals`, `/signals`). The harness and scorecard exist (#686, #704). This doc lists the datasets still to register, in waves, each wave one PR. The owner approved wave 1 on 2026-11-23 (see [Decisions](#decisions-owner-2026-11-23)); later waves wait on the open decisions at the end.

A graded signal is a test of understanding, not a trade. The scorecard publishes correlations and mean abnormal returns, never prices, and says "research, not investment advice" beside them. Companies under the $10B floor stay out, and no source joins without its terms checked (`docs/source-audit.md`).

## Wave 0: the price backfill (checked 2026-11-23)

**Landed.** Production's scorecard (`GET /api/signals`) on 2026-11-23 shows `tests: 999` and `prices_through: 2026-11-20`, against `tests: 0` and `2024-06-28` on 2026-11-21. In D1 (`market_bars`, read-only SELECTs):

| Dataset | Sessions | Symbols | Rows |
| --- | --- | --- | --- |
| `XNAS.ITCH` | 2018-05-01 to 2024-06-28 | 43 | 54,990 |
| `EQUS.SUMMARY` | 2024-07-01 to 2026-11-20 | 49 | 27,945 |

SPY runs 2018-05-01 to 2026-11-20 (2,153 sessions), so the calendar starts at `ITCH_FROM`. Five symbols have no Nasdaq rows because they listed after 2024-06 (ANT, CBRS, CRWV, GLXY, NBIS); their fetch rows record `rows: 0`, as intended. QQQ has no Nasdaq backfill: it is a benchmark, and abnormal returns are measured against SPY, so nothing reads it before 2024-07. The one `market_pull_failed` event (2026-11-21 06:45Z) was a Databento 504 on `EQUS.SUMMARY`; the next run filled the gap. No fix is needed.

## What a series must give the harness

From `registry.ts` › `SignalDef` and `sources.ts`:

- **A date the public could act on.** `available_after_days` after each period, or the event's own timestamp. Returns are measured from the first session after it, so a series that restates its past (Epoch's site timelines, a backfilled count) must be read as it stood then, or labelled retrospective.
- **Tickers in `MARKET_SYMBOLS`.** That list is the listed universe, already cut at the $10B floor. A counterparty outside it is dropped, not added.
- **A direction and a test.** `lead_lag` correlates each period's change with forward abnormal returns at 1, 5, 20 and 60 sessions; `event` averages the abnormal return after each event, `signed` by its value.
- **Enough history.** Lead-lag needs 20 periods in sample and 10 out; an event series needs 8 and 4. The newest third is held out.
- **A short ticker list.** Every cell is a test. The scorecard corrected for all of them at once (999 tests on 2026-11-23, Bonferroni bar 5.0e-5); from wave 1 each wave is also corrected as its own family (see Decisions). From 2026-12-01 a bar counts held-out results only (see [the 2026-12-01 check](#what-the-scorecard-can-detect-checked-2026-12-01)).
- **Or events from many companies.** A pooled series gives one event a company a date, each measured on its own stock, and gets one result a horizon (`harness.ts` › `pooledEventStudy`). That is the only shape where more companies means more independent observations.

## The waves

| Wave | Dataset | Hypothesis (tickers, direction, horizon) | Build | Blocker |
| --- | --- | --- | --- | --- |
| 1 | Hyperscaler capex, as first filed | Capex growth leads NVDA, AVGO, AMD, ANET, up, 20–60 days | New source kind on stored `filed_facts` | None |
| 1 | Remaining performance obligations, as first filed | Backlog growth leads the filer's own stock, up, 20–60 days | Same source kind | None |
| 2 | Archived open roles (Internet Archive) | Hiring growth leads the lab's tickers, up, 20 days | Registered 2026-12-01 | None |
| 2 | Archived GPU rental prices | Lambda's H100 price leads NVDA, CRWV, NBIS, ORCL, up, 20 days | Registered 2026-12-01 | None |
| 2 | Archived status-page incidents | Incident count leads the lab's tickers, either way, 20 days | Registered 2026-12-01 | None |
| 2 | Ramp AI Index, any AI product | Overall adoption leads MSFT, GOOGL, AMZN, up, 20 days | Registered 2026-12-01 | None |
| 3 | Press-reported compute deals | First report of a deal lifts the named counterparty, 1–20 days | Event dedup plus a per-event-ticker test in the harness | None, but the largest build |
| 3 | Press-reported rounds and valuations | A valuation step-up lifts the lab's stakeholders, 1–20 days | Same dedup | None |
| 4 | GitHub agent pull requests | PR volume leads the agent's lab tickers, up, 20–60 days | Registry entries | The backfill reaches its floor (mid-December) |
| 4 | Earnings-release dates | Re-dates wave 1 from the 10-Q to the release | Small EDGAR reader | None |
| Release | Revenue against call guidance, dated at the earnings 8-K, every guided company pooled | A larger beat than the company's usual one lifts its stock into the release (5 days) and after it (5, 20, 60 days) | Registered 2026-12-01 | None |
| Release, timed | The same surprise, and revenue guidance raised or cut, on the session that first trades the release, less the other stocks we price | Rises that session (1 day) and after its close (20 days) | Registered 2026-12-01; `call_documents.accepted_at` | The reader fills the times over about a day |
| xAI, SpaceX | xAI's open roles on SpaceX's board, by month | Hiring growth leads NVDA, DELL, SMCI, up, 20 days | Registered 2026-12-09 | About two and a half years of months |
| Blocked | Six TWSE monthly-revenue series | Taiwan ODM revenue leads NVDA, SMCI, DELL, HPE | Registered; one month each | TWSE consent (request unsent) |
| Blocked | KCS 10- and 20-day chip exports | Early exports lead MU, NVDA | Registered; no rows | KCS petition (unsent) |
| Blocked | Cloudflare (npm `wrangler`, careers, revenue) | Developer adoption leads NET | Stored | Owner: add NET to the listed universe |

### Wave 1: SEC filed facts

`filed_facts` holds every quarter since 2017 as filed, and the filings are US government works under fair access (`docs/source-audit.md`, 2026-11-04 hyperscaler addendum). With prices from 2018-05, each filer gives about 33 quarters, enough for 20 in sample and 10 out.

- **Hyperscaler capex.** `PaymentsToAcquirePropertyPlantAndEquipment` for MSFT, GOOGL, META, ORCL; `PaymentsToAcquireProductiveAssets` for AMZN. Two series to keep the test count down: the four calendar-quarter filers summed, and Oracle alone (its quarters end a month earlier). Year-on-year log change, tested against NVDA, AVGO, AMD, ANET, the basket `guidance-capex-surprise-*` already uses. That series had 1 to 6 events per filer and was retired on 2026-12-03; this one has 33 quarters.
- **Remaining performance obligations.** `RevenueRemainingPerformanceObligation` for MSFT, GOOGL, AMZN, ORCL (2019 on), and HPE, CIEN. Quarter-on-quarter log change against the filer's own ticker, plus NVDA for the four hyperscalers. The question is whether backlog growth carries past the filing day.
- **Build.** A `filed_growth` source kind beside `filed_quarters`: facts with no member, cash-flow figures differenced from year-to-date to quarters (Q4 from the 10-K less nine months), each quarter as first filed. About 8 registry entries and their tests.
- **Caveat.** Each quarter is dated at its 10-Q or 10-K, which can trail the earnings release by a day (Alphabet, Amazon, Meta) or two weeks (Oracle). That never reads a number early, but it measures from after the release's own move, so it is conservative. Wave 4's release dates fix it.

### Wave 2: the Internet Archive histories

Registered 2026-12-01, before any run (`waves.ts` › `wave-2`), on the owner's decision that day that the harness may read archived rows. The three tables were filled as one-off backfills with `rights: not-cleared` (`docs/source-audit.md` addenda of 2026-11-05, 2026-11-20 and 2026-11-21). Their rows still reach nothing those verdicts list (the hiring floor, the median floor, the incident windows, alerts, the judge, theses). The harness publishes statistics only, as it does for the Databento prices.

A copy says what a page showed the day the Archive took it, which was public that day. So an archived point reads nothing ahead, though we read the copy back years later.

Every series is by month, and every cell is at 20 sessions. The plan said weekly and 20 to 60 days. The copies are too far apart for a weekly chain (OpenAI's board has 53 copies in 44 months), and at 60 sessions a monthly series' returns overlap three deep, which leaves about four held out. Counts below are from production on 2026-12-01, read with the loaders' own rules before the wave ran. No return was looked at.

- **Open roles** (`hiring-open-roles-<lab>-monthly`, up). Each month's last count on the archived copies of the lab's board, then on our own reads (`archive-series.ts` › `hiringWithArchive`). The archived board and the live one can be different boards (DeepMind's own against Google's careers site), so the copies stop a whole month before the month of our first read and no change crosses the join. Anthropic 41 monthly changes, Google 33, xAI 33, OpenAI 28. OpenAI is two short of the 30 a result needs and gets there as live months add. Against each lab's tickers. The weekly `hiring-open-roles-*` series stay as they are.
- **Incidents** (`incidents-monthly-<lab>`, either way). Incidents a lab's status feed listed each month, for the months the copies reach in full: a month partly out of reach would read as a quiet one. OpenAI 38 changes; Anthropic 21, which is too few and may stay so, since the series ends where our own reads of the feed begin. The sign is open (strain can mean demand past capacity, or an outage that costs customers), so a cell holds on either sign if the two samples agree. Google, xAI and DeepSeek have too few months or incidents to register.
- **Lambda's H100 price** (`gpu-h100-lambda-archived`, up). One provider alone, because a median over sparse copies moves when a provider's copies start or stop. 36 monthly changes, 5 of them not zero, so this is five price moves and little else. It ends where the live price record begins (2026-11-01).
- **Ramp, any AI product** (`ramp-ai-index-overall`, up). The share of US businesses on Ramp paying for any AI product, against MSFT, GOOGL and AMZN. The same recipe as the three lab series, another key. From 2026-12-03 its three cells wait for months: the series read Ramp's restated history until then (see [the audit](#every-series-checked-for-reading-ahead-2026-12-03)). The cell is as registered. Only the reading of the series was corrected, and none of its cells had held.

29 cells. Expect none to hold: with 9 to 13 held-out months a correlation has to reach about 0.8. What the wave buys is that these four datasets are tested at all, on the record, and that the monthly hiring series grow from here.

### Wave 3: press-reported figures

`reported_figures` holds headlines from GDELT (terms read, `gdelt-gkg`), back to 2023-01 since the archive scout of 2026-11-20. Stored per headline, so one deal appears dozens of times: Amazon's investment in Anthropic has 280 rows.

- **Compute deals.** `commitment` and `investment` rows whose counterparty maps to a ticker in `MARKET_SYMBOLS`: Oracle, CoreWeave, AMD, Nvidia, Amazon/AWS, Microsoft, Alphabet/Google, Dell, Akamai, TeraWulf, Meta, TSMC. The event is the first headline per (lab, counterparty, metric) after 30 days without one. SoftBank, Disney, Tesla, Lambda, Nscale and SB Energy fall outside the universe. Each counterparty has only a few deals, so the test pools them: the abnormal return of each event's own counterparty. The harness tests a fixed ticker list per series today, so this needs a per-event ticker.
- **Rounds and valuations.** `funding` and `valuation` rows per lab, signed by the step from the last reported valuation, against the lab's tickers (MSFT for OpenAI, AMZN and GOOGL for Anthropic). Same dedup, no harness change.
- **Why third.** The dedup decides what an "event" is, and the scorecard inherits that choice, so it deserves its own review.

### Wave 4: waiting on time or a small fetcher

- **GitHub agent pull requests.** `github-prs-claude-code`, `-codex` and `-jules` are walking back to their launch floors (2025-02-24, 2025-05-16, 2025-05-20) at about 24 days a day from 2026-11-20, done around mid-December. Then weekly sums against each lab's tickers: three entries. Rows are retrospective counts and `not-cleared`, so this shares wave 2's rights decision.
- **Earnings-release dates.** The `8-K` item 2.02 date for each quarter from EDGAR submissions, a source already read, so wave 1 can be dated at the release.

### Wave release: revenue against guidance, pooled

Registered 2026-12-01, before any run (`waves.ts` › `wave-release`). No result for either series existed when this was written.

- **The data.** `guidance_resolutions` (revenue only) joined to its guidance. One event a company a release: the newest guidance given before the release, for the shortest period it settles.
- **The date.** The earnings 8-K (item 2.02) filed after the period ended, from `call_documents`, which the call reader already fills. The per-company `guidance-surprise-*` series were dated at the 10-Q or 10-K and were retired later the same day (see the decisions of 2026-12-01).
- **The surprise.** The error against the guided midpoint less the median of that company's earlier errors (at least four). The companies read so far beat their own revenue guidance by a median of 2.2% (619 settled figures on 2026-11-25, from the forward calls' inputs), so a plain beat is expected and only a larger one is news.
- **Two series, four cells.** `release-surprise-revenue` runs from the close before the release date, at 5 days, which covers a release before the open or after the close. It holds the market's own reaction, so it checks that the sign means something. `release-drift-revenue` runs from the close of the session after the release date, at 5, 20 and 60 days. That is the part a reader could have acted on. Both predicted up.
- **The statistic.** Each event's abnormal return is signed by its surprise and averaged within its calendar quarter. The test is across quarter means, with the newest third of quarters held out. Companies report in the same weeks and their stocks move together, so a season counts once.
- **What to expect.** The per-company series hold 523 filing days from 2018 on, so about 30 quarters, 10 of them held out. At the wave's bar (0.05 / 4) the held-out quarter means need a t of about 3.1. The reaction cell can get there if the average signed move is around 2%. Published studies find the drift after an earnings surprise small in large companies, smaller than this sample can confirm. A null on drift is the likely result and is worth having.
- **Not done.** We don't store the time of day a release was filed. The two entry points are chosen so neither needs it.

### Wave release, timed: surprise and guidance revisions

Registered 2026-12-01, after the release wave's first run and before any run of its own (`waves.ts` › `wave-release-timed`).

**What had been seen.** The release wave ran on 2026-12-01 (448 events, 2019-04 to 2026-11). Its 5-day reaction read +2.7% in sample (p 0.013) and +2.9% held out (p 0.018), against a bar of 0.0125, so it didn't hold. Its three drift cells were null. The 1-day reaction read +0.5% and +1.0%, which fits most releases landing after the close: the session after the release date holds the move, and a 1-day window from the close before the date misses it. This wave measures the same surprise more sharply, so its surprise cells are not an independent confirmation of the release wave. The revision cells are new: no revision series had been run.

Three changes from the release wave:

- **The session that first trades the release.** `call_documents.accepted_at` keeps when EDGAR accepted each earnings 8-K, in UTC (the submissions feed's `acceptanceDateTime`; the fixtures show 16:01 to 16:47 Eastern for Meta, Amazon, Oracle and Alphabet). An event is dated to its Eastern date when accepted before 16:00, else the day after (`release-surprise.ts` › `reactionSession`). A release with no time on record gives no event. The call reader fills the times for filings already stored as it comes back round to each company, three an hour.
- **Returns less the other stocks we price.** The equal-weight average of every other stock in the panel over the same sessions, in place of SPY (`harness.ts` › `UNIVERSE`). Nearly every company here moves with the rest of the AI trade, and SPY leaves that shared move in as noise.
- **Guidance revisions.** One event a company a call: the revenue midpoint it guided for a period against the midpoint it gave for the same period on its call before, positive for a raise (`release-surprise.ts` › `guidanceRevisions`). Same period, same unit, a range or an about. A reaffirmed figure is no event, and a dollar midpoint that moves by more than half is treated as a different measure. Where one call revises a year and a quarter, the year counts. It isn't adjusted for a company's habit of raising.

Four cells, all predicted up, at the wave's bar of 0.05 / 4:

| Series | From | Horizon |
| --- | --- | --- |
| `release-timed-surprise-revenue` | The close before the session that first trades the release | 1 day |
| `release-timed-drift-revenue` | That session's close | 20 days |
| `guidance-revision-revenue` | The close before the session that first trades the release | 1 day |
| `guidance-revision-drift-revenue` | That session's close | 20 days |

What to expect: both 1-day cells have a fair chance once the times are filled. Both drift cells are likely null, as the release wave's were. Until the reader has filled the times (about a day after deploy) the series are short and read as waiting or thin.

### Wave xai-spacex: xAI hiring on SpaceX's board

Registered 2026-12-09 (`waves.ts` › `wave-xai-spacex`). xAI's own Greenhouse board has answered 404 since 2026-12-01. From 2026-12-03 we read xAI's roles on SpaceX's combined board, kept where SpaceX labels them `SpaceXSI`, a label that also covers X. That is another population, and job ids didn't carry over. Wave 2's xAI cell kept reading under the same id, Archive copies of xAI's own board joined to SpaceX's counts, which mixed the two.

Now `hiring-open-roles-xai` and `hiring-open-roles-xai-monthly` read only xAI's own board, to its last read on 2026-12-03, and are retired. Wave 2's xAI cell stays in wave 2 and its count, frozen on that board. The new series, `hiring-open-roles-xai-spacex` and `-monthly`, start on 2026-12-03, and this wave registers the monthly one on wave 2's tickers. It is a new cell, not a continuation. A monthly series needs about 30 months before it can be tested.

### Not testable yet

- **Epoch AI data centers** (CC BY 4.0, 2018-12 on). The timelines are today's knowledge of past build-outs, and vintages are stored only from 2026-11-04. Testing it now would read the future. It becomes testable once a year or so of vintages exist.
- **GDELT mention volume.** Mentions are pruned after 15 days (`MENTION_RETAIN_DAYS`), so no history accrues. A daily count per lab would have to be kept first.
- **Posted pay, rate limits for the other labs, newsrooms, CoreWeave active power, Alphabet tokens.** Weeks to quarters of history; the registered ones grade themselves as they grow.

### Cut, and why

Kalshi, Polymarket, Ornn, AWS Capacity Blocks, Vast.ai, Vercel's leaderboards and Artificial Analysis are cut on their terms (`docs/source-audit.md`). AWS and Azure spot history need a signed-in account. Fastly is under the floor.

## What the scorecard can detect (checked 2026-12-01)

Production's run of 2026-11-30 (`GET /api/signals`, closes through 2026-11-27): 153 series, 542 held-out results, none clears.

- **The results look like chance.** 18 held-out p-values are under 0.05 where chance alone gives about 27. The held-out sign matches the in-sample sign in 252 of 520 cells. Of 13 cells under 0.05 in sample, none is under 0.05 held out with the same sign.
- **The bar is out of reach at these sample sizes.** With 30 held-out weeks a correlation has to reach about 0.65 to clear the all-tests bar (0.05 / 542), and wave 1's cells, with 10 to 12 held-out quarters, need about 0.8 at the wave's own bar (0.05 / 20). Correlations between a public series and later returns are usually under 0.1. "Doesn't clear" on this page means "can't tell yet" for every lead-lag series we hold.
- **More history is the only fix for a single series.** Pooling series that share dates adds no independent observations. Pooling events from many companies does, which is the release wave above.

Changed on 2026-12-01, for every series and wave:

- **A bar divides 0.05 by held-out results only.** Only a held-out p is compared with a bar, so in-sample results were never tests. The all-tests divisor went from 1,148 to 542 on the run above, and wave 1's from 48 to 20. No cell's verdict changed.
- **The hold-out split is each ticker's own.** It was the newest third of the series' dates, so a stock listed late (GEV, CRWV, NBIS) had every observation in the hold-out and nothing in sample to agree with. No wave 1 or credit cell is on such a ticker.
- **A wave table prints an event cell as a mean return.** It printed every estimate as a correlation.

Left as it is: Bonferroni within each wave (a wave of four cells loses little to it, and it keeps the claim simple), the held-out third, and every registered wave's cells.

## What has held so far (checked 2026-12-03)

Runs of 2026-12-02 and 2026-12-03, closes through 2026-12-02. One registered cell holds: `release-timed-surprise-revenue` at 1 day, +2.6% in sample (p 0.003) and +2.8% held out (p 0.0004) over 449 releases, at the timed wave's bar of 0.0125. It doesn't clear the all-tests bar. It is the market's move on the session that first trades the release, so it shows the surprise is news the market prices that day. The 20-day cell from that session's close is null (−1.2% held out, p 0.28), so nothing here leads a stock. No other cell in any wave holds.

## The harness over noise (checked 2026-12-03)

Until this date nobody had run the harness on data with nothing in it. `layers/signals/test/signals-calibration.test.ts` now does, on every build: series made with no relation to the returns they are tested against, over a made-up market with a shared sector factor, fat tails and clustered volatility. A p-value under 0.05 should turn up about one time in twenty.

What it found, as the harness stood:

| Statistic | p < 0.05 over noise | Verdict |
| --- | --- | --- |
| Pooled events, by calendar quarter (every horizon, either benchmark) | 3.9% to 6.0% | Sound. The one result that holds rests on this. |
| A series where returns don't overlap (weekly at 1 and 5 days, monthly to 20, quarterly) | 3.1% to 6.8% | Sound |
| A series where returns overlap (weekly at 20 and 60 days, monthly at 60) | 0 of 960, every case | Broken: could never pass |
| Signed events on one stock at 60 days | about 1% | Too strict |
| Unsigned events on one stock at 20 and 60 days | 7% to 7.7% | A little too easy |

The cause was the overlap correction. It cut every sample to n × spacing / h, which is right for a plain mean and far too much for a correlation: overlapping returns cost sample only as far as the signal's own changes repeat from one observation to the next. That explains what the 2026-12-01 check saw without explaining it (18 p-values under 0.05 where chance gives 27).

Changed (`harness.ts` › `overlapInflation`): the sample is shrunk by as much of the overlap as the weights on the returns repeat (the signal's changes for a correlation, the events' signs for a signed mean, all of it for a plain mean), measured two ways with the stricter one kept. Over the same noise every statistic now finds 0.4% to 6.8%, averaging 4.4%. It still leans strict at 60 days, and nothing is easy.

What this changes on the page: every single-series cell whose horizon is longer than its spacing, and signed events on one stock. Those cells get larger test statistics than before. No registered wave cell is among them today: wave 1 is quarterly, wave 2 is monthly at 20 days, the pooled waves are tested across quarter means, and the per-issuer credit cells are too thin for a number.

A second placebo runs on the real returns, which the test above can't reach. Each run redraws every pooled event's sign at random 2,000 times, on the same events, stocks and days, and reports how often the shuffled result was as far from zero as the real one (`harness.ts` › `pooledPermutation`, `permutation` on each pooled series). It assumes nothing about how returns are distributed or move together. If the timed reaction is real, almost no shuffle will match it.

## Every series checked for reading ahead (2026-12-03)

The first rule above is that a series is read as it stood when it was public. Every loader in `sources.ts` was checked against it on 2026-12-03.

| Series | How it is dated | Verdict |
| --- | --- | --- |
| Filed facts (wave 1, filed revenue, filed quarters) | The first filing to state each quarter. A later filing's comparative is never read. | Sound |
| Releases, surprises, guidance revisions | EDGAR's acceptance time, and the session that first trades it | Sound |
| Taiwan revenue, Korea exports | The first release to state each month, at its own release time | Sound |
| ERCOT large loads | Each figure as first stated | Sound |
| Open roles, GPU prices, probe strain, OpenRouter share, launches, price changes, rate limits | Our own reads, dated the day we read them, and Archive copies dated the day they were taken | Sound |
| npm and PyPI downloads | A day's count, a day later. We know of no revision to a past day. | Sound |
| Press against filings | The filing's first date | Sound |
| Credit repricings | The day the term sheet was filed | Sound |
| Alphabet's token counts | The day of the release that stated each | Sound |
| **Ramp AI Index** (4 series) | Read today's history, which Ramp restates between releases. October 2025's Anthropic rate went from 14.3% as published to 16.65%. | **Wrong, fixed** |
| **Grid load** (EIA) | EIA revises past days and we keep only the newest value | **Retrospective, labelled** |

**Ramp.** Each month now counts at the value its first release gave it, public the day we read that release (`sources.ts` › `firstPublished`, from the vintages the recipe stores under `<key>@<date first seen>`). Our first vintage is 2026-11-11, and it can't say what any earlier month first read, so those months give no point. The four series restart from there and read "waiting" for about two and a half years, the time a monthly series needs for 30 changes. That is the honest cost: the history we had was not the history anyone could have traded on. No Ramp cell had held, so no result is withdrawn.

**Grid load.** The old values are gone, so this can't be rebuilt. We haven't measured how far the revisions move a month's change on the year. The series are in no wave, and each one's source line now says it reads EIA's files as they stand. A grid cell is not evidence of a lead until the store keeps first values.

**Retired the same day:** the four `guidance-capex-surprise-*` series. Like the 41 retired on 2026-12-01 they dated a miss at the 10-Q, after the release, and with 1 to 6 events a company they were years from a test. They were in no wave. Wave 1's capex series ask the question with 33 quarters.

## The method is frozen (owner, 2026-12-03)

The owner's instruction: get it right now, then let it sit. With the audit above and the noise test passing, the method stops changing. Reading results as they come in is the work from here.

Settled, and not reopened by a result:

- **The hold-out stays** for every series, registered or not. Testing a registered wave on its whole sample would add power, and the rule would be chosen knowing which cells it helps.
- **Each wave keeps its own bar,** beside the all-tests bar. No bar across waves is added: a wave that misses doesn't raise the bar for the next, and the page shows every wave so a reader can count them.
- **The all-tests grid keeps SPY** as its benchmark. It is exploration, and changing its benchmark now would be choosing one after seeing the grid.
- **Registered waves are never edited.** A better idea is a new wave, registered before it runs.
- **The overlap correction, the quarter-clustered pooled test and the sign shuffle** stay as they are.

What reopens the method, and nothing else does:

1. `signals-calibration.test.ts` fails, or the sign shuffle on real returns disagrees with a pooled p-value by an order of magnitude.
2. A series is found to read a value before it was public. The fix is to that series' reading, as with Ramp, and its results before the fix are withdrawn.
3. A licence changes what may be read or shown (Databento, TWSE, KCS, the Archive).

What isn't a method change, and goes on: registering a new wave, adding a series, more history arriving, and settling forward calls.

## No wave is removed

Asked on 2026-12-03 whether badly designed waves should go. They stay. A wave was written down before it ran so that its misses would be on the record with its hits. Taking one out after it came back null would leave a page that shows only what worked.

Two things are done instead (`waves.ts`):

- **Every wave has a note**, shown on its panel, that says what a cell that holds does and doesn't show, and where the design is weak. A cell that starts before an event holds the market's own reaction to it, and the note says so.
- **A wave is marked replaced** when a later wave asks the same question with a better measurement. It keeps running as registered and is shown after the current ones. Two are: `wave-release` (replaced by `wave-release-timed`, which knows the session that traded each release) and `wave-credit` (replaced by `wave-credit-pooled`, since no issuer has the deals to test alone).

Where the designs are weak, plainly:

- **Wave 1** dates each quarter at the 10-Q, after the release, and has 10 to 12 held-out quarters.
- **Wave 2** has 9 to 13 held-out months. Lambda's price moved in 5 of 36 months, and Anthropic's incident series can't reach a test.
- **The per-issuer credit wave** could never be tested: no issuer has 12 deals.
- **The revision cells** of the timed wave rest on about 65 events and treat every raise as news, though some companies raise most quarters.

## The record is tamper-evident (2026-12-09)

A review of the record on 2026-12-09 found it could be read as p-hacking by deletion: retired series had left the page and the divisor, the bars counted only results with enough sample, the held-out cut moved with every run, and nothing but a sentence stopped a registered cell from being edited. Changed:

- **Retired series stay.** The 41 `guidance-surprise-<ticker>` series (retired 2026-12-01) and the four `guidance-capex-surprise-*` (2026-12-03) are back in the registry with a `retired` day and reason. They keep running, sit folded under Retired on /signals, carry `retired` in `/api/signals` and `get_signals`, and count in the all-tests divisor.
- **The bars divide by registered cells.** A wave's bar is 0.05 over every cell it registered, with a result or not, and the all-tests bar is 0.05 over every cell of every series, retired ones included. Before, both counted only held-out results with enough sample, so a bar started loose and tightened as data arrived. On the run of 2026-12-09:

  | Wave | Cells | Before | After |
  | --- | --- | --- | --- |
  | 1 | 36 | 0.05 / 24 = 0.0021 | 0.05 / 36 = 0.0014 |
  | 2 | 29 | 0.05 / 14 = 0.0036 | 0.05 / 29 = 0.0017 |
  | release | 4 | 0.0125 | 0.0125 |
  | release, timed | 4 | 0.0125 | 0.0125 |
  | credit, pooled | 2 | 0.025 | 0.025 |
  | credit, per issuer | 12 | none (no result) | 0.05 / 12 = 0.0042 |
  | xAI on SpaceX's board | 3 | new | 0.05 / 3 = 0.017 |
  | All tests | 1,532 | 0.05 / 596 = 0.000084 | 0.05 / 1,532 = 0.000033 |

  No cell's verdict changed: the one that holds (`release-timed-surprise-revenue`, 1 day, p 0.0004) is in a wave whose count didn't move.
- **A wave's cut is frozen.** A series a wave registered splits where its newest third began on the wave's registration day, and everything after is held out, so new figures only add to the held-out sample (`harness.ts` › `holdoutFrom`). A series registered before it had history (Ramp, xAI on SpaceX's board) keeps its first in-sample minimum in sample. A series in no wave still splits again on every run: it is exploration. The harness reruns daily, so a p is the latest of repeated reads of a growing sample; nothing stops at the first read under a bar, and the Methods tab says so.
- **Registered waves are locked.** `waves.lock.json` holds each wave's registration day, the pull request and commit that registered it, and a hash of its cells. `series.lock.json` lists every series id ever registered with the day it was retired. `signals-lock.test.ts` fails when a registered cell changes, a wave or a series is removed, or a retired series comes back. Every wave's cells were checked against the commit that registered them: none had changed. `/api/signals` serves each wave's `commit` and `pr`.
- **The noise test's ceiling is per statistic.** It was 8% for every statistic at a nominal 5%. It is now three binomial standard errors over 5% at each statistic's count (7.1% at 960 results, 8.0% at 480), and the same for the 1% tail. The highest over noise is 6.8%.
- **xAI's hiring cell is split** (see the wave above).

## Decisions (owner, 2026-12-01)

- **Fix what the check found.** The three changes above and the release wave.
- **Retire the 41 per-company `guidance-surprise-<ticker>` series.** They dated each event at the 10-Q or 10-K, after the market had the number, and averaged revenue, capex and margin errors into one sign. They were in no wave. The pooled release series replace them, and their ids are never reused. The four `guidance-capex-surprise-*` series stayed then and were retired on 2026-12-03 for the same dating.
- **The page leads with the waves.** `/signals` opens with a table of every wave, then each wave's cells, then every series against every ticker and horizon. The all-tests grid is exploration: nothing in it was predicted first, and at these sample sizes almost nothing in it can clear.
- **Pool the credit wave.** `wave-credit-pooled`, registered 2026-12-01 before any run: every priced term-sheet issuer's repricing events at once, each on its own stock (`docs/credit-rerating.md` › The signal). The per-issuer `wave-credit` stays as registered.
- **The harness may read archived rows.** Open roles, GPU prices and incidents from the Internet Archive, and Ramp's overall key: wave 2, registered the same day by month and at 20 sessions where the plan said weekly and 20 to 60 (the wave's section says why). The harness publishes statistics only, and the rows reach nothing else they didn't already.
- **TWSE consent and the KCS petition: not for now.** Their series stay registered and empty.
- **Build the timed wave.** Acceptance times, returns less the other stocks we price, and guidance revisions, as one wave registered before it runs. Testing a registered wave on its whole sample was raised and not taken up: the release wave's result was already known, and the rule would have been chosen with it in view.

## Decisions (owner, 2026-11-23)

- **Wave 1 is approved as written.** Capex growth and remaining performance obligations from stored `filed_facts`, through a new `filed_growth` source kind, tested against NVDA, AVGO, AMD, ANET and each filer's own stock. Quarters are dated at the 10-Q or 10-K, with the understatement caveat kept; wave 4 re-dates them to the release.
- **Each wave is its own family, registered first.** A wave's hypotheses (series, direction, horizon, tickers) are committed before the code that tests them, and its p-values are corrected within that wave. The scorecard keeps the all-tests bar beside each wave's, so nothing reads better than it is.
- **Archived rows: decided when wave 2 comes.** Until then the harness reads no `basis: archived` row. The verdicts it turns on: open roles, GPU prices and incidents are `not-cleared` one-off backfills (`docs/source-audit.md`, 2026-11-05, 2026-11-20, 2026-11-21); the GitHub counts are retrospective and `not-cleared` (2026-11-20); Ramp is `not-cleared` (2026-11-11) and already registered.

## Open decisions

1. **NET.** Add Cloudflare to the listed universe (and the Databento pull), so its stored series can be graded?
2. **What a press "event" is.** The 30-day dedup window. The pooled test wave 3 needs is built (`harness.ts` › `pooledEventStudy`).
3. ~~Whole-sample tests for registered waves.~~ Closed 2026-12-03: the hold-out stays (see [the freeze](#the-method-is-frozen-owner-2026-12-03)).
