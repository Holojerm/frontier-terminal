// The press reports and their scores against the filings: get_reported and
// get_ground_truth. Registered right after the companies layer's filing tools and
// before its exposure tools (server/registries/mcp-tools.ts).

import { z } from 'zod'

export function registerPressTools({ server, deps, read }: McpKit): void {
  server.registerTool(
    'get_reported',
    {
      title: 'Press-reported revenue, valuations and funding (unaudited)',
      description:
        'What press headlines say about each private lab’s revenue, revenue run-rate, valuation and funding: never a filing, and never mixed with get_revenue. ' +
        'Headlines come from GDELT’s files. Our judge model labels each figure a headline states, and a label is kept only when its amount and lab are in the headline as written. ' +
        'recent is every figure, newest first: lab, metric (revenue_run_rate, annualized or recurring; revenue, for a stated period; valuation; funding, one round; funding_total, raised to date), ' +
        'basis (reported, given as fact; sought, in talks or planned; projected, a forecast or target), ' +
        'currency, amount with amount_text as the headline writes it, period when the headline names one (else the figure is as of the report), title, outlet, url (the earliest copy), published_at ' +
        '(when GDELT first read it, not when the outlet published) and outlets (how many ran the same headline). ' +
        'An amount a headline gives only for comparison (up from $X a year ago) is left out, and revenue a headline gives as a run rate is listed as revenue_run_rate. ' +
        'series is per lab, metric, currency and period_kind, basis reported only. period_kind is what a revenue figure covers (month, quarter, half, nine-month, annual, run-rate), or null when the headline doesn’t say; null for other metrics. ' +
        'recent is the median, low and high of the reports in the 30 days up to the newest (from, to, reports), and is the figure to quote: latest is the newest report from any outlet. low and high leave out reports under a quarter of the median or over four times it; outside counts them. ' +
        'quarters has, per quarter of reporting, the median, low, high and number of distinct headlines. Revenue with no stated period has recent null and no quarters. ' +
        'rounds groups the funding headlines read as fact into rounds, newest first: per lab and currency, headlines whose amounts are within a quarter of each other and no more than 60 days apart. Each has amount (the median), low, high, reports (distinct headlines, at least two), first_reported, last_reported, in_talks_from (the earliest headline that put a round of that size in talks, or null), valuation (the median the same headlines state, or null), and its first and latest headline. filed is the preferred-stock sale the lab’s own registration filing states nearest the round (a cash sale, within a quarter of its amount, its months within 60 days of the reports), or null: series, start and end (the months), amount, approximate, the sentence verbatim, the filing, state (confirmed within get_ground_truth’s tolerance_pct, differs, or restated when first reported after a filing stated it) and error_pct. confirmed is true only for a confirmed round. OpenAI, Mistral, DeepSeek and Moonshot file nothing, so their rounds are always unconfirmed: quote one as reported, unconfirmed. ' +
        'coverage says where the read starts, how many GDELT files are read and waiting, and how many headlines the judge hasn’t read. ' +
        'A headline is one outlet’s claim, often citing unnamed sources; GDELT misses Bloomberg, Reuters, the WSJ and the FT. get_ground_truth scores these figures against the filings that came later. ' +
        'Not investment advice. Optional provider keeps one lab. ' +
        PROVENANCE,
      inputSchema: z.object({ provider: ProviderSchema.optional(), as_of: AsOfSchema }),
      annotations: READ_ONLY,
    },
    ({ provider, as_of }) =>
      asOfErrors(async () => {
        const data = await read('reported', as_of, (set) => set.payload('reported'), {
          mode: 'snapshot',
          query: (ctx) => queryReported(deps.db, ctx),
        })
        if (!provider) return json(data)
        return json({
          ...data,
          series: data.series.filter((s) => s.lab === provider),
          rounds: data.rounds.filter((r) => r.lab === provider),
          recent: data.recent.filter((r) => r.lab === provider),
        })
      }),
  )

  server.registerTool(
    'get_ground_truth',
    {
      title: 'Ground truth: press reports and capex guidance against the filing that came later',
      description:
        'For a lab that files for itself (Anthropic so far): each press headline that stated its revenue before a filing printed that figure, ' +
        'grouped under the filed figure. resolutions[] has the filed value, the first filing that printed it (first_filed, form, filing_url), ' +
        'the reports scored against it earliest first, the median report, error_pct ((reported − filed) / filed), and lead_days from the earliest report to the filing day. ' +
        'A report is scored only against a figure not yet filed when it was published, and only when the headline names its period (a year or month, a quarter or half by number, or nine months; with no year, the latest such period over by its date): only those can miss, and matched_by is stated. ' +
        'A headline that names no period is never scored: within tolerance_pct of a not-yet-filed figure it has state near and matched_by nearest (its amount chose the figure, so it could not miss), is listed in near[] and counted in tally.near, and is left out of tally.reports, tally.missed and median_abs_error_pct. ' +
        'A filed figure with derived_from is one filed period minus another with the same start (a quarter no filing prints). ' +
        'A headline that says only what kind of period its figure covers (period_kind: quarter, half, nine-month, annual) is compared only with a filed figure of that kind. ' +
        'States: matched, missed (a named period more than tolerance_pct off), near, restated (published on or after the filing day, not scored), open (nothing filed to check it against), ' +
        'mismatch (no filing prints its period; filed_label names the longer filed period that holds it, with no error_pct). Mismatches are listed in open[], counted in tally.mismatched, and never scored. ' +
        'held_before_filing is false for a headline we read back from GDELT’s archive after the filing: the press had it first and our store did not. ' +
        'waiting[] lists reported figures no filing can score: a lab that hasn’t filed (no-filing), or run-rates, valuations and funding (not-in-filings). ' +
        'rounds.checked[] has the funding rounds the press reported (as get_reported’s rounds) that a preferred-stock sale in the lab’s own filing was found for, each with filed; their headlines leave waiting[]. rounds.tally counts rounds, checked, confirmed, differs, restated, unfiled (rounds of labs that file no registration statement) and median_abs_error_pct. ' +
        'deals.reports[] checks press reports of a deal’s size (metric commitment, investment, financing or commitment_total, with the counterparty as the headline names it) ' +
        'against the figure the other company filed. deals.measures[] lists each filed figure used and how: added (the amount added to a backlog in the quarter the report was published), ' +
        'total (the first balance dated on or after the report, within a quarter, or from stood_from.day when the filer dates the total’s last change, with its quote and source_url), or null with why (a backlog balance isn’t a contract’s headline value). ' +
        'A deal report whose date doesn’t pick its filed figure (an amount added in a quarter that had already ended, or a total from stood_from.day) is near when within tolerance_pct: never scored, counted in deals.tally.near. ' +
        'deals.tally.scored counts the scored reports and deals.tally.deals the filed figures they rest on (one per deal), so a score of many reports of one deal reads as one deal. ' +
        'A counterparty among the suppliers get_suppliers reads is held to the dollar figures its passages state for the same lab: within tolerance_pct and filed by the report’s day, the report is restated; never scored, since a passage keeps the newest filing that states it, not the first. ' +
        'deals.tally.restated_deals counts the filed figures the restated reports repeat, one per deal. ' +
        'A deal report is unsettled, with reason and why, when we read no filings from the counterparty (no-filer), its filings state no figure for it (not-filed), they state a different measure (different-measure), or a supplier’s figure matches but we read it only in a filing after the report (undated). Unsettled reports are never scored. ' +
        'guidance.rows[] has each capex figure an earnings release (8-K exhibit 99.1) printed for a fiscal year: low and high in USD, the release’s sentence, and actual, the capex the 10-K later filed for that year with the filed lines it sums. ' +
        'States: met (inside the range, or within tolerance_pct of a single figure), above, below, open (the year isn’t filed), unsettled (we don’t read the line the filer guides). error_pct is the distance outside the range. ' +
        'guidance.filers[] says how many releases each filer has and how many print a figure: Meta, Alphabet and Oracle are scored, Amazon is listed and not scored, and Microsoft prints none (guidance given only on the call is not read). ' +
        'alerts has the totals of get_track_record. Headlines come from GDELT, which misses Bloomberg, Reuters, the WSJ and the FT. Not investment advice. ' +
        PROVENANCE,
      inputSchema: z.object({ as_of: AsOfSchema }),
      annotations: READ_ONLY,
    },
    ({ as_of }) =>
      asOfErrors(async () =>
        json(
          await read('ground-truth', as_of, (set) => set.payload('ground-truth'), {
            mode: 'snapshot',
            query: (ctx) => queryGroundTruth(deps.db, ctx),
          }),
        ),
      ),
  )
}
