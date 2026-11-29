// Cron task: the credit reader, hourly at :35 (layers/credit/server/ingest.ts). Term sheets
// are filed the evening a deal prices, so an hourly read puts a new deal and its alert
// within the hour. Each run also searches one month of every issuer's term sheets for the
// new-issue curve (sweep.ts), and reads at most TRACKED_DOCS_PER_RUN and
// SWEEP_DOCS_PER_RUN documents. EDGAR requests go through the SEC pacer.

import { paceSec } from '#layers/core/server/pipeline/sec-pace'
import { runCreditReads } from '../../ingest'

const task = defineTask({
  meta: {
    name: 'credit:read',
    description:
      'Read new pricing term sheets and 8-K note pricing releases from EDGAR, the Treasury par curve, and one month of every issuer’s term sheets; store deals and alert on repricing',
  },
  async run() {
    const config = useRuntimeConfig()
    const fetcher = paceSec(
      createFetcher({
        secContactEmail: config.secContactEmail,
        appUrl: config.public.appUrl,
      }),
    )
    const result = await runCreditReads(db, { raw: blobRawStore(blob), fetcher, now: new Date() })
    return { result }
  },
})

export default withHeartbeat(task)
