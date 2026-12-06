// Gives each test file an empty, fully migrated D1 and empty KV and R2.
//
// vitest.config.ts turns `isolate` off, so the files a worker runs share one module graph
// and one set of bindings: imports are evaluated once per worker instead of once per file,
// which was most of the suite's time. Storage carries over between those files, so it is
// wiped here before each one. A freshly migrated database holds no rows (every migration
// that inserts copies from tables that start empty), so deleting every row returns it to
// that state; the migrations themselves run once per worker, since applyD1Migrations skips
// the ones d1_migrations already lists.
//
// The shared graph also means the first file to load a module fixes which `vi.mock` of its
// dependencies it sees. A file that asserts on its own mock of a module another file also
// mocks calls `vi.resetModules()` and then `await import()`s the module under test
// (.claude/docs/gotchas.md › Two test files that `vi.mock` one module differently).
//
// NuxtHub's auto-imported `db`, `kv` and `blob` find their bindings on
// globalThis.__env__, which Nitro's Cloudflare handler sets before every
// invocation. Setting it here points them at the test bindings.

import { applyD1Migrations, env } from 'cloudflare:test'
import { afterAll, beforeAll, vi } from 'vitest'

Object.assign(globalThis, { __env__: env })

async function emptyD1(db: D1Database) {
  const { results } = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
    )
    .all<{ name: string }>()
  // Delete triggers keep row_counts in step, so it is emptied after the tables they watch.
  const tables = results.map((r) => r.name).filter((n) => n !== 'row_counts')
  await db.batch([
    db.prepare('PRAGMA defer_foreign_keys = on'),
    ...[...tables, 'row_counts'].map((t) => db.prepare(`DELETE FROM "${t}"`)),
  ])
}

async function emptyKv(kv: KVNamespace) {
  let cursor: string | undefined
  do {
    const page = await kv.list({ cursor })
    await Promise.all(page.keys.map((k) => kv.delete(k.name)))
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
}

async function emptyR2(bucket: R2Bucket) {
  let cursor: string | undefined
  do {
    const page = await bucket.list({ cursor })
    if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
  await Promise.all([
    emptyD1(env.DB),
    emptyKv(env.KV),
    emptyR2(env.BLOB),
    emptyR2(env.BULK_LICENSED),
  ])
})

// Module state a file can leave behind for the next one (these helpers are auto-imported, as
// in every test file). Registries filled at import time (public pages, ops severities,
// parsers) are left alone: their modules are not evaluated again for a later file, so
// clearing them would leave that file without them. Spies are restored too: a file that
// silences console.warn would otherwise silence it for every later file in the worker.
afterAll(() => {
  vi.restoreAllMocks()
  clearExtensionsForTest()
  resetUnauthenticatedOpsThrottleForTest()
  resetIdentitySaltCache()
  clearApiKeyCacheForTest()
})
