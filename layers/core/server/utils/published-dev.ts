// The published set in `nuxt dev`, which has no R2 and runs no cron: each payload is built from
// the local database when it is asked for, by the same registry the publisher runs.

import { db } from '@nuxthub/db'

import sourcesYaml from 'raw:~~/sources.yaml'

import { PAYLOADS } from '#server/registries/payloads'

export async function builtSet(): Promise<PublishedSet> {
  const stamp = await terminalStamps(db)
  const context = { ...queryContext(sourcesYaml, stamp.poll), sourceLookups: keptSourceLookups() }
  return setFrom(stamp.key ?? 'never-polled', async (name) => {
    const payload = PAYLOADS.find((p) => p.name === name)
    if (!payload) return null
    const failing = await failingSources(db, stamp.poll, retiredSourceIds(context.registry))
    const files = markFailing(await payload.build(db, context), failing)
    return {
      keys: Object.keys(files),
      // As JSON would bring it back: no undefined fields, and the caller's own copy.
      read: async (key) =>
        key in files ? (JSON.parse(JSON.stringify(files[key])) as unknown) : null,
    }
  })
}
