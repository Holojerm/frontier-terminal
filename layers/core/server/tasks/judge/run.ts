// Cron task: the judge, hourly at :13, on the Claude API
// (layers/core/server/pipeline/judge/api-run.ts). Nothing else judges, so a
// missing NUXT_ANTHROPIC_API_KEY throws: withHeartbeat spools task_failed at
// once, rather than judge_silent three hours later.

import judgePrompt from 'raw:../../pipeline/judge/judge-explain.prompt.md'
import sourcesYaml from 'raw:~~/sources.yaml'

import { anthropicJudge } from '../../pipeline/judge/api-client'
import { JUDGE_API_OPS_PATH, runJudgeOnApi } from '../../pipeline/judge/api-run'
import { JUDGE_OFFER_KEYS, readJudgePending } from '../../pipeline/judge/payload'
import { submitJudgeRun } from '../../pipeline/judge/submit'

const task = defineTask({
  meta: {
    name: 'judge:run',
    description: 'Judge the pending changes and reviews with Claude Opus 5.5 on the Claude API',
  },
  async run() {
    const apiKey = useRuntimeConfig().anthropicApiKey
    if (!apiKey) throw new Error('NUXT_ANTHROPIC_API_KEY is not set')

    const now = new Date()
    const readRaw = blobRawReader(blob)
    const nitro = useNitroApp()
    const result = await runJudgeOnApi({
      pending: await readJudgePending(db, readRaw, sourcesYaml, now),
      offerKeys: JUDGE_OFFER_KEYS,
      prompt: judgePrompt,
      now,
      complete: anthropicJudge(apiKey),
      submit: (raw) =>
        submitJudgeRun(db, raw, {
          source: 'api',
          readRaw,
          sourcesYaml,
          applied: (ctx) => nitro.hooks.callHook('judge:applied', ctx),
        }),
      spool: (detail) =>
        recordOpsEvent(db, { kind: 'judge_api_failed', detail, path: JUDGE_API_OPS_PATH }),
    })
    return { result }
  },
})

export default withHeartbeat(task)
