// This app's tiers for its ops event kinds, registered with core's registry
// (server/utils/ops-severity.ts) by plugins/ops-severity.ts. A tier is about what
// the owner has to do:
//
// - critical: the product has stopped doing its job (no data coming in, no alert
//   judged, or the site failing requests wholesale; core escalates server_error
//   itself at SERVER_ERROR_CRITICAL_COUNT). The digest subject leads with
//   [Critical].
// - warning: one part is degraded or stale.
// - info: handled, or a known setup state. Shown on the board only; fleet never
//   mails them.
//
// A kind missing from the table is a warning, so a new failure path is seen
// before anyone decides it can be quiet. Add a kind here with its
// recordOpsEvent call.

export const TERMINAL_OPS_SEVERITY: Record<string, OpsKindPolicy> = {
  // ── critical ────────────────────────────────────────────────────────────
  judge_silent: {
    severity: 'critical',
    action:
      'No alerts are being published. The judge:run task judges on the Claude API: read its judge_api_failed and task_failed events and the Worker logs. A missing NUXT_ANTHROPIC_API_KEY or spent API credits stop every run.',
  },
  all_sources_failed: {
    severity: 'critical',
    action:
      'Every source failed in one poll, so nothing on the site is updating. Usually egress or a bad deploy: open the logs and check /api/status.',
  },

  // ── warning ─────────────────────────────────────────────────────────────
  // The freshness checks (freshness.ts, terminal-freshness.ts): work is owed
  // and the part that does it has gone quiet. judge_silent above is the same
  // rule, louder, because nothing is published without the judge.
  task_silent: {
    severity: 'warning',
    action:
      'A scheduled task has not completed a run in its window. Look for it in the Worker logs (Logs link below); a cron string out of step with wrangler.toml shows up in `bun run crons:check`.',
  },
  // Spooled by withHeartbeat (task-heartbeat.ts) for any scheduled task that throws.
  task_failed: {
    severity: 'warning',
    action:
      'A scheduled task threw; the detail names it and the error. If it keeps throwing it goes silent too, and task_silent follows.',
  },
  gdelt_search_silent: {
    severity: 'warning',
    action:
      "No GDELT file has been read while files are due. On the Mac mini, read ~/agent-jobs/logs/gdelt-search.log for a failed file fetch or a 4xx from /api/gdelt/*, and check `launchctl print gui/$(id -u)/com.holojerm.job.gdelt-search`. If the mini is down, start GitHub › Actions › GDELT search with 'Run workflow'.",
  },
  social_outbox_stalled: {
    severity: 'warning',
    action:
      'A due social post has stayed queued for an hour. Look for events_queue_failed or events_emit_failed in the Worker logs; the hourly events:sweep should have sent it, so check that task too.',
  },
  listing_status_stale: {
    severity: 'warning',
    action:
      'A filer listed as "registered" has filed its final prospectus (424B4), so the site still says its shares are not trading. Check the listing, then update its rows in layers/companies/server/utils/terminal-identifiers.ts and terminal-entities.ts (listing_status, exchange, note).',
  },
  // The files read by hand (handReadCheck in freshness.ts): the newest read in the
  // file is older than its limit. Re-reading it and restamping is the fix and what
  // clears the event; the detail has the limit and the newest read.
  token_claims_stale: {
    severity: 'warning',
    action:
      'The token volumes companies state on their own pages (/rankings, /api/token-claims) are due a re-read. For each company in layers/companies/server/curated/token-claims.json, open its blog or newsroom and look for a company-wide total newer than its newest `published`; add a row per new figure with its quote and today as read_at. If nobody posted one, re-open the newest row’s url, check its quote still stands and set its read_at to today. What counts is in the file’s _comment and docs/source-audit.md › token-claims.',
  },
  frontier_contracts_stale: {
    severity: 'warning',
    action:
      'The compute contracts behind “Frontier scale against one GPU” on /compute are due a re-read. For each row of layers/compute/server/curated/frontier-contracts.json, open its source_url and the seller’s filings on EDGAR since fetched_at (8-K, 10-Q, S-1/A) for a changed value, capacity or term, or a termination, and set fetched_at. Then check the labs’ and clouds’ newsrooms for a contract announced after the newest `announced`; one is added only when a party’s own filing or release states a value and a capacity (sources.yaml › frontier_contract_sources).',
  },
  print_ties_stale: {
    severity: 'warning',
    action:
      'A source behind the hardware ties on /hardware (layers/compute/server/curated/print-ties.json) is a year old; the detail names the first one due. For a 10-K or annual report, open the company’s newest one (EDGAR, or its investor site), find the sentence naming the supplier, and update source_url, source_title, published, quote and fetched_at on every tie that quotes the old one; drop a tie the new filing no longer supports. For a company statement, re-open its source_url, check the quote is still there and set fetched_at.',
  },
  grid_areas_stale: {
    severity: 'warning',
    action:
      'The EIA-861 map that places lab sites in a balancing authority for “Grid load where the lab sites are” on /power (layers/compute/server/curated/grid-areas.json) was read a year ago, and EIA posts a new year each October. Download the newest f861<year>.zip from https://www.eia.gov/electricity/data/eia861/, open Sales_Ult_Cust_<year>.xlsx, and for each utility in the file copy its row into `row` and its BA Code into `ba`; then set source_url, file and fetched_at. If no newer year is posted, check the rows against the current file and set fetched_at.',
  },
  // layers/signals/server/signals/run.ts › reportJumps: the count only, since which symbol moved
  // on which day is a price and the spool is served.
  price_jump_unexplained: {
    severity: 'warning',
    action:
      'The signals price panel holds an overnight move past -45% or +80% that no split in KNOWN_SPLITS explains, so that symbol’s earlier closes may be unadjusted and every score against it wrong. Find the symbol and date in the Worker logs (filter on this kind; they are kept out of this event because a day’s move is a price). If the company split its shares that day, add the split to KNOWN_SPLITS in layers/signals/server/signals/market.ts; if the move was real, add `SYMBOL YYYY-MM-DD` to CONFIRMED_MOVES there. It is raised again each week until one of the two lists covers it.',
  },
  freshness_check_failed: { severity: 'warning' },
  // Spooled by judge:run (layers/core/server/pipeline/judge/api-run.ts).
  judge_api_failed: {
    severity: 'warning',
    action:
      "The judge's Claude API call failed or its reply stopped early; the detail says which. A 400 about the credit balance means this month's API credits ran out (platform.claude.com › Billing; they refresh with the plan's billing cycle). A 401 means NUXT_ANTHROPIC_API_KEY is wrong or revoked. stop_reason max_tokens means the backlog outgrew one reply. Nothing was submitted, so the next hour retries the same changes.",
  },
  // tasks/probes/latency.ts: a latency probe was refused for a reason of ours.
  probe_setup_failed: {
    severity: 'warning',
    action:
      'OpenRouter refused a latency probe. The detail has its code: 402 means the account is out of credit, 401 or 403 the key, 404 that the model or its first-party endpoint is gone (a flagship target picks its model from the next OpenRouter catalog; a pinned one needs PROBE_TARGETS updated), 400 that the request needs changing, and “unreadable reply” that the stream reader (pipeline/probes/stream.ts) no longer matches what OpenRouter sends (the R2 trace under probes/ has the bytes). No reading is stored for those labs until it is fixed.',
  },
  // utils/probe-runner.ts: the probes run inside a Durable Object with a location hint.
  probe_unpinned: {
    severity: 'warning',
    action:
      'The probes:latency cron found no PROBES Durable Object binding, so it probed nothing rather than probe from whichever colo ran it. Check wrangler.toml › Probe placement and that nuxt.config.ts still builds with the cloudflare-module preset, then redeploy. The hours missed cannot be backfilled.',
  },
  probe_placement_failed: {
    severity: 'warning',
    action:
      'The probes Durable Object for the placement in the detail did not return a report, so that placement may have stored no probes this hour. The detail has its status or error; look in the Worker logs for the /_probes/run request inside the object. The hours missed cannot be backfilled.',
  },
  // tasks/signals/prices.ts: a Databento pull failed.
  market_pull_failed: {
    severity: 'warning',
    action:
      'A Databento pull for the signals harness failed. The detail has Databento’s message: 401 means DATABENTO_API_KEY is wrong or unset, 402 or 403 that credits ran out or the dataset needs a licence. The harness keeps scoring on the closes it already has.',
  },
  // pipeline/probes/resolve.ts: a flagship target's model is chosen on every run.
  probe_model_unresolved: {
    severity: 'warning',
    action:
      'A lab was not probed this run because no model in the stored OpenRouter catalog (openrouter-models) matches its flagship in the class map, or the match has no fixed price. The detail names the lab and the class-map slug. Check that openrouter-models is polling, and whether OpenRouter lists the flagship under another id; if the class map is stale, its drift check should already have flagged the cell.',
  },
  probe_over_budget: {
    severity: 'warning',
    action:
      'A lab was not probed this run because its flagship’s OpenRouter list price would take the hourly probes over PROBE_MONTHLY_BUDGET_USD (pipeline/probes/targets.ts). The detail has the model, its price and the month it would cost. Raise the budget or trim the workload; until then that lab’s readings stop.',
  },
  // judge/price-review.ts: a published price now rests on the judge's reading
  // of a page, not on a parser.
  price_read_by_judge: {
    severity: 'warning',
    action:
      'The price list named in the detail has a failing parser, and the judge read these prices from the page instead. Check them against the page; the quotes are in price_readings. The parser fix (ops-triage opens it for source_failed) re-reads the page and corrects any that are wrong.',
  },
  deploy_drift: {
    severity: 'warning',
    action:
      'A merge to main has not deployed. Check the latest Workers Builds run for a failed migrate or deploy step.',
  },
  // reliability:deploys reads the smoke runs anyway; GitHub mails a failure to
  // whoever triggered the run, which under the merge queue is a bot.
  deploy_smoke_failed: {
    severity: 'warning',
    action:
      'Production failed its post-deploy smoke test. Open the run linked in the detail for the failing check.',
  },
  poll_skipped: {
    severity: 'warning',
    action:
      'A survey, careers or filings tick was skipped; its sources are one tick staler (an hour for the survey, six for the careers and filings lanes). Price lists, catalogs and status pages keep their 30-, 5- and 15-minute polls.',
  },
  class_basis_still_stale: { severity: 'warning' },
  // publish:run: the payload keeps its last good files, which readers still get.
  payload_build_failed: {
    severity: 'warning',
    action:
      'A payload could not be rebuilt, so its page, API route and MCP tool show its last good version and will not move until it builds. The detail names each payload and its error. Its query is in server/registries/payloads.ts; the next run, within five minutes, tries again. One named with a midnight is a past version for as_of (payload-versions.ts).',
  },
  // The daily number invariants (number-invariants.ts).
  number_invariant_broken: {
    severity: 'warning',
    action:
      'A published figure broke one of its rules on live data. The detail names the rule and the first rows. Fix the parser or query behind the figure; change the rule in the owning layer (server/invariants.ts) only when the rule itself was wrong.',
  },
  number_invariant_unread: {
    severity: 'warning',
    action:
      'A number invariant could not read its payload, so that rule went unchecked today. The detail carries the error; the route it reads is probably failing too.',
  },
  source_failed: { severity: 'warning' },
  source_part_failed: { severity: 'warning' },
  source_absent: { severity: 'warning' },
  filed_facts_failed: { severity: 'warning' },
  filed_facts_run_failed: { severity: 'warning' },
  // The suppliers reader (layers/companies/server/suppliers/ingest.ts): a feed
  // it could not parse, a 429, or the run itself throwing.
  supplier_read_failed: { severity: 'warning' },
  // The power-sites reader (layers/compute/server/power/ingest.ts): a search
  // it could not run or parse, a 429, or the run itself throwing.
  power_site_read_failed: { severity: 'warning' },
  // The credit reader (layers/credit/server/ingest.ts): a document it could not read, a
  // search that failed, or a 429.
  credit_read_failed: { severity: 'warning' },
  // The print reader (layers/compute/server/prints/ingest.ts): a feed or 6-K
  // it could not fetch or parse, a 429, or a step throwing.
  print_read_failed: { severity: 'warning' },
  // The call reader (layers/companies/server/calls/ingest.ts): a document it
  // could not fetch after three tries, an EDGAR read, or a step throwing.
  call_read_failed: { severity: 'warning' },
  // layers/companies/server/calls/discover.ts: an earnings call has gone ten
  // days without the transcript, remarks or replay its company posts, or a
  // quarter ended 75 days ago with no earnings filing held. Once per call.
  call_document_missing: {
    severity: 'warning',
    action:
      'A company’s call has no document. The detail names the call, the page to read and what the reader last saw there. If the company has posted the file, add it to layers/companies/server/curated/earnings-calls.json (ticker, call_date, kind, url, page_url); the next calls:read run reads it. If it posts it late, nothing is needed: the reader keeps looking for 45 days where it has a finder (calls/finders.ts). "no link on the page matches the pattern" or an HTTP error on every look means the page changed or refuses the Worker, and the finder needs its pattern fixed. A preliminary-results 8-K can open a call before the real one.',
  },
  // AssemblyAI refused for credits or billing, or the $40 spend cap was
  // reached: replays stop being submitted until the owner acts.
  assemblyai_credits: { severity: 'warning' },
  // The weekly re-check (layers/compute/server/power/verify.ts): a hand-read
  // quote is no longer on its utility, regulator or company page.
  power_quote_gone: { severity: 'warning' },
  // The grid-load reader (layers/compute/server/power/grid-load.ts and
  // ercot-large-loads.ts): an EIA-930 file or an ERCOT report it could not
  // fetch or read, or ERCOT's listing pages linking no report.
  grid_load_read_failed: { severity: 'warning' },
  // The listed companies' job boards (layers/talent/server/listed-hiring/read.ts):
  // a board that answered an error, a payload its reader did not recognise, or
  // a board that emptied at once. Each names the board.
  listed_hiring_read_failed: { severity: 'warning' },
  // A stored capex-guidance sentence is not in its stored release, or no
  // longer reads as its figure: the parser and the store disagree.
  guidance_unverified: { severity: 'warning' },
  // tasks/signals/run.ts: recording or settling the forward calls threw. The
  // harness still ran; calls whose window passes while this fails are not
  // recorded, and scores land on the next good run.
  forward_calls_failed: {
    severity: 'warning',
    action:
      'Recording or settling the forward calls threw (layers/signals/server/signals/forward-rules.ts). The detail has the error. A prints call whose 14-day window passes before a fix is lost for that quarter; scores are written on the next good run.',
  },
  recipe_failed: { severity: 'warning' },
  recipes_run_failed: { severity: 'warning' },
  // The round watch (layers/compute/server/pipeline/mlperf-rounds.ts): the
  // recipe reads only the rounds its hand-kept lists name.
  mlperf_round_unlisted: {
    severity: 'warning',
    action:
      'MLCommons has published an MLPerf Inference round the terminal does not read, or a held round now has the file it lacked. Nothing is read from it until it is audited. Audit the repository in the detail as docs/source-audit.md does: a license file, summary_results.json in the shape the recipe reads, a result ID on every result, and the round’s column in the MLPerf Compatibility Table. Record the verdict in sources.yaml, then add the round to MLPERF_ROUNDS (read) or MLPERF_HELD_ROUNDS (not read) in layers/compute/server/recipes/mlperf-inference.ts; either one stops this event.',
  },
  gpu_median_alerts_failed: { severity: 'warning' },
  observation_alerts_failed: { severity: 'warning' },
  theses_evaluate_failed: { severity: 'warning' },
  bulk_build_failed: { severity: 'warning' },
  reliability_record_failed: { severity: 'warning' },
  press_brief_failed: { severity: 'warning' },
  webhook_failing: { severity: 'warning' },
  social_failed: { severity: 'warning' },
  social_unknown: {
    severity: 'warning',
    action:
      'A post may or may not have gone out. Check Buffer, then set the row to sent or queued.',
  },

  // ── info ────────────────────────────────────────────────────────────────
  // The grounding check doing its job: the judge proposed something it could
  // not back, and the Worker refused it. Persistent staleness from that shows
  // up separately as class_basis_still_stale.
  judge_rejected: { severity: 'info' },
  class_map_changed: { severity: 'info' },
  class_basis_stale: { severity: 'info' },
  filed_facts_deferred: { severity: 'info' },
  source_unconfigured: { severity: 'info' },
}

export function registerTerminalOpsSeverity(): void {
  registerOpsSeverity(TERMINAL_OPS_SEVERITY)
}
