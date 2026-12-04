// The judge on the Claude API (layers/core/server/pipeline/judge/api-run.ts). It
// runs when a tick stores new data, off a `judge.run` message
// (layers/core/server/utils/judge-trigger.ts), and hourly at :13 as the backstop;
// both hold one KV lease, and queued runs stand down past the daily spend cap.
// Nothing else judges, so a missing NUXT_ANTHROPIC_API_KEY throws: withHeartbeat
// spools task_failed at once, rather than judge_silent three hours later.

import judgePrompt from 'raw:../../pipeline/judge/judge-explain.prompt.md'
import sourcesYaml from 'raw:~~/sources.yaml'

import { anthropicJudge } from '../../pipeline/judge/api-client'
import {
  JUDGE_API_OPS_PATH,
  judgeCostUsd,
  runJudgeOnApi,
  type JudgeApiRunResult,
} from '../../pipeline/judge/api-run'
import { JUDGE_OFFER_KEYS, readJudgePending } from '../../pipeline/judge/payload'
import { submitJudgeRun } from '../../pipeline/judge/submit'
import { useNitroHooks } from 'nitro/app'

type JudgeTaskResult =
  | (JudgeApiRunResult & { trigger: 'event' | 'cron' })
  | { outcome: 'capped'; spent_usd: number }
  | { outcome: 'held'; heldBy: string }

const task = defineTask({
  meta: {
    name: 'judge:run',
    description: 'Judge the pending changes and reviews with Claude Opus 5.5 on the Claude API',
  },
  async run({ payload }): Promise<{ result: JudgeTaskResult }> {
    const config = useRuntimeConfig()
    const apiKey = config.anthropicApiKey
    if (!apiKey) throw new Error('NUXT_ANTHROPIC_API_KEY is not set')
    const trigger = payload?.trigger === 'event' ? 'event' : 'cron'

    if (trigger === 'event') {
      const spent = await judgeSpentToday(kvStore, new Date())
      if (overJudgeCap(spent, Number(config.judgeDailyUsd))) {
        return { result: { outcome: 'capped', spent_usd: spent } }
      }
    }

    const readRaw = blobRawReader(blob)
    const hooks = useNitroHooks()
    const leased = await withLock(
      unstorageLockStore(kv),
      JUDGE_LOCK,
      `judge:${trigger}`,
      async () => {
        const now = new Date()
        const pending = await readJudgePending(db, readRaw, sourcesYaml, now)
        const result = await runJudgeOnApi({
          pending,
          offerKeys: JUDGE_OFFER_KEYS,
          prompt: judgePrompt,
          now,
          complete: anthropicJudge(apiKey),
          submit: (raw) =>
            submitJudgeRun(db, raw, {
              source: 'api',
              readRaw,
              sourcesYaml,
              applied: (ctx) => hooks.callHook('judge:applied', ctx),
            }),
          spool: (detail) =>
            recordOpsEvent(db, { kind: 'judge_api_failed', detail, path: JUDGE_API_OPS_PATH }),
        })
        return { result, backlog: pending.total_pending > pending.changes.length }
      },
    )

    if (leased.skipped) {
      // The holder read the store before this request's data landed, so ask again.
      await requestJudgeRun()
      return { result: { outcome: 'held', heldBy: leased.heldBy } }
    }
    const { result, backlog } = leased.result
    if ('usage' in result && result.usage) {
      const spent = await recordJudgeSpend(kvStore, new Date(), judgeCostUsd(result.usage))
      logEvent('info', 'judge_run_cost', { trigger, outcome: result.outcome, spent_usd: spent })
    }
    // More changes than one run takes: judge the rest now, not at the next tick.
    if (result.outcome === 'submitted' && backlog) await requestJudgeRun(kvStore, new Date(), 0)
    return { result: { ...result, trigger } }
  },
})

export default withHeartbeat(task)
