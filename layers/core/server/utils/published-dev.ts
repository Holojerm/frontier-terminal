// The published set in `nuxt dev`, which has no R2 and runs no cron: each payload is built from
// the local database when it is asked for, by the same registry the publisher runs.

import { db } from '@nuxthub/db'

import sourcesYaml from 'raw:~~/sources.yaml'

import { PAYLOADS } from '#server/registries/payloads'

const open = (files: Record<string, unknown>) => ({
  keys: Object.keys(files),
  // As JSON would bring it back: no undefined fields, and the caller's own copy.
  read: async (key: string) =>
    key in files ? (JSON.parse(JSON.stringify(files[key])) as unknown) : null,
})

export async function builtSet(): Promise<PublishedSet> {
  const stamp = await terminalStamps(db)
  const context = { ...queryContext(sourcesYaml, stamp.poll), sourceLookups: keptSourceLookups() }
  return setFrom(stamp.key ?? 'never-polled', async (name) => {
    const payload = PAYLOADS.find((p) => p.name === name)
    if (!payload) return null
    const failing = await failingSources(db, stamp.poll, retiredSourceIds(context.registry))
    return open(markFailing(await payload.build(db, context), failing))
  })
}

/** The version `name` would have at the last midnight before `at`, built on the spot. */
export async function builtVersion(name: string, at: string): Promise<VersionAnswer> {
  const payload = PAYLOADS.find((p) => p.name === name && p.asOf)
  if (!payload) throw notPublished(`no versions of ${name}`)
  const day = midnight(at.slice(0, 10))
  const context = queryContext(sourcesYaml, await pollStampAt(db, day), undefined, day)
  const files = await payload.build(db, context)
  const { method, unverified } = pointInTimeMeta(context.notes)
  return {
    version: {
      at: day,
      schema_version: SCHEMA_VERSION,
      method,
      unverified,
      event_time: context.notes.eventTime,
    },
    set: setFrom(day, async (asked) => (asked === name ? open(files) : null)),
  }
}
