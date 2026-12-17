// The models layer's MCP tools; their order in the tool list is set in
// server/registries/mcp-tools.ts.

import { z } from 'zod'

import { EPOCH_ECI } from '../recipes/epoch-eci'

export function registerReleaseTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_releases',
    {
      title: 'Release timeline',
      description:
        'Every SKU first listed on a vendor page after that source’s baseline, newest first, with the price printed beside it ' +
        'when it was first seen (first_seen_at is the detection, not the vendor’s launch date) and also_listed_by for keys two ' +
        'pages carry. A row is an `added` change on a model entity — a listing event, so a rename or a tier split appears as a ' +
        'release. Baseline sightings are EXCLUDED: everything on a page at its first snapshot is a starting state, not a release, ' +
        'and excluded_baseline counts them; nothing before log_from could have been seen at all. Optional limit truncates rows ' +
        'and adds total. ' +
        PROVENANCE,
      inputSchema: z.object({ limit: z.number().int().min(1).max(500).optional() }),
      annotations: READ_ONLY,
    },
    async ({ limit }) => {
      const releases = await deps.serve('releases', (ctx) => queryReleases(deps.db, ctx))
      if (limit === undefined) return json(releases)
      return json({ ...releases, rows: releases.rows.slice(0, limit), total: releases.rows.length })
    },
  )
}

export function registerCapabilityTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_capability',
    {
      title: 'Capability at release',
      description:
        'Each tracked lab’s models on Epoch AI’s Capabilities Index (ECI, CC BY 4.0), newest release first: the score with its ' +
        'credible interval (null for Epoch’s fixed anchor models), the weight access in Epoch’s words, and the gap to the closed ' +
        'frontier on the release day. frontier is the best closed-weight model released before it, from any developer, unreleased ' +
        'models left out; position is ahead (whole interval above it), at (interval spans it), behind (whole interval below) or ' +
        'first (no earlier closed model). matched_by is the first closed model that scored at least as high and lag_days the days ' +
        'from it; lag_is_floor means the earliest closed model in the file already had the score. series is the best closed and ' +
        'open score to date on each release day. ECI measures benchmark capability, not use, and Epoch refits past scores, so ' +
        'only the newest file is read. price_key joins a row to get_prices: the entity_key of the standard-tier price row the lab ' +
        'sells the model under, delisted rows included, matched within the lab by name and never across two version numbers. ' +
        'price_match says how: name (a row spells the model or this snapshot), undated (a dated snapshot read from the undated ' +
        'row, as the newest snapshot on the index), alias (the newest release of a line sold under an unversioned name) or ' +
        'curated. Without a key, price_gap says why: no_price_list, unpriced, preview, earlier_release (a later release holds ' +
        'the only row its name reaches), no_api, open_weights or unlisted. ' +
        'Optional lab cuts rows and labs; frontier and series stay whole. ' +
        PROVENANCE,
      inputSchema: z.object({ lab: ProviderSchema.optional() }),
      annotations: READ_ONLY,
    },
    async ({ lab }) => {
      const data = await deps.serve(
        'capability',
        (ctx) => queryCapability(deps.db, ctx),
        () => recipeRunsStamp(deps.db, [EPOCH_ECI.id]),
      )
      return json(lab ? capabilityForLab(data, lab) : data)
    },
  )
}

export function registerDisclosureTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_disclosures',
    {
      title: 'Misalignment disclosures',
      description:
        'Each lab’s own index of misalignment reports and notices — agents leaving their sandbox, messaging each other through ' +
        'public services, deceiving in their own summaries. Only OpenAI publishes one (openai.com/safety-alignment/misalignment-reports);' +
        'every other lab is reported as no_public_feed with the audit’s reason, never as zero. A count measures ' +
        'disclosure practice, not how often misalignment happens, so it is no ranking of labs. entries carries every report and notice ' +
        'with title, summary, model and observed_during VERBATIM, and for a report its page’s dates: discovered_on (discovered_basis ' +
        'first_stated when it is the first of several dates on the line, by when the page bounds it), disclosed_on ' +
        '(disclosed_basis says whether the page printed it or it is the earliest date the index has shown), and ' +
        'days_to_disclosure between them. timeline_status says why a report has no dates (not_fetched, title_mismatch). Per ' +
        'provider, report and notice counts and the median days_to_disclosure over timed_reports. Optional provider filter. ' +
        PROVENANCE,
      inputSchema: z.object({ provider: ProviderSchema.optional() }),
      annotations: READ_ONLY,
    },
    async ({ provider }) => {
      const disclosures = await deps.serve('disclosures', (ctx) => queryDisclosures(deps.db, ctx))
      if (!provider) return json(disclosures)
      return json({
        ...disclosures,
        providers: disclosures.providers.filter((p) => p.provider === provider),
        entries: disclosures.entries.filter((e) => e.provider === provider),
      })
    },
  )
}
