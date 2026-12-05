// Token volumes companies state in their own words (/api/token-claims).

import { z } from 'zod'

export function registerTokenClaimTools({ server, deps, read }: McpKit): void {
  server.registerTool(
    'get_token_claims',
    {
      title: 'Stated token volumes',
      description:
        'Token volumes companies stated in their own words, newest first: read from the earnings calls we hold (the 8-K/6-K exhibits, the transcripts companies post, our transcripts of replays) ' +
        'and hand-read from labs’ and inference clouds’ own pages, never from social posts or press reports. Each row has company, ticker (listed companies), lab (a tracked lab, else null), stated_on, ' +
        'tokens over per (minute, day, week, month, quarter, year, to_date), per_day (the figure spread over its period; null for a running total), qualifier (exact, about, more_than, nearly, at_least), ' +
        'scope (what a page says was counted), a quote of at most 25 words, and origin (call or page). companies gives each company’s newest rate. ' +
        'Each company picks its own number, timing and counting, so claims don’t add up and are NOT market share; counts of customers past a mark and tokens per GPU or watt are left out. ' +
        'Optional lab keeps one lab’s claims. ' +
        PROVENANCE,
      inputSchema: z.object({ lab: ProviderSchema.optional(), as_of: AsOfSchema }),
      annotations: READ_ONLY,
    },
    ({ lab, as_of }) =>
      asOfErrors(async () => {
        const data = await read(
          'token-claims',
          as_of,
          (ctx) => queryTokenClaims(deps.db, ctx),
          await tokenClaimsStamp(deps.db),
          'filed',
        )
        return json(lab ? tokenClaimsForLab(data, lab) : data)
      }),
  )
}
