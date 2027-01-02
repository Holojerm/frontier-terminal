// Cron task: poll every include source but the other ticks' every hour, and the
// six-hourly share at 00/06/12/18 UTC (layers/core/server/pipeline/scopes.ts).
// Same wiring and the same reasons as poll/edgar.ts.

import sourcesYaml from 'raw:~~/sources.yaml'

import { runPoll } from '#layers/core/server/pipeline/poll'
import { recipesForScope } from '#layers/core/server/pipeline/scopes'
import { RECIPES } from '#server/registries/recipes'
import { writeGpuMedianAlerts } from '#layers/compute/server/pipeline/gpu-median-floor'
import { watchMlperfRounds } from '#layers/compute/server/pipeline/mlperf-rounds'
import { MLPERF_INFERENCE } from '#layers/compute/server/recipes/mlperf-inference'
import { runObservationAlerts } from '../../pipeline/observation-alerts'
import { paceSec } from '#layers/core/server/pipeline/sec-pace'
import { evaluateTheses } from '../../../../theses/server/theses/evaluate'
import { runRecipes } from '../../../../core/server/recipes/run'

const task = defineTask({
  meta: {
    name: 'poll:survey',
    description:
      'Fetch every include source (pricing, hiring, EDGAR, rankings); diff and store; evaluate the theses',
  },
  async run({ context }) {
    const config = useRuntimeConfig()
    // The tick's own instant picks its recipes: they run minutes after it starts.
    const tickAt = new Date()
    // One paced fetcher for the poll and the recipes, so the SEC spacing
    // counts the whole tick (layers/core/server/pipeline/sec-pace.ts).
    const fetcher = paceSec(
      createFetcher({
        secContactEmail: config.secContactEmail,
        openrouterApiKey: config.openrouterApiKey,
        githubToken: config.githubToken,
        cloudflareRadarToken: config.cloudflareRadarToken,
        appUrl: config.public.appUrl,
      }),
    )
    const result = await runPoll('survey', {
      db,
      raw: blobRawStore(blob),
      lock: unstorageLockStore(kv),
      fetcher,
      sourcesYaml,
    })
    // The theses read what this tick stored, so they run after it: recipes
    // first (their own fetches), then the evaluation. A failure here must not
    // undo or hide the poll, so it is spooled for the digest.
    const tickRecipes = recipesForScope('survey', RECIPES, tickAt)
    const recipes = await runRecipes(
      db,
      { raw: blobRawStore(blob), fetcher, now: () => new Date() },
      tickRecipes,
    ).catch(async (error: unknown) => {
      await recordOpsEvent(db, { kind: 'recipes_run_failed', detail: String(error) })
      return null
    })
    // On the MLPerf recipe's ticks, one request asks whether MLCommons has
    // published a round its hand-kept lists do not name.
    const mlperfRounds = tickRecipes.some((r) => r.id === MLPERF_INFERENCE.id)
      ? await watchMlperfRounds(db, { fetcher, now: tickAt })
      : null
    // The GPU median rule reads the prices the recipes just stored.
    const gpuMedians = recipes
      ? await writeGpuMedianAlerts(db).catch(async (error: unknown) => {
          await recordOpsEvent(db, { kind: 'gpu_median_alerts_failed', detail: String(error) })
          return null
        })
      : null
    // Adoption, data centers, rate limits and posted pay read the same stored recipes.
    const observationAlerts = recipes ? await runObservationAlerts(db, sourcesYaml) : null
    const theses = await evaluateTheses(db, { sourcesYaml, now: () => new Date() }).catch(
      async (error: unknown) => {
        await recordOpsEvent(db, { kind: 'theses_evaluate_failed', detail: String(error) })
        return null
      },
    )
    await publishAfterPoll(context)
    // The lane's changes and the documents its reviews read are the judge's input.
    await requestJudgeRun()
    return { result, recipes, mlperfRounds, gpuMedians, observationAlerts, theses }
  },
})

export default withHeartbeat(task)
