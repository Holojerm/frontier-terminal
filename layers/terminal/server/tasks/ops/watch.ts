// Cron task, every 30 minutes: run the watchdogs that spool their own ops events, then
// move in what was spooled to KV while D1 was failing (ops-spool.ts), and prune the spool and
// the finished rate-limit windows. This app sends no ops mail: the
// fleet dashboard reads the spool through GET /api/fleet (`ops.kinds`) and is the only
// alert sender.
//
// Each watchdog reads D1 and KV, and the deploy check calls GitHub, which is not worth
// doing more often. The prunes live here because this app has no purge task; without them
// the spool and the rate_limits table would grow without bound.

import rawManifest from '../../../../../fleet.json'
import { fetchMainHead } from '../../../../reliability/server/pipeline/deploy-watch'
import { checkLaunchCoverage } from '#layers/models/server/pipeline/launch-watch'
import { numberInvariants } from '#server/registries/number-invariants'

const manifest = FleetManifestSchema.parse(rawManifest)

const task = defineTask({
  meta: {
    name: 'ops:watch',
    description:
      'Spool an ops event for each part that went quiet or a launch the site hides, then prune the spool',
  },
  async run() {
    // One check per scheduled task, plus the judge, the GDELT job, and
    // the deploy of main: this build's sha against main's head
    // (layers/terminal/server/utils/terminal-freshness.ts).
    const config = useRuntimeConfig()
    const mainHead = manifest.links?.github ? await fetchMainHead(manifest.links.github) : null
    const freshness = await checkFreshness(
      db,
      unstorageLockStore(kv),
      freshnessChecks({
        scheduledTasks: config.scheduledTasks,
        buildSha: config.public.buildSha,
        mainHead,
      }),
    )
    const launch = await checkLaunchCoverage(db, unstorageLockStore(kv))
    if (launch.stale_cells.length) {
      logEvent('warn', 'launch_gap', { ...launch })
    }
    // Once a day; null on the other ticks (layers/core/server/utils/number-invariants.ts).
    const invariants = await checkNumberInvariants(
      (event) => recordOpsEvent(db, event),
      unstorageLockStore(kv),
      numberInvariants(),
    )
    const unspooled = await drainOpsSpool(kv, db)
    const pruned = await pruneOpsEvents(db)
    const rateLimitsPruned = await pruneRateLimits(db)
    return {
      result: {
        freshness,
        stale_cells: launch.stale_cells.length,
        invariants,
        unspooled,
        pruned,
        rateLimitsPruned,
      },
    }
  },
})

export default withHeartbeat(task)
