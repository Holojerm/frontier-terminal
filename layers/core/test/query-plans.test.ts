import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

import { NOT_COMPANY_CONCEPT } from '../../companies/server/db/tables/filings'
import { READ_RUN_STATUSES } from '../server/db/tables/columns'
import { STAMPED_TABLES } from '../server/utils/row-counts'

// Two of these indexes SQLite uses only while a query spells its expression
// the way the index does: a partial index needs the query to repeat its WHERE, and
// an expression index needs the same expression with the same literal. Reword
// either side and the query still returns the right rows, from a full scan,
// with nothing failing. These read the plan off the migrated schema.

async function plan(statement: string): Promise<string> {
  const { results } = await env.DB.prepare(`explain query plan ${statement}`).all<{
    detail: string
  }>()
  return results.map((r) => r.detail).join('\n')
}

describe('queries that depend on how an index is spelled', () => {
  it('the newest read of a source seeks the partial index of runs that read their page', async () => {
    const detail = await plan(
      `select st.source_id, (select s2.fetched_at from source_runs r2 indexed by source_runs_read_idx
          join snapshots s2 on s2.id = r2.snapshot_id
          where r2.source_id = st.source_id and r2.status in ${READ_RUN_STATUSES}
          order by r2.started_at desc limit 1) as read_at
        from source_stats st`,
    )
    expect(detail).toContain('source_runs_read_idx (source_id=?)')
  })

  it('the newest ranking date and the window back from it seek the date expression index', async () => {
    const date = `json_extract("entities"."payload", '$.date')`
    const newest = await plan(
      `select max(${date}) from "entities" where "entities"."entity_type" = 'ranking'`,
    )
    expect(newest).toContain('entities_type_date_idx (entity_type=?)')
    const window = await plan(
      `select "payload" from "entities" where "entities"."entity_type" = 'ranking' and ${date} >= '2026-01-01'`,
    )
    expect(window).toContain('entities_type_date_idx (entity_type=? AND <expr>>?)')
  })

  it('one entity type of the change log is a seek, with or without a date range', async () => {
    const byType = await plan(`select * from "changes" where "changes"."entity_type" = 'model'`)
    expect(byType).toContain('changes_type_detected_idx (entity_type=?)')
    const ranged = await plan(
      `select * from "changes" where "changes"."entity_type" = 'job' and "changes"."detected_at" > '2026-01-01'`,
    )
    expect(ranged).toContain('changes_type_detected_idx (entity_type=? AND detected_at>?)')
  })
})

// Each of these ran as a full scan on every request or every headline lookup
// until 2026-12-09, when D1 answered "overloaded" several times a day.
describe('reads that must not scan their table', () => {
  it('a lookup of headline keys in reported_reviews seeks its key index', async () => {
    const keys = `"reported_reviews"."title_key" in ('a', 'b', 'c')`
    expect(await plan(`select "title_key" from "reported_reviews" where ${keys}`)).toContain(
      'reported_reviews_key_idx (title_key=?)',
    )
    expect(
      await plan(
        `select "title_key", "deals_at", "revenue_at" from "reported_reviews" where ${keys}`,
      ),
    ).toContain('reported_reviews_key_idx (title_key=?)')
  })

  it('the newest withdrawal reads the end of its index', async () => {
    expect(await plan(`select max("withdrawn_at") from "reported_figures"`)).toContain(
      'reported_figures_withdrawn_idx',
    )
  })

  it('the OpenRouter week and month sums read the day rollup, never the ranking rows', async () => {
    const detail = await plan(`select "day", "prefix", "tokens" from "ranking_days"`)
    expect(detail).toContain('ranking_days')
    expect(detail).not.toContain('entities')
  })

  it('the stated filed facts read the partial index that leaves company-concept rows out', async () => {
    const stated = `select * from "filed_facts" where ${NOT_COMPANY_CONCEPT}`
    expect(await plan(stated)).toContain('filed_facts_stated_idx')
    expect(await plan(`${stated} and "filed_facts"."filed" < '2026-01-01'`)).toContain(
      'filed_facts_stated_idx (filed<?)',
    )
    expect(
      await plan(`${stated} and "filed_facts"."concept" in ('a', 'b')`),
      'the deal alerts’ read',
    ).toContain('filed_facts_stated_idx')
  })

  it('the earnings releases read so far seek their kind and status', async () => {
    expect(
      await plan(
        `select "ticker", "accession_no" from "filed_fact_reads" where ("filed_fact_reads"."kind" = 'release' and "filed_fact_reads"."status" = 'ok')`,
      ),
    ).toContain('filed_fact_reads_kind_idx (kind=? AND status=?)')
  })

  it('the grid-load stamp reads the end of its fetched_at index', async () => {
    const detail = await plan(`select max("fetched_at") from "grid_load_days"`)
    expect(detail).toContain('grid_load_days_fetched_idx')
  })

  it('an archive stamp counts one axis from its covering index', async () => {
    const detail = await plan(
      `select max("fetched_at"), count(*) from "archive_captures" where "archive_captures"."axis" = 'gpu'`,
    )
    expect(detail).toContain('COVERING INDEX archive_captures_axis_idx (axis=?)')
  })

  it('an export total sums one table’s counters', async () => {
    const detail = await plan(
      `select coalesce(sum("n"), 0) from "row_counts" where ("row_counts"."table_name" = 'changes' and "row_counts"."key" <> 'ranking')`,
    )
    expect(detail).toContain('(table_name=?)')
    expect(detail).not.toContain('SCAN')
  })

  it.each(STAMPED_TABLES)('%s: a stamp reads its newest fetch from the index', async (table) => {
    const detail = await plan(
      `select (select "n" from "row_counts" where "table_name" = '${table}' and "key" = '') as n, (select max("${table}"."fetched_at") from "${table}") as at`,
    )
    expect(detail).toContain(`${table}_fetched_idx`)
    expect(detail).not.toContain(`SCAN ${table}`)
  })
})
