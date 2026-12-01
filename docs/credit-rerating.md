# Credit re-rating

A plan for a `credit` dataset: how the market prices the debt behind the AI build, read from
the issuers' own SEC filings. The owner approved it on 2026-11-29 (see
[Decisions](#decisions-owner-2026-11-29)). Figures were read from EDGAR on 2026-11-29.

Built (2026-11-29): steps 1 to 6, in `layers/credit/`, reached at `/credit`, `/api/credit` and
`get_credit`. Also built: the off-balance-sheet obligations the same companies state in
their 10-Qs, 10-Ks and 20-Fs (`layers/credit/server/obligations.ts`, `/api/credit/obligations`,
`get_off_balance_obligations`, the `off_balance_obligations` export and the `off-balance-floor`
alert, audited in `docs/source-audit.md`). Not built: step 7 (DTCC) and step 8 (credit implied
from the stock price), both waiting on terms. Where the build differs from the plan below:

- **Its own task.** The reader is `credit:read`, hourly at :35, in its own invocation, not a
  side reader on the `filings` tick.
- **8-K notes never alert.** Their spread is derived from a coupon, so they are shown and
  exported, and the rule reads only term sheets.
- **Derived spreads are cautious.** A note gets one only when it is in USD, not an add-on, and
  sold at par or at a price the release doesn't state. CoreWeave's April 2026 add-on at 102%
  gets none.
- **The market median includes every issuer.** It is the median 5- or 10-year spread of every
  term sheet in the rating bucket over the 45 days to a date, five deals at least.
- **The rule reports the larger move.** On the real filings, Oracle's November deal is +160bp
  at 5 years and +165bp at 10, so its alert names the 10-year.
- **Signal, per company.** The repricing series is registered for ORCL, META, AMZN and AVGO,
  one series each (`wave-credit` in `waves.ts`), so the harness needs no change. The pooled
  test across companies still waits on the per-event ticker that wave 3 needs.

## Summary

The question is when debt in the AI build gets re-rated, and how we would know.

- **Agencies move last.** S&P cut Oracle one notch (BBB to BBB-) in July 2026. Over the same
  months Oracle's 5-year new-issue spread rose 160bp.
- **Credit default swaps move first, but we can't publish them.** CDS (credit default swap)
  levels come from Bloomberg, Markit and ICE, all licensed. The one free candidate, DTCC's
  public swap-price dashboard, needs a spike (step 0).
- **New-issue spreads are free, primary and ours.** Every registered bond deal files a pricing
  term sheet (Form FWP) on EDGAR. The term sheet states the spread over Treasuries for each
  tranche, the coupon, the size, the CUSIP and the issuer's ratings that day. It is a US
  government record, `rights: ours`.

The plan builds the new-issue record first, then an alert, then a baseline made from every
issuer's term sheets so a move can be told apart from the whole market moving. CDS and the
article's campus model come last, if at all.

## The article

"Mark to Swap: How the Market is Mispricing the AI Boom", Groundbreaker Research, 2026-11-20
(<https://www.groundbrkr.com/p/mark-to-swap-how-the-market-is-mispricing>). Free to read.
Its charts and its 25-campus appendix are images.

The argument, in short:

- Much of the build is leased campuses that never trade. What trades is the credit of the
  tenant or guarantor (Oracle, CoreWeave, Meta, NVIDIA, Microsoft).
- A leased campus is worth the present value of its lease. When the tenant's credit
  reprices, the campus loses value "whether or not the tenant ever misses a payment."
- Converted to ratings, 5-year CDS put the payers 4 to 7 notches below their agency ratings,
  5.3 on average. Oracle trades B+ (316bp), CoreWeave CCC- (1,145bp), NVIDIA BBB- (129bp),
  Meta BBB- (112bp), Microsoft A+ (48bp). Closes of 2026-11-17 to 19, from Bloomberg.
- The author calls the swap "this cycle's ABX", the 2006 subprime index that broke 13
  months after launch, before the agencies moved.
- The follow-up note (2026-11-25) has Oracle at 363bp and CoreWeave at 1,314bp.

Its method has three steps:

- **Default rate:** CDS divided by (1 minus 40% recovery) gives a rough annual default rate.
- **Implied rating:** Moody's Market Implied Ratings grid of median CDS by notch. The BBB-/BB+
  boundary is 134.6bp.
- **Cap rate:** 10-year Treasury, plus CDS / 0.6 × 0.5 (50% building recovery), plus 1.75
  points, calibrated to one Digital Realty deal.

The author lists the caveats: hedging flow widens swaps past a pure default estimate, the
building premium rests on one Northern Virginia sale, and no Oracle or CoreWeave campus has
traded to test the marks.

What we can use: the idea (watch the payers' credit, not the campuses), the list of payers,
and the warning that agencies lag. What we can't use: the CDS levels (Bloomberg's), the
appendix (an image) and the campus marks (a model with chosen inputs).

## What EDGAR already shows

EDGAR full-text search for `"spread to benchmark treasury"` in Form FWP finds 618 documents
filed in 2026 (fewer deals, since co-registrants each file a copy). These are the tracked
issuers' USD deals, read 2026-11-29:

| Issuer | Trade date | ~5-year | ~10-year | Ratings on the term sheet (Moody's / S&P) |
| --- | --- | --- | --- | --- |
| Oracle | 2026-02-02 | 2031s T+115 | 2036s T+170 | Baa2 neg / BBB neg |
| Oracle | 2026-11-02 | 2031s T+275 | (none; 2033s T+305) | Baa2 neg / BBB- stable |
| Meta | 2025-10-30 | 2030s T+50 | 2035s T+78 | Aa3 / AA- |
| Meta | 2026-04-30 | 2031s T+53 | 2036s T+90 | Aa3 / AA- |
| Meta | 2026-11-03 | 2031s T+110 | 2036s T+160 | Aa3 stable / AA- negative |
| NVIDIA | 2026-06-15 | 2031s T+35 | 2036s T+50 | Aa1 positive / AA stable |

Sources: Oracle `0001193125-26-033882` and `0001193125-26-443918`. Meta `0001193125-25-258837`,
`0001193125-26-197902` and `0001193125-26-445646`. NVIDIA `0001193125-26-271326`.

So in these two names the re-rating is already on file:

- Oracle's 5-year spread more than doubled in nine months while its S&P rating fell one notch.
- Meta's 10-year spread went from T+90 to T+160 in six months, double its level a year earlier,
  with no rating change. Only S&P's outlook moved.
- Meta's new-issue 5-year (T+110, 2026-11-03) sits beside the article's 5-year CDS (112bp,
  two weeks later). Bond spreads and CDS differ (the "basis"), but here they agree.

Three things the parser has to handle, seen in these files:

- **Two layouts.** Oracle lists each tranche as its own block. Meta and NVIDIA list each field
  once, with every tranche inside it ("2031 Notes: T + 110 basis points 2033 Notes: …").
- **Floating-rate tranches have no Treasury spread.** Oracle's February deal has eight tranches
  and seven spreads. Pair fields by tranche label, never by position.
- **Other currencies use other benchmarks.** Meta's euro deal (2026-11-04) states "Spread to
  Benchmark Security" over a Bund and a mid-swap yield. Store the currency and benchmark kind,
  and compare only like with like.

## Gaps

- **CoreWeave and most neoclouds file no term sheets.** CoreWeave has 0 FWP or 424B hits
  since 2025. Its notes are sold under Rule 144A (to institutions, unregistered), and so are
  most deals from Applied Digital, the miners and the campus vehicles. Their 8-K (item 1.01 or
  2.03, with the indenture) gives size, coupon and maturity but no spread. We can derive one
  as coupon minus the Treasury par yield at the same tenor on the pricing date. That
  approximation assumes the notes sold at par, so these rows are labelled `derived`.
  CoreWeave has 48 8-Ks naming "senior notes due" since 2025. Its pricing release of
  2026-09-18 (`0001769628-26-000432`, EX-99.1) lists its straight notes: 9.250% due 2030,
  9.000% and 9.750% due 2031, 9.625% and 8.500% due 2032. Convertible notes (2.875% due
  2033, 1.75% due 2031 and 2032) carry a low coupon because of the conversion option, so
  they get no spread.
- **The campus debt is mostly invisible.** Meta's Hyperion bonds, Stargate construction loans
  and similar vehicles are 144A or bank loans with no public filing. We show the payers'
  credit, which is the article's own point. The listed builders are the exception: their
  campus subsidiaries' secured notes file an 8-K pricing release that names the campus.
  Eleven did by 2026-11-29 (TeraWulf's WULF Compute, Cipher's Cipher Compute, Black Pearl and
  Stingray, Applied Digital's three ComputeCos, Galaxy's Helios II, Hut 8's River Bend and
  Beacon Point, Core Scientific's Finance I). `layers/credit/server/campuses.ts` ties each to
  its campus by the release's own sentence, and to the tenant and backstop the company's
  lease 8-K names (Fluidstack with Google behind it at Lake Mariner, Barber Lake and River
  Bend, CoreWeave at Ellendale). Seven fund a site Epoch lists, shown on `/power` and in
  `/api/datacenters`. Cipher's $333 million Barber Lake add-on of November 2025 filed only an
  8-K cover with no press-release exhibit, so the reader doesn't find it.
- **New issues are sparse.** Oracle priced twice in 2026 and NVIDIA once. A new-issue record
  says what the market charged on the day, not where the bonds trade now. That is why CDS
  and bond trade prices matter, and why step 0 checks the free ones.

## Sources

| Source | What it gives | Rights | Verdict |
| --- | --- | --- | --- |
| EDGAR FWP pricing term sheets (and 424B2/424B5 final supplements, for the rare deal with no FWP) | Spread, benchmark, coupon, size, maturity, CUSIP, ratings, trade date | `ours` | **Include.** The core of the dataset |
| EDGAR 8-K items 1.01/2.03 with indenture exhibits | Size, coupon and maturity of 144A notes and loans | `ours` | **Include.** Spread derived |
| US Treasury daily par yield curve (home.treasury.gov `daily-treasury-rates.csv`, keyless, read 2026-11-29: 10-year 4.94% on 2026-11-27) | Benchmark for derived spreads, and the 10-year | `upstream`, public domain | **Include** |
| Every issuer's FWPs (all of EDGAR, not just ours) | Our own investment-grade (IG) new-issue curve by rating and tenor, the baseline | `ours` | **Include, step 5** |
| ICE BofA OAS (option-adjusted spread) indices via FRED (e.g. `BAMLC0A4CBBB`, 1.24% on 2026-11-26) | Market-wide BBB and high-yield spread | FRED's note: "internal use only … not authorized … to publish." History starts 2023-11-28 | **Internal only**, like Databento. The harness may read it. No page, export or MCP tool |
| DTCC SBSDR public price dissemination (single-name CDS trades reported under SEC Reg SBSR) | CDS trade prints for ORCL, CRWV, META, NVDA | Unknown | **Spike, step 0.** `pddata.dtcc.com/ppd/secdashboard` returned a 503 sign-in error page from a cloud container. Try through the relay, then read the terms |
| FINRA TRACE | Bond trade prices | Free for non-commercial use only. Paid keys make us commercial. Redistributing delayed data is $2,000 to set up, $2,000 a year, and $1 per CUSIP a year (capped at $1,000) | **Cut on cost** (owner, 2026-11-29) |
| TRACE resellers (Cbonds, Xignite, QUODD) | The same trade prices | Licensed, redistribution extra | **Cut on cost** |
| Databento | No corporate bond data that we can find (its TRACE page is a glossary entry) | | **Not a source** for bonds |
| Credit implied from the stock price (Merton distance to default, from Databento daily bars and debt in `filed_facts`) | A daily credit reading for every listed payer, CoreWeave included | A model on Databento prices. Databento's derived-data terms aren't read yet | **Candidate, step 8.** Internal only until those terms are read |
| Agency press releases (Moody's, S&P, Fitch) | Rating actions | Publisher prose, `not-cleared` | **Cut.** We read the ratings the issuer prints on its own term sheet |
| Bloomberg, Markit, ICE CDS | CDS levels | Licensed | **Cut.** Link only |

Each included source gets a `docs/source-audit.md` addendum with its terms, robots.txt and
read date, and a `sources.yaml` entry with a new `credit` axis in `SourceAxis`. The entries go
in their own block (`credit_sources`, like `power_site_sources`), added in step 1 with the
reader. An entry under `sources:` would ride the survey tick as a lane with no parser.

## Issuers

Start with issuers we already hold CIKs for (`cik_whitelist`, `SUPPLIER_FILERS`, the security
master):

- **Term sheets:** Oracle, Meta, Microsoft, Alphabet, Amazon, NVIDIA, Broadcom, AMD.
- **144A via 8-K:** CoreWeave, Nebius (foreign filer, 6-K), Applied Digital, Core Scientific,
  Cipher, TeraWulf, Galaxy, Hut 8, IREN.
- **Also in (owner, 2026-11-29: any company that matters to the AI build):** Blue Owl,
  Digital Realty and Equinix. Each needs its CIK from `company_tickers_exchange.json`, and
  OWL, DLR and EQIX join `MARKET_SYMBOLS` and the Databento daily pull so the signal can
  test them. Daily bars for three symbols cost little.
- **Out:** SoftBank and the private labs and neoclouds (Lambda, Crusoe, Nscale), which file
  nothing with the SEC.

## Data model

A new `credit` layer: `uses: [core, companies]` (CIKs, the SEC fetch and pacing). The
companies layer is already the largest, and credit gets its own axis and page. Signals,
terminal and theses add `credit` to their `uses` when they read it.

Tables, in `layers/credit/server/db/tables/`, each with `provenance` and `raw_key`:

- **`debt_offerings`**, one row per deal: `cik`, `ticker`, `issuer`, `accession_no`, `form`,
  `trade_date`, `settlement_date`, `currency`, `ratings` (Moody's, S&P and Fitch, each with
  its outlook, as printed), `basis` (`term-sheet` | `8-k`).
- **`debt_tranches`**, one row per tranche: `offering_id`, `cusip`, `isin`, `principal`,
  `maturity`, `coupon`, `rate_type` (`fixed` | `floating`), `price_to_public`,
  `benchmark` (the Treasury or Bund named), `benchmark_yield`, `spread_bp`, `yield`,
  `tenor_years`, `spread_basis` (`stated` | `derived`), and `quote` (the term-sheet line it
  came from, verbatim).
- **`credit_reads`**, the fetch log, as `supplier_documents` does for the suppliers reader.
- **`treasury_par_curve`**, one row per date and tenor. Read only to derive 144A spreads.

The derived numbers are computed in queries, not stored:

- **Tenor-matched spread.** Each deal's spread at 5 and 10 years, interpolated between its own
  tranches. Where a deal has no tranche on both sides of a tenor, it shows the nearest and
  says so.
- **Re-rating.** The change in tenor-matched spread from the issuer's previous deal in the
  same currency, minus the change in the IG median over the same dates (step 5). Before
  step 5 exists, the raw change is shown with that caveat.
- **Rating gap (step 5).** The notch our new-issue curve implies for that spread, against
  the ratings printed on the same term sheet. The same idea as the article's notch gap, built
  from term sheets instead of Bloomberg's CDS.

## Surfaces

From `.claude/docs/surfaces.md`:

1. **Page** `/credit` (`layers/credit/app/pages/credit.vue`). Per issuer: tenor-matched spread
   by deal date at 5 and 10 years, the ratings printed on each term sheet, and a deal table
   with a link to each FWP. `publicPage`, `useSeo()`.
2. **Lab page and tear sheet.** Waived `not yet:` at first. Later, a "backers' credit" panel
   could follow the lab's parents and counterparties in `terminal-parents.ts` (Oracle and
   Microsoft for OpenAI, Amazon and Alphabet for Anthropic).
3. **MCP tool** `credit` (`get_new_issue_spreads`), on the same cache name as the route.
4. **Export** `debt_offerings` and `debt_tranches`, with dictionary entries, `EXPORT_HISTORY`,
   a schema release and `schema:lock`.
5. **Alert axis** `credit` (`AlertAxis`, `AXIS_DISPLAY`, `ENTITY_AXIS`, `entityTypeEnum`
   `debt_offering`), and a `termsOf` case so the track record can search press for the deal.
6. **Overview.** Not a headline at first.

## The alert

`new-issue-floor`, a rule with no model in the loop, run when the credit reader stores a deal.
It cites the new offering row and the previous one.

- **Notable:** a tracked issuer's tenor-matched spread is 50bp or more wider than its last
  deal in the same currency. After step 5, net of the IG median move.
- **Notable:** a rating or outlook printed on the term sheet differs from the last one.
- **Critical:** 100bp or more wider. Or a printed rating crosses BBB-/BB+, so the issuer is
  a fallen angel (now rated high yield).

On raw numbers, Oracle's 2026-11-02 deal (+160bp at 5 years, S&P from BBB to BBB-) and
Meta's 2026-11-03 deal (+57bp at 5 years, +70bp at 10, S&P outlook to negative) would both
have alerted. The thresholds are a first guess for the owner to set. The observation-alert
writer never writes `critical`, so this rule writes its own, like `filed-fact-floor`.

## The signal

Pre-registered in `layers/signals/server/signals/waves.ts` before the code that tests it,
as its own family:

- **Series** `credit-new-issue-reprice`: one event per deal, signed by the re-rating (wider
  is negative), tested against the issuer's own stock at 1, 5, 20 and 60 sessions.
- **Pooled across issuers.** No single issuer has enough deals for the event test (8 in
  sample, 4 out). `wave-credit-pooled`, registered 2026-12-01 before any run, tests every
  priced term-sheet issuer's events at once (ORCL, META, MSFT, GOOGL, AMZN, NVDA, AVGO, AMD),
  each on its own stock and less the other stocks we price, averaged by calendar quarter
  (`harness.ts` › `pooledEventStudy`). Two cells, both predicted down: 5 sessions from the
  close before the term sheet's filing day (`credit-reprice-pooled`), and 20 sessions from
  the close of the session after it (`credit-reprice-drift-pooled`). It needs 8 quarters
  with a deal in sample and 4 held out. On 2026-12-01 the four issuers tested alone had 17
  events between them.
- **Honest expectation.** Deals are announced intraday and priced that evening, so much of
  the move may be in the stock before the term sheet files. A null result is still a result.
- **Internal check.** The harness may also read ICE's BBB OAS to test whether a name's
  re-rating leads its stock beyond the market-wide move. It is never shown.

## Build order

Each step is one PR.

| Step | What | Size | Depends on |
| --- | --- | --- | --- |
| 0 | Source audit. Done 2026-11-29: FWP layouts, the Treasury curve, CoreWeave's 8-Ks, TRACE and Databento. Left: DTCC SBSDR through the relay, then the `docs/source-audit.md` addendum | S | None |
| 1 | `credit` layer, tables, the term-sheet parser (both layouts, floating tranches, non-USD), fixtures (the six filings above), the side reader on the `filings` tick (as `runSupplierReads`), backfill from 2018 for the eight IG issuers | M | 0 |
| 2 | `/api/credit`, the `/credit` page, MCP tool, export tables, waivers | M | 1 |
| 3 | `new-issue-floor` alert and its `termsOf` case | S | 1 |
| 4 | 144A deals from 8-K items 1.01/2.03 with derived spreads from the Treasury par curve | M | 1 |
| 5 | The IG curve: every issuer's FWP on EDGAR (a few hundred deals a year), median spread by printed rating and tenor, by month. Re-rating net of it, and the rating gap | L | 1 |
| 6 | Signal registration and the per-event ticker in the harness | M | 3, 5 |
| 7 | Only if step 0 clears it: DTCC CDS prints for the tracked names | M | 0 |
| 8 | Optional: credit implied from the stock price, internal until Databento's derived-data terms allow showing it | M | 1 |

Steps 1 to 3 answer the question on their own. Step 5 makes the answer fair, because it
separates "Oracle is being re-rated" from "every BBB issuer is paying more this month."

Not in the plan: the article's campus marks. They need lease terms we hold for few sites
(`layers/compute/server/curated/power-sites.json` quotes some, without rent), plus a recovery
and building premium we would be choosing. If wanted later, it belongs in `layers/theses` as a
"mark to new issue" claim, built on steps 1 and 5 and labelled a model.

## Decisions (owner, 2026-11-29)

- **Worth building.** Built only from free sources. No paid data.
- **Layer.** A new `credit` layer.
- **Thresholds.** As written: 50bp notable, 100bp or a fallen angel critical.
- **Licensed data.** May be read wherever its terms allow, and shown or distributed only as
  those terms allow. ICE OAS is read by the harness and never shown.
- **TRACE.** Cut on cost, resellers too.
- **Issuers.** Any company that matters to the AI build. Blue Owl, Digital Realty and
  Equinix are in.
- **Social posts.** Yes. A `critical` credit alert, a fallen angel included, posts to X and
  Bluesky like any other.

## Open

1. **DTCC.** Whether its public CDS trade reports can be fetched through the relay, and on
   what terms (step 0). Read 2026-11-29:
   - `pddata.dtcc.com/ppd/` answered 503 to two different cloud fetchers, so the relay is the
     likely way in. Adding the host to `RELAYED_HOSTS` is a production change, so it waits
     on the terms.
   - DTCC's rulebook (SEC exhibit HH-1, 2024, section 5.1.3) says single-name CDS prints are
     disseminated as soon as they are processed, with notional capped at $5 million. The
     rulebook binds the firms that report trades. It sets no terms for readers.
   - The reader terms are on the dashboard, which we couldn't load. A third-party client
     (`davidawad/cftc-rs`) says they allow "internal or personal use only" and "Do not
     redistribute raw data or derived records, prints, or aggregates." Its history starts
     2025-01-06 for the SEC feed. If that holds, DTCC is internal only, stricter than
     Databento, and step 7 shrinks to an internal check that new-issue spreads track CDS.
   - Next: read the terms on the dashboard itself, from the Mac mini.
2. **Databento's derived-data terms.** Whether a number computed from its prices (step 8)
   may be shown. Read 2026-11-29: `databento.com/terms` is a 404 and `/legal` renders no
   text. Its blog says historical (T+1) data needs no license "unless you plan to
   redistribute," and that some exchanges charge a redistribution fee even on historical
   data. No page we read defines derived data. `/signals` already shows statistics from
   these prices on the same untested reading. Next: ask Databento in writing whether a
   public site may show statistics computed from EQUS.SUMMARY and XNAS.ITCH daily bars,
   never the prices. Ask too whether Nasdaq's derived-data policy applies to XNAS.ITCH.

Not investment advice.
