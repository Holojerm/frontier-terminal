// Reads of row_counts, the per-key counters triggers keep
// (layers/core/server/db/tables/pipeline.ts › rowCounts). Its own file so the
// fleet plugin doesn't load the query layer to read four numbers.

import { and, eq, getTableName, ne, sql } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'

import * as tables from '#server/db/schema'
import type { ExtensionDb } from '#server/utils/extensions'
import type { PipelineDb } from './pipeline-store'

type CountsDb = Pick<PipelineDb | ExtensionDb, 'select'>

export type CountedTable = 'entities' | 'changes' | 'alerts' | 'recipe_observations'

/**
 * A counted table's rows per key (see row_counts in the schema for each
 * table's key), from the counters its triggers keep. count(*) reads every row.
 * A key whose rows are all gone is left out, as a GROUP BY would leave it.
 */
export async function countsByKey(db: CountsDb, table: CountedTable): Promise<Map<string, number>> {
  const rows = await db
    .select({ key: tables.rowCounts.key, n: tables.rowCounts.n })
    .from(tables.rowCounts)
    .where(eq(tables.rowCounts.table_name, table))
  return new Map(rows.filter((r) => r.n > 0).map((r) => [r.key, r.n]))
}

/**
 * A counted table's total, leaving out the rows under `except` (the changes
 * export never serves `ranking` rows). The /export table list asked for these
 * with count(*): 26k rows of changes and 40k of recipe_observations per listing.
 */
export async function countedRows(
  db: CountsDb,
  table: CountedTable,
  except?: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${tables.rowCounts.n}), 0)` })
    .from(tables.rowCounts)
    .where(
      and(
        eq(tables.rowCounts.table_name, table),
        except === undefined ? undefined : ne(tables.rowCounts.key, except),
      ),
    )
  return Number(row?.n ?? 0)
}

/** The tables counted whole, under the key '' (migration 0087), each with an index on fetched_at. */
export const STAMPED_TABLES = [
  'credit_documents',
  'debt_offerings',
  'debt_tranches',
  'obligation_filings',
  'off_balance_obligations',
  'capital_raises',
  'raise_filings',
  'cash_flow_filings',
  'form_d_filings',
  'spv_holdings',
  'spv_reports',
] as const

/**
 * A cache stamp for one of STAMPED_TABLES, as `rows:newest fetched_at`. A route
 * reads its stamp on every request. As count(*) with max() that read the whole
 * table each time (about 100M rows a day across the credit routes, 2026-12-09);
 * this reads the counter row and the end of the fetched_at index. Throws for a
 * table no trigger counts, so a new stamp cannot read 0 for ever.
 */
export async function countedStamp(db: PipelineDb, fetchedAt: SQLiteColumn): Promise<string> {
  const name = getTableName(fetchedAt.table)
  if (!(STAMPED_TABLES as readonly string[]).includes(name)) {
    throw new Error(`${name} has no row_counts triggers: add them before stamping it`)
  }
  const counter = tables.rowCounts
  const [row] = await db.all<{ n: number | null; at: string | null }>(
    sql`select
      (select ${counter.n} from ${counter} where ${counter.table_name} = ${name} and ${counter.key} = '') as n,
      (select max(${fetchedAt}) from ${fetchedAt.table}) as at`,
  )
  return `${row?.n ?? 0}:${row?.at ?? ''}`
}

/** Every counted table's total, in one read of the counters. */
export async function countedTotals(db: CountsDb): Promise<Record<CountedTable, number>> {
  const rows = await db
    .select({ table: tables.rowCounts.table_name, n: sql<number>`sum(${tables.rowCounts.n})` })
    .from(tables.rowCounts)
    .groupBy(tables.rowCounts.table_name)
  const of = (table: CountedTable) => rows.find((r) => r.table === table)?.n ?? 0
  return {
    entities: of('entities'),
    changes: of('changes'),
    alerts: of('alerts'),
    recipe_observations: of('recipe_observations'),
  }
}
