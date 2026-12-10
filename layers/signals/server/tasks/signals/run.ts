// Cron task: the signals harness, daily at 07:10 UTC after signals:prices.
// Records and settles the forward calls (signals/forward-rules.ts), then scores
// every registered series against its tickers and replaces signal_results
// (signals/run.ts). A forward-call failure spools an ops event and the
// harness still runs. An overnight move in the price panel that no known split
// explains spools one too, once per jump while its event is in the spool.

import sourcesYaml from 'raw:~~/sources.yaml'

import { KIND_FORWARD_CALLS_FAILED } from '../../signals/forward-calls'
import { runForwardCalls, type ForwardRunReport } from '../../signals/forward-rules'
import { reportJumps, runSignals } from '../../signals/run'

const task = defineTask({
  meta: {
    name: 'signals:run',
    description: 'Score every registered signal against forward market-adjusted returns',
  },
  async run() {
    const now = () => new Date()
    const ctx = queryContext(sourcesYaml, null, now)
    const appUrl = useRuntimeConfig().public.appUrl
    let forward: ForwardRunReport | { failed: string }
    try {
      forward = await runForwardCalls(db, {
        revenue: await queryRevenue(db, ctx),
        now: now(),
        appUrl,
      })
    } catch (error) {
      forward = { failed: String(error) }
      await recordOpsEvent(db, {
        kind: KIND_FORWARD_CALLS_FAILED,
        detail: forward.failed.slice(0, 500),
      })
    }
    const report = await runSignals(db, { ctx, now, id: crypto.randomUUID(), appUrl })
    try {
      await reportJumps(db, unstorageLockStore(kv), report.jumps, now())
    } catch (error) {
      // KV refused a marker. The results are written, and tomorrow's run reports the jumps.
      logEvent('error', 'price_jump_report_failed', { error: String(error) })
    }
    return { result: { ...report, forward } }
  },
})

export default withHeartbeat(task)
