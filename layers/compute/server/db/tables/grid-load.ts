import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// ─────────────────────────────────────────────
// Grid load where the lab sites are (layers/compute/server/power/grid-load*.ts, /api/grid-load)
// ─────────────────────────────────────────────
// One row per balancing authority and local day: EIA-930's adjusted hourly demand
// summed over the hours that carry a value. A day is restated in place when EIA
// revises it; `fetched_at` is the read it last came from.
export const gridLoadDays = sqliteTable(
  'grid_load_days',
  {
    ba: text('ba').notNull(),
    date: text('date').notNull(),
    mwh: real('mwh').notNull(),
    hours: integer('hours').notNull(),
    raw_key: text('raw_key').notNull(),
    first_seen_at: text('first_seen_at').notNull(),
    ...provenance,
  },
  (t) => [
    primaryKey({ columns: [t.ba, t.date] }),
    // gridLoadStamp reads max(fetched_at) on every /api/grid-load request: 26k rows without it.
    index('grid_load_days_fetched_idx').on(t.fetched_at),
  ],
)

// One row per six-month file read: the walk back to 2018 and the unchanged
// check on the current half both read it.
export const gridLoadFiles = sqliteTable('grid_load_files', {
  // 2026H2
  period: text('period').primaryKey(),
  url: text('url').notNull(),
  // read | failed
  status: text('status').notNull(),
  detail: text('detail'),
  etag: text('etag'),
  content_hash: text('content_hash'),
  days: integer('days').notNull(),
  raw_key: text('raw_key'),
  read_at: text('read_at').notNull(),
})

// One row per ERCOT report read for its large-load figures: each Monthly
// Operational Overview posted on the Board of Directors pages, and each ERCOT
// Monthly on the presentations page. A report is a vintage: it is read once,
// and a later report that restates a month is stored beside it, never over it.
export const ercotLargeLoadReports = sqliteTable('ercot_large_load_reports', {
  url: text('url').primaryKey(),
  // operational-overview | monthly
  series: text('series').notNull(),
  title: text('title').notNull(),
  // The date in ERCOT's file path, the day it was posted.
  posted: text('posted').notNull(),
  // read (figures found) | none (read, no figure stated) | failed
  status: text('status').notNull(),
  detail: text('detail'),
  facts: integer('facts').notNull(),
  raw_key: text('raw_key'),
  read_at: text('read_at').notNull(),
})

// One row per figure a report states, with the sentence it was read from.
export const ercotLargeLoadFacts = sqliteTable(
  'ercot_large_load_facts',
  {
    id: text('id').primaryKey(),
    report_url: text('report_url').notNull(),
    metric: text('metric').notNull(),
    period: text('period').notNull(),
    value: real('value').notNull(),
    qualifier: text('qualifier'),
    horizon: text('horizon'),
    quote: text('quote').notNull(),
    posted: text('posted').notNull(),
    raw_key: text('raw_key').notNull(),
    ...provenance,
  },
  (t) => [index('ercot_large_load_facts_metric_idx').on(t.metric, t.period)],
)
