// Cron task: the credit reader, hourly at :35 (layers/credit/server/ingest.ts). Term sheets
// are filed the evening a deal prices, so an hourly read puts a new deal and its alert
// within the hour. Each run also searches one month of every issuer's term sheets for the
// new-issue curve (sweep.ts), and reads at most TRACKED_DOCS_PER_RUN and
// SWEEP_DOCS_PER_RUN documents. Then the obligations reader (obligations.ts) checks a
// quarter of the companies' submissions feeds and reads at most
// OBLIGATION_FILINGS_PER_RUN 10-Qs and 10-Ks, unless SEC answered 429 already. EDGAR
// requests go through the SEC pacer.

import { paceSec } from '#layers/core/server/pipeline/sec-pace'
import { runCreditReads } from '../../ingest'
import { runObligationReads } from '../../obligations'

const task = defineTask({
  meta: {
    name: 'credit:read',
    description:
      'Read new pricing term sheets and 8-K note pricing releases from EDGAR, the Treasury par curve, one month of every issuer’s term sheets, and the 10-Qs and 10-Ks that state off-balance-sheet obligations; store them and alert on repricing and on obligations that jump',
  },
  async run() {
    const config = useRuntimeConfig()
    const fetcher = paceSec(
      createFetcher({
        secContactEmail: config.secContactEmail,
        appUrl: config.public.appUrl,
      }),
    )
    const raw = blobRawStore(blob)
    const now = new Date()
    const result = await runCreditReads(db, { raw, fetcher, now })
    const obligations = result.rate_limited
      ? null
      : await runObligationReads(db, { raw, fetcher, now })
    return { result: { ...result, obligations } }
  },
})

export default withHeartbeat(task)
