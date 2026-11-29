// GET /api/judge/pending: the change rows the judge routine has not seen, plus
// the prompt to judge them with. Bearer NUXT_JUDGE_TOKEN
// (layers/core/server/utils/judge-auth.ts); 404 when unset, 401 on mismatch.
// 410 once NUXT_ANTHROPIC_API_KEY is set: the judge:run task judges in the
// Worker then, and the routine stops on it rather than judging the same rows.
//
// The prompt travels in the response so the routine judges with the prompt this
// deploy shipped, whatever commit its checkout is on. The payload is
// layers/core/server/pipeline/judge/payload.ts. `changes` are oldest first, and
// `through` is the cursor POST /api/judge/alerts accepts for them. Empty
// `changes` with no cell in `class_map_review` is the common case and the
// routine's signal to stop; most review blocks can be non-empty without changes.

import judgePrompt from 'raw:../../pipeline/judge/judge-explain.prompt.md'
import sourcesYaml from 'raw:~~/sources.yaml'

import { readJudgePending } from '../../pipeline/judge/payload'

export default defineEventHandler(async (event) => {
  await rateLimit(event, { name: 'judge', limit: 30, windowSeconds: 60 })
  setResponseHeader(event, 'Cache-Control', 'no-store')
  await requireJudgeToken(event)
  if (useRuntimeConfig(event).anthropicApiKey) {
    throw createError({ statusCode: 410, message: 'The judge runs in the Worker (judge:run)' })
  }

  const { blocks, ...pending } = await readJudgePending(
    db,
    blobRawReader(blob),
    sourcesYaml,
    new Date(),
  )
  return { schema: 1, ...pending, ...blocks, prompt: judgePrompt }
})
