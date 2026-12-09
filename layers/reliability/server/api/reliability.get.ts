// GET /api/reliability: the feed's own track record for due diligence
// (layers/reliability/server/utils/terminal-reliability.ts). Takes no input; `as_of`
// is refused, since the rollup is kept for the present.

import manifest from '~~/fleet.json'

import { repoSlug, workflowRunsUrl } from '../pipeline/reliability/deploys'

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'reliability', limit: 60, windowSeconds: 60 })
  const repoUrl = manifest.links.github ?? ''
  const slug = repoSlug(repoUrl)
  const opts = {
    buildSha: useRuntimeConfig().public.buildSha || null,
    repoUrl,
    runsUrl: slug ? workflowRunsUrl(slug) : '',
  }
  // The rollup, deploy reads and filing records land between polls, so they key the cache too.
  const variant = () => reliabilityStamp(terminalDb)
  return serveTerminal(event, 'reliability', (ctx) => queryReliability(terminalDb, ctx, opts), {
    variant,
  })
})
