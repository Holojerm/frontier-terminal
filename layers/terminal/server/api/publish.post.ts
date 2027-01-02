// POST /api/publish: the first set of files for this build's payload epoch, asked for by the
// deploy (scripts/deploy.ts) while the build is uploaded and takes no traffic.
//
// Open on purpose. It only works while the epoch has no manifest, and a build gets traffic
// after it has one, so on the live site this is one R2 read and a "current".

export default defineEventHandler(async (event) => {
  await rateLimitTerminal(event, { name: 'publish', limit: 30, windowSeconds: 60 })
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const build = useRuntimeConfig().public.buildSha || null
  const epoch = publishEpoch()
  const bucket = publishBucket()
  if (!bucket)
    throw createError({ statusCode: 503, message: 'This build has no store to publish to' })
  if (await readManifest(bucket, epoch)) return { status: 'current' as const, epoch, build }
  const result = await publishNow()
  return { status: result?.status ?? 'held', epoch, build }
})
