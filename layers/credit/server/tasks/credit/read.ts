// Cron task: the credit reader, hourly at :35 (layers/credit/server/ingest.ts), then the
// obligations reader (obligations.ts), the capital-raises reader (raises.ts), the financing
// reader (cash-flow.ts), which share each submissions feed they fetch, and the Form D reader
// (form-d.ts) for the private companies, and
// the campus-vehicle reader (spv-reads.ts), which reads the vehicles' notes from their holders'
// N-PORT reports, and the campus-vehicle finder (spv-find.ts), which searches for filings that
// may name a new vehicle for the judge and looks up the notes of one it found. Term sheets are filed the evening a deal prices, so an
// hourly read puts a new deal and its alert within the hour.

import { paceSec } from '#layers/core/server/pipeline/sec-pace'
import { runCashFlowReads } from '../../cash-flow'
import { runFormDReads } from '../../form-d'
import { runCreditReads } from '../../ingest'
import { runObligationReads } from '../../obligations'
import { runRaiseReads, shareFeeds } from '../../raises'
import { runSpvFinds } from '../../spv-find'
import { runSpvReads } from '../../spv-reads'

const task = defineTask({
  meta: {
    name: 'credit:read',
    description:
      'Read new pricing term sheets and 8-K note pricing releases from EDGAR, the Treasury par curve, one month of every issuer’s term sheets, the 10-Qs and 10-Ks that state off-balance-sheet obligations, the 8-Ks, 6-Ks and prospectus supplements that report a raise, the cash-flow statements and at-the-market sales of the 10-Qs and 10-Ks, the private companies’ Form D notices, the fund reports that hold the campus vehicles’ notes and the filings that may name a new vehicle; store them and alert on repricing, on obligations that jump, and on new raises',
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
    const financing =
      raises === null || raises.rate_limited
        ? null
        : await runCashFlowReads(db, { raw, fetcher, now })
    const formD =
      financing === null || financing.rate_limited
        ? null
        : await runFormDReads(db, { raw, fetcher, now })
    const spv =
      formD === null || formD.rate_limited ? null : await runSpvReads(db, { raw, fetcher, now })
    const spvFinds =
      spv === null || spv.rate_limited ? null : await runSpvFinds(db, { raw, fetcher, now })
    // A vehicle the judge tied and the notes search published waits for the next judge run's
    // offer; a document fetched this run is offered at once.
    if (spvFinds?.read.some((r) => r.excerpts > 0)) await requestJudgeRun()
    return {
      result: {
        ...result,
        obligations,
        raises,
        financing,
        form_d: formD,
        spv,
        spv_finds: spvFinds,
      },
    }
  },
})

export default withHeartbeat(task)
