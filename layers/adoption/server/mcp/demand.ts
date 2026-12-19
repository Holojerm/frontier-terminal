// Demand: OpenRouter share and implied spend, then adoption. get_gpu_prices,
// registered between the two, is the compute layer's (server/mcp/compute.ts).

export function registerDemandTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_rankings',
    {
      title: 'Demand share (OpenRouter)',
      description:
        'OpenRouter’s daily usage rankings folded into token share per lab over the newest ' +
        `${SHARE_WINDOW_DAYS} days present (shares[].share, 0..1) with the change against the ${SHARE_WINDOW_DAYS} before ` +
        '(delta_pp, percentage points; null when there is no prior window), each lab’s top models in the window, a daily ' +
        `series of the newest ${SERIES_DAYS} days, and weekly[]: every stored ISO week (Monday start, UTC), oldest first, with ` +
        'tokens and share (0..1, same denominator as shares[]) per lab and the days present (a partial week shares over those). ' +
        'regions[] and weekly_regions[] fold the same shares by where each lab is based (us: OpenAI, Anthropic, Google, xAI, Meta; china: DeepSeek, Alibaba, Moonshot; eu: Mistral; other: untracked labs), so the four add up to all of OpenRouter. This is OpenRouter share — one aggregator’s routed traffic, top 50 models a day plus an aggregated `other` — ' +
        'NOT market share, revenue share or total usage; say so when you cite it. A lab with no model in that top 50 for a ' +
        'whole window has shares[].listed false and a null share (null in weekly[]/monthly[] share too): its tokens are ' +
        'unmeasured, inside `other`, not zero, so never report it as 0%. Windows are days present in the store, ' +
        'not calendar days (meta.coverage names them). status is ok, not_configured (no API key on the poller, nothing fetched) ' +
        'or no_rows. The data is CC BY 4.0 and republication requires the citation carried in meta.citation, with OpenRouter’s ' +
        'own meta.as_of filled in; reproduce it beside any figure you quote. ' +
        'monthly[] is every stored UTC calendar month, oldest first, with tokens, share, the days present and days_in_month; ' +
        'while the newest month runs (and has ' +
        MIN_PROJECTION_DAYS +
        ' days or more) projected and projected_total stretch it ' +
        'to the whole month at the daily average of the days present: a straight line, not a forecast, so call it a pace. ' +
        PROVENANCE,
      annotations: READ_ONLY,
    },
    async () => json(await deps.serve('rankings', (ctx) => queryRankings(deps.db, ctx))),
  )

  server.registerTool(
    'get_spend',
    {
      title: 'Implied spend share (OpenRouter channel)',
      description:
        `The ${SHARE_WINDOW_DAYS}-day rankings joined to the vendors’ list prices: per lab, tokens routed, the share of those tokens that ` +
        'matched a priced SKU (coverage), and implied spend as a RANGE — spend_low is every token at the input list price, spend_high ' +
        'every token at the output price (the rankings carry no prompt/completion split, so a point estimate would be invented). ' +
        'share_low/share_high are each lab’s slice of the tracked labs’ implied dollars at each bound; token_share is the same window’s ' +
        'slice of the tracked labs’ tokens (NOT of all OpenRouter tokens, which get_rankings reports); priced_token_share is the lab’s slice of the priced tokens only, the same universe as the dollar shares, so compare dollars with priced_token_share. models[] shows the join per model, with reason (free, unlisted, ' +
        'unpriced) for every model excluded from dollars. This is one aggregator’s channel at list price, not revenue and not market ' +
        'share; cite it as implied OpenRouter-channel spend and reproduce the CC BY 4.0 citation in rankings.meta.citation. ' +
        'month_to_date runs the same join over the newest UTC calendar month’s days so far (from, to, days, days_in_month), with ' +
        'projected_low/projected_high per lab and in totals: the spend at the daily average of the days present over the whole ' +
        'month, null once the month is over, under ' +
        MIN_PROJECTION_DAYS +
        ' days, or for a lab with nothing priced. ' +
        PROVENANCE,
      annotations: READ_ONLY,
    },
    async () => json(await deps.serve('spend', (ctx) => querySpend(deps.db, ctx))),
  )
}

export function registerAdoptionTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_adoption',
    {
      title:
        'Adoption: businesses paying, package downloads, coding-agent pull requests, agent web traffic',
      description:
        'Four reads on adoption outside the labs’ own numbers. ramp: the Ramp AI Index, the share of US businesses on Ramp that paid the vendor anything in the month by card or bill pay, ' +
        'per month (months, ascending) for overall and each vendor Ramp reports (lab ties it to a tracked lab). It measures adoption, not spend, covers Ramp’s customers only, and Ramp restates past months, ' +
        'so this is the newest release (release_seen, data_version). Google and Meta aren’t in Ramp’s vendor series. downloads: each lab’s SDK and coding-agent packages on npm and PyPI, ' +
        'last_28d against prior_28d through a date. Every download counts, CI and bots included, so the trend carries the signal, not the level, and a download is not a user. ' +
        'Raw counts of every growing package rise together, so two derived reads sit beside them: normalized (npm only; downloads ÷ the median of five non-AI npm packages, each against its own June 2025 mean, in controls) and share (each lab’s main SDK ÷ the tracked labs’ main SDKs on the same registry; the openai package also serves other labs’ OpenAI-compatible APIs). Each has a weekly series and a 28-day value; series names its id in the download_series export. Days npm reported as an outage (controls.outage_days) are left out of every sum. ' +
        'agent_prs: per coding agent, daily counts of public GitHub pull requests that carry its trace (the query says which). Each agent leaves a different trace, so the counts are not shares of one market. ' +
        'Both have weekly: per ISO week (Monday to Sunday, UTC; week is the Monday), oldest first, the total over the days on record (days), through the newest week whose Sunday is stored. partial is true when a day is missing, so its total covers fewer days. ' +
        'npm goes back to each package’s first release (openai and the controls to January 2022). PyPI goes back to each package’s first day (openai to January 2020). Its days before 2026-04-08 come from ClickPy, a second copy of the same PyPI dataset, and later days from pypistats. Where both have a day they differ by up to about 3%, and source_url says which one a row came from. An agent_prs week is retrospective when any day was counted later from the PRs that still existed (deleted or private PRs missing). ' +
        'agent_traffic: Cloudflare Radar’s weekly share of the requests it classes as AI assistant traffic, on sites behind Cloudflare, for each tracked lab’s bots (weeks are Mondays, UTC, ascending; values are percent, aligned to weeks). role is agent (acts for a user in its own browser: ChatGPT agent, Muse, Grok Bot, Claude-Agent, Google-Agent) or fetcher (loads a page a chat asked for); rest sums every other bot in the category. It counts web requests, not users or tasks, Radar reclassifies bots so a jump can be a change of label, and the week in progress is left out. Claude Duet’s requests are inside Claude-Agent, and Radar lists no bot for OpenAI’s dots. Cloudflare’s data is CC BY-NC 4.0 at every age, whatever license names for our own rows, and it is not in /export. ' +
        'caveats has the full caveat for each. Not investment advice. ' +
        PROVENANCE,
      annotations: READ_ONLY,
    },
    async () =>
      json(
        await deps.serve(
          'adoption',
          () => queryAdoption(deps.db),
          () => recipeRunsStamp(deps.db, ADOPTION_RECIPE_IDS),
        ),
      ),
  )
}
