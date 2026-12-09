import { env } from 'cloudflare:test'
import { and, eq, getTableColumns, getTableName, is, sql } from 'drizzle-orm'
import { SQLiteTable, type SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'

import { STAMPED_TABLES, countedRows, countedStamp } from '../server/utils/row-counts'

// row_counts and alert_cites are written by triggers (migration 0060), never
// by the pipeline. These write the counted tables the ways the writers do
// (insert, upsert, insert-or-ignore, delete) and hold the derived rows to what
// a count(*) or a walk of change_ids would say. The tests share one store, so
// each uses its own ids.

const AT = '2026-08-22T12:00:00.000Z'
const prov = { source_url: 'https://example.com/a', fetched_at: AT }

const entity = (source_id: string, entity_key: string) => ({
  source_id,
  entity_key,
  entity_type: 'job',
  provider: 'openai',
  content_hash: 'h1',
  payload: '{}',
  snapshot_id: 's1',
  first_seen_at: AT,
  ...prov,
})

const change = (id: string, provider: string, entity_type: string) => ({
  id,
  entity_key: `${entity_type}:${id}`,
  entity_type,
  provider,
  change_type: 'added',
  detected_at: AT,
  ...prov,
})

const alert = (id: string, changeIds: string[]) => ({
  id,
  severity: 'notable',
  headline: 'h',
  explanation: 'e',
  change_ids: JSON.stringify(changeIds),
  rule: 'r',
  created_at: AT,
  ...prov,
})

async function scanned(table: 'entities' | 'changes', key: 'source_id' | 'entity_type') {
  const { results } = await env.DB.prepare(
    `select ${key} as key, count(*) as n from ${table} group by ${key}`,
  ).all<{ key: string; n: number }>()
  return new Map(results.map((r) => [r.key, r.n]))
}

describe('row_counts follows every kind of write', () => {
  it('entities: inserts count, an upsert of a stored row does not, a delete uncounts', async () => {
    await db.insert(schema.entities).values([entity('a', '1'), entity('a', '2'), entity('b', '1')])
    await db
      .insert(schema.entities)
      .values(entity('a', '1'))
      .onConflictDoUpdate({
        target: [schema.entities.source_id, schema.entities.entity_key],
        set: { content_hash: 'h2' },
      })
    expect(await countsByKey(db, 'entities')).toEqual(await scanned('entities', 'source_id'))
    expect((await countedTotals(db)).entities).toBe(3)

    await db
      .delete(schema.entities)
      .where(and(eq(schema.entities.source_id, 'a'), eq(schema.entities.entity_key, '2')))
    await db.delete(schema.entities).where(eq(schema.entities.source_id, 'b'))
    // A source whose rows are all gone is left out, as a GROUP BY leaves it out.
    expect(await countsByKey(db, 'entities')).toEqual(new Map([['a', 1]]))
    expect(await countsByKey(db, 'entities')).toEqual(await scanned('entities', 'source_id'))
  })

  it('changes: a change id already logged is ignored and not counted twice', async () => {
    await db
      .insert(schema.changes)
      .values([change('c1', 'openai', 'model'), change('c2', 'anthropic', 'job')])
    await db
      .insert(schema.changes)
      .values(change('c1', 'openai', 'model'))
      .onConflictDoNothing()
    expect(await countsByKey(db, 'changes')).toEqual(await scanned('changes', 'entity_type'))
    expect((await countedTotals(db)).changes).toBe(2)
  })

  it('alerts: counted once, and cited under each lab and entity type its changes carry', async () => {
    await db
      .insert(schema.changes)
      .values([
        change('d1', 'openai', 'model'),
        change('d2', 'anthropic', 'job'),
        change('d3', 'anthropic', 'job'),
      ])
    await db.insert(schema.alerts).values(alert('a1', ['d1', 'd2', 'd3']))
    await db
      .insert(schema.alerts)
      .values(alert('a1', ['d1']))
      .onConflictDoNothing()
    // An alert citing nothing we stored is counted and matches no lab.
    await db.insert(schema.alerts).values(alert('a2', ['gone']))

    expect((await countedTotals(db)).alerts).toBe(2)
    const cites = await db
      .select()
      .from(schema.alertCites)
      .orderBy(sql`${schema.alertCites.provider}`)
    expect(cites).toEqual([
      { alert_id: 'a1', provider: 'anthropic', entity_type: 'job' },
      { alert_id: 'a1', provider: 'openai', entity_type: 'model' },
    ])
  })
})

describe('an export total', () => {
  it('sums a table’s counters, leaving a key out when asked', async () => {
    // Other tests' rows are counted too, so this reads what two keys of its own add.
    const before = await countedRows(db, 'changes')
    await env.DB.prepare(
      `insert into row_counts (table_name, key, n) values ('changes', 'test-kept', 4), ('changes', 'test-left-out', 9)`,
    ).run()
    try {
      expect(await countedRows(db, 'changes')).toBe(before + 13)
      // What the /export table list shows: the change log without OpenRouter's ranking rows.
      expect(await countedRows(db, 'changes', 'test-left-out')).toBe(before + 4)
    } finally {
      await env.DB.prepare(`delete from row_counts where key like 'test-%'`).run()
    }
  })

  it('is 0 for a table with no counter rows', async () => {
    expect(await countedRows(db, 'no_such_table' as 'changes')).toBe(0)
  })
})

// The credit tables are counted whole (migration 0087) so a cache stamp reads
// one counter row. A row is written with raw SQL from the table's own column
// list, so a table added to STAMPED_TABLES is covered without a fixture.
describe('the tables counted whole', () => {
  const one = async <T>(statement: string, ...binds: unknown[]) =>
    env.DB.prepare(statement)
      .bind(...binds)
      .first<T>()

  it.each(STAMPED_TABLES)('%s: its counter and stamp follow a write and a delete', async (name) => {
    const table = Object.values(schema).find(
      (t): t is SQLiteTable => is(t, SQLiteTable) && getTableName(t) === name,
    )!
    const fetchedAt = getTableColumns(table).fetched_at as SQLiteColumn
    const { results: columns } = await env.DB.prepare(`pragma table_info(${name})`).all<{
      name: string
      type: string
      notnull: number
      dflt_value: string | null
    }>()
    const required = columns.filter((c) => c.notnull === 1 && c.dflt_value === null)
    const value = (c: { name: string; type: string }) =>
      c.name === 'fetched_at' ? AT : c.type.toUpperCase() === 'TEXT' ? `counted-${c.name}` : 1
    await env.DB.prepare(
      `insert into ${name} (${required.map((c) => `"${c.name}"`).join(', ')}) values (${required.map(() => '?').join(', ')})`,
    )
      .bind(...required.map(value))
      .run()

    const counter = () =>
      one<{ n: number }>(`select n from row_counts where table_name = ? and key = ''`, name)
    const scan = () => one<{ n: number }>(`select count(*) as n from ${name}`)
    expect((await counter())?.n).toBe((await scan())?.n)
    expect(await countedStamp(db, fetchedAt)).toBe(`${(await scan())?.n}:${AT}`)

    await env.DB.prepare(`delete from ${name} where fetched_at = ?`).bind(AT).run()
    expect((await counter())?.n).toBe((await scan())?.n)
  })

  it('refuses to stamp a table no trigger counts', async () => {
    await expect(countedStamp(db, schema.snapshots.fetched_at)).rejects.toThrow(
      'no row_counts triggers',
    )
  })
})
