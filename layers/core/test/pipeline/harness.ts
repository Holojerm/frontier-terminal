// Small fakes the pipeline tests share. Kept apart from fixtures.ts, whose import
// loads every committed fixture into the test file's worker.

import type { SQLiteTable } from 'drizzle-orm/sqlite-core'

/** A 200 answer carrying `text`. */
export const ok = (text: string): FetchOutcome => ({
  ok: true,
  status: 200,
  text,
  bytes: text.length,
})

export const missing: FetchOutcome = { ok: false, status: 404, detail: 'HTTP 404' }

/** Empties each table, in order. */
export async function wipe(...tables: SQLiteTable[]): Promise<void> {
  for (const table of tables) await db.delete(table)
}

/** Empties the tables every refresh writes, then each of `more`. */
export async function wipeStore(...more: SQLiteTable[]): Promise<void> {
  await wipe(
    schema.sourceRuns,
    schema.sourceStats,
    schema.alerts,
    schema.changes,
    schema.entities,
    schema.snapshots,
    schema.opsEvents,
    ...more,
  )
}

/** An in-memory LockStore; `values` shows what was written. */
export function memoryStore(): LockStore & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => void values.set(key, value),
    delete: async (key) => void values.delete(key),
  }
}
