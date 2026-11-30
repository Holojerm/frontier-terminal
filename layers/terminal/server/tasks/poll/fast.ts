// Cron task: the fast tick, every fifteen minutes on minutes no other trigger
// uses: the status pages, OpenRouter's model list, Meta's model pages and the
// newsroom feeds (layers/core/server/pipeline/scopes.ts). Same wiring and the
// same reasons as poll/edgar.ts. The newsroom posts are stored here and read by
// the track record's own task (track-record:search).

import sourcesYaml from 'raw:~~/sources.yaml'

import { runPoll } from '#layers/core/server/pipeline/poll'
import { recipesForScope } from '#layers/core/server/pipeline/scopes'
import { RECIPES } from '#server/registries/recipes'
import { runRecipes } from '../../../../core/server/recipes/run'

const task = defineTask({
  meta: {
    name: 'poll:fast',
    description:
      'Fetch the status pages, OpenRouter’s model list, Meta’s model pages and the newsroom feeds; diff and store',
  },
  async run({ context }) {
    const config = useRuntimeConfig()
    const fetcher = createFetcher({
      secContactEmail: config.secContactEmail,
      openrouterApiKey: config.openrouterApiKey,
      appUrl: config.public.appUrl,
    })
    const result = await runPoll('fast', {
      db,
      raw: blobRawStore(blob),
      lock: unstorageLockStore(kv),
      fetcher,
      sourcesYaml,
    })
    // A recipe failure must not undo or hide the poll, so it is spooled.
    const recipes = await runRecipes(
      db,
      { raw: blobRawStore(blob), fetcher, now: () => new Date() },
      recipesForScope('fast', RECIPES, new Date()),
    ).catch(async (error: unknown) => {
      await recordOpsEvent(db, { kind: 'recipes_run_failed', detail: String(error) })
      return null
    })
    await warmAfterPoll(context)
    // The tick's changes are the judge's input; with none pending its run is idle.
    await requestJudgeRun()
    return { result, recipes }
  },
})

export default withHeartbeat(task)
