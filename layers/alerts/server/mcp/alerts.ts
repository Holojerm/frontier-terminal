// What moved: the overview, the alert feed, and how early each alert was.

import { z } from 'zod'

export function registerAlertTools({ server, deps, read }: McpKit): void {
  server.registerTool(
    'get_overview',
    {
      title: 'What moved',
      description:
        `The signal band. movement counts change rows by axis (pricing, hiring, sec) inside a ${MOVEMENT_WINDOW_HOURS}h window ` +
        'anchored to the NEWEST detection (window_from..latest_detected_at), not to the clock — so a quiet weekend still reports Friday’s moves. ' +
        'total_changes is the all-time denominator; sources_not_yet_compared counts sources with a single snapshot (nothing to diff yet). ' +
        'alerts are the newest notable/critical rows with their cited change rows and alert_count the total on file; lab_alerts is each lab’s newest notable/critical row; info is the ' +
        'minor-changes tier (severity info: what moved, low stakes) and info_count its total. ' +
        'A change row is a diff between two snapshots, never a re-read of current state. ' +
        PROVENANCE,
      annotations: READ_ONLY,
    },
    async () => json(await (await deps.published()).payload('overview')),
  )

  server.registerTool(
    'get_alerts',
    {
      title: 'Alerts and minor changes',
      description:
        'Alerts newest first, each citing the change rows it is a claim about (changes, resolved; missing_change_ids if any did not resolve). ' +
        'Severity reads as a tier: info is minor changes (what moved, low stakes — a role added, a title reworded); notable and critical are alerts ' +
        '(a price move, a new SKU, a department-level hiring shift, a filing). tier selects alert, critical or notable (that severity only), info, or all (default all); ticker is an old name for info. ' +
        'lab and topic keep alerts citing at least one change row from that lab or on that axis (pricing, hiring, sec, revenue, incidents, disclosures, demand, exposure, compute). ' +
        'rule is s1-floor (deterministic: a registration statement appeared on EDGAR), periodic-floor (deterministic: a 10-Q/10-K on a ' +
        'whitelisted CIK), late-filing-floor (deterministic: an NT 10-Q, NT 10-K or NT 20-F on a whitelisted CIK, the notice that the report will miss its deadline, critical), missed-deadline-floor (deterministic: a whitelisted filer’s 10-Q, 10-K or 20-F deadline passed with no report on EDGAR, critical; or a report first seen already filed past it), cik-resolved (deterministic: a pending lab’s own S-1 appeared and its CIK was read off it), model-floor (deterministic: a model slug no vendor catalog listed before), prospectus-floor (deterministic: what a lab’s new registration filing states — revenue and the price range on its cover), hiring-rollup (deterministic: one per lab per week, the board’s net change and the departments that moved most), filed-fact-floor (deterministic: a new 10-Q/10-K moved a hyperscaler series, on the exposure axis), guidance-floor (deterministic: a capex figure in a hyperscaler’s earnings release against its previous one, critical when the range moves; or a 10-Q/10-K’s year-to-date capex against that figure, on the exposure axis), gpu-median-floor (deterministic: the equal-weight H100 or B200 rental median moved 5% or more in 7 days over a fixed provider set, notable, or 15% or more, critical, on the compute axis), adoption-floor (deterministic: a package-download, coding-agent or Ramp series moved by more than its own usual noise, notable, on the demand axis), datacenter-floor (deterministic: a new Epoch AI data center of 100 MW or more, or a site whose power moved 25% and 50 MW or more, notable, on the compute axis), limits-floor (deterministic: a published API rate limit moved 10% or more, notable, on the pricing axis), capability-floor (deterministic: a model new to Epoch AI’s Capabilities Index scores above every other closed-weight or open-weight model in the same file; refits of listed models never count, notable, on the pricing axis), token-claim-floor (deterministic: a token volume a company stated on its earnings call or its own site, beside its previous figure over the same period, notable, on the demand axis), pay-floor (deterministic: a lab’s posted-pay median held a move of 5% or more over a week, notable, on the hiring axis), deal-score-floor (deterministic: a new filing scored press reports of a deal’s size we held before it, one per filed figure, notable, on the revenue axis), revenue-score-floor (deterministic: a lab’s own new filing scored press reports of its revenue we held before it, one per filing, notable, on the revenue axis), supplier-passage-floor (deterministic: a supplier’s new filing states a tie to a lab or cloud, or a figure for one, its earlier filings didn’t, checked word for word against the filing, one per filing, notable with a figure for a tracked lab or cloud and info otherwise, on the exposure axis) or agent-judge (a model’s reading of change rows, labelled as such). total is the count on file for the chosen tier. ' +
        `With a severity filter, the newest ${ALERT_SEARCH_DEPTH} rows of the tier are searched and up to limit returned. ` +
        PROVENANCE,
      inputSchema: z.object({
        limit: z.number().int().min(1).max(ALERT_SEARCH_DEPTH).default(20),
        tier: z.enum([...ALERT_TIER_FILTERS, 'ticker']).default('all'),
        severity: z.enum(['info', 'notable', 'critical']).optional(),
        lab: z.enum([...LABS, 'other']).optional(),
        topic: z.enum(ALERT_AXES).optional(),
        as_of: AsOfSchema,
      }),
      annotations: READ_ONLY,
    },
    ({ limit, tier: asked, severity, lab, topic, as_of }) =>
      asOfErrors(async () => {
        const tier = asked === 'ticker' ? 'info' : asked
        const depth = severity ? ALERT_SEARCH_DEPTH : limit
        const alerts = await read(
          'alerts',
          as_of,
          (set) => publishedAlerts(set, depth, tier, { lab, topic }),
          {
            mode: 'snapshot',
            query: (ctx) => queryAlerts(deps.db, ctx, depth, tier, { lab, topic }),
            variant:
              lab || topic ? `${tier}:${depth}:${lab ?? ''}:${topic ?? ''}:` : `${tier}:${depth}`,
          },
        )
        if (!severity) return json(alerts)
        return json({
          ...alerts,
          rows: alerts.rows.filter((a) => a.severity === severity).slice(0, limit),
        })
      }),
  )

  server.registerTool(
    'get_alert',
    {
      title: 'One alert',
      description:
        'One alert by id (ids come from get_alerts, get_overview, the Atom feed or an /alerts/<id> permalink), with every cited change ' +
        'row in full: fields lists every scalar field before and after, unchanged ones included. ' +
        PROVENANCE,
      inputSchema: z.object({ id: z.string().min(1) }),
      annotations: READ_ONLY,
    },
    async ({ id }) => {
      const detail = await (await deps.published()).member('alert', id)
      if (!detail) return failure(`No alert with id ${id}.`)
      return json(detail)
    },
  )

  server.registerTool(
    'get_track_record',
    {
      title: 'Track record: did we see it before the press?',
      description:
        'For each notable or critical alert since 2026-09-08: saw_at (when the terminal saw the change: the fetch of the earliest cited ' +
        'change row, or for a removal the run that noticed it), and two sides, press (the first article GDELT indexed) and newsroom ' +
        '(the first post on the lab’s own newsroom feed; Anthropic and xAI publish none). A side has a time only when its state is matched: ' +
        'the judge rated that candidate the same event and every earlier candidate not. lead_hours is that time minus saw_at, ' +
        'positive when the terminal saw it first. Other states say why there is no time: window-open (searched once 7 days have passed), ' +
        'not-searched, not-searchable, no-feed, none-found, not-yet-rated (never a guessed lead), no-match. ' +
        'press.published_at is the quarter hour GDELT’s crawler read the article, not when the outlet published it, and GDELT misses outlets. ' +
        'A lead is not a trading signal. press and newsroom tally led, lagged, tied and the median lead over matched rows. ' +
        'A press side with searched_from set was searched only from that time: earlier press was read before the alert existed and never matched to it, ' +
        'so its lead may not be one, and the tally leaves it out (searched_in_part counts them). ' +
        PROVENANCE,
      inputSchema: z.object({ as_of: AsOfSchema }),
      annotations: READ_ONLY,
    },
    ({ as_of }) =>
      asOfErrors(async () =>
        json(
          await read('track-record', as_of, (set) => set.payload('track-record'), {
            mode: 'snapshot',
            query: (ctx) => queryTrackRecord(deps.db, ctx),
          }),
        ),
      ),
  )
}
