// Cron task: the credit reader, hourly at :35 (layers/credit/server/ingest.ts), then the
// obligations reader (obligations.ts) and the capital-raises reader (raises.ts), which share
// each submissions feed they fetch. Term sheets are filed the evening a deal prices, so an
// hourly read puts a new deal and its alert within the hour.

import { paceSec } from '#layers/core/server/pipeline/sec-pace'
import { runCreditReads } from '../../ingest'
import { runObligationReads } from '../../obligations'
import { runRaiseReads, shareFeeds } from '../../raises'

const task = defineTask({
  meta: {
    name: 'credit:read',
    description:
      'Read new pricing term sheets and 8-K note pricing releases from EDGAR, the Treasury par curve, one month of every issuer’s term sheets, the 10-Qs and 10-Ks that state off-balance-sheet obligations, and the 8-Ks and prospectus supplements that report a raise; store them and alert on repricing, on obligations that jump, and on new raises',
  },
  async run() {
    const config = useRuntimeConfig()
    const fetcher = shareFeeds(
      paceSec(
        createFetcher({
          secContactEmail: config.secContactEmail,
          appUrl: config.public.appUrl,
        }),
      ),
    )
    const raw = blobRawStore(blob)
    const now = new Date()
    const result = await runCreditReads(db, { raw, fetcher, now })
    const obligations = result.rate_limited
      ? null
      : await runObligationReads(db, { raw, fetcher, now })
    const raises =
      result.rate_limited || obligations?.rate_limited
        ? null
        : await runRaiseReads(db, { raw, fetcher, now })
    return { result: { ...result, obligations, raises } }
  },
})

export default withHeartbeat(task)
