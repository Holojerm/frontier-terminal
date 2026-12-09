import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { provenance } from '../../../../core/server/db/tables/columns'

// ─────────────────────────────────────────────
// Reported figures: lab revenue, valuations and funding rounds as press
// headlines state them (pipeline/reported/). Append-only, like the track record,
// but for reported_figures.withdrawn_at.

// One row per GDELT article whose headline names a private lab, an amount and a
// financial word, taken from the rows the press side keeps (gkg_mentions).
// Syndicated copies share a title_key, so the judge reads each headline once.
export const reportedArticles = sqliteTable(
  'reported_articles',
  {
    id: text('id').primaryKey(),
    title_key: text('title_key').notNull(),
    title: text('title').notNull(),
    outlet: text('outlet').notNull(),
    url: text('url').notNull(),
    published_at: text('published_at').notNull(),
    found_at: text('found_at').notNull(),
    // GDELT's GKGRECORDID: with source_url, finds the row in its file. Rows aren't kept whole.
    record_id: text('record_id').notNull(),
    ...provenance,
  },
  (t) => [
    index('reported_articles_key_idx').on(t.title_key, t.published_at),
    index('reported_articles_found_idx').on(t.found_at, t.id),
  ],
)

// One row per headline the judge read: how many figures it found (0 when the
// headline states none we track).
export const reportedReviews = sqliteTable(
  'reported_reviews',
  {
    id: text('id').primaryKey(),
    title_key: text('title_key').notNull(),
    figures: integer('figures').notNull(),
    judged_at: text('judged_at').notNull(),
    // When the headline was read for deal sizes (review.ts). Null for one read
    // before deals were labeled, until the judge reads it again for them.
    deals_at: text('deals_at'),
    // When the headline was read under the 2026-12-04 revenue rules (no one
    // product's revenue, no per-month amount). Null for one read before them,
    // which is read again if it holds a revenue label.
    revenue_at: text('revenue_at'),
  },
  (t) => [
    index('reported_reviews_judged_idx').on(t.judged_at, t.id),
    // Every read of the headlines looks its keys up here, 100 at a time. Unindexed,
    // each lookup read the whole table: 323M rows a day, 40% of the database's reads.
    index('reported_reviews_key_idx').on(t.title_key, t.judged_at),
  ],
)

// One row per figure a headline states, as the judge labeled it and the
// Worker checked it: the amount and the lab are in the headline.
export const reportedFigures = sqliteTable(
  'reported_figures',
  {
    id: text('id').primaryKey(),
    title_key: text('title_key').notNull(),
    article_id: text('article_id').notNull(),
    lab: text('lab').notNull(),
    metric: text('metric').notNull(),
    basis: text('basis').notNull(), // reported | sought | projected
    counterparty: text('counterparty'),
    currency: text('currency').notNull(), // USD | EUR
    amount: real('amount').notNull(),
    amount_text: text('amount_text').notNull(),
    period: text('period'),
    published_at: text('published_at').notNull(),
    judged_at: text('judged_at').notNull(),
    withdrawn_at: text('withdrawn_at'),
    ...provenance,
  },
  (t) => [
    index('reported_figures_lab_idx').on(t.lab, t.metric, t.published_at),
    index('reported_figures_judged_idx').on(t.judged_at, t.id),
    // reportedStamp's max(withdrawn_at), read on every request for a press payload.
    index('reported_figures_withdrawn_idx').on(t.withdrawn_at),
  ],
)

// One row per GDELT GKG file from before GKG_FROM read for figure headlines
// alone (pipeline/reported/archive.ts): no mentions are kept from these files,
// so no alert is ever matched against them. scout: the first file of each
// hour, read for every day. fill: the other three quarter hours of the days
// the scout found figures on, and the day either side.
export const gdeltArchiveFiles = sqliteTable(
  'gdelt_archive_files',
  {
    stamp: text('stamp').primaryKey(),
    pass: text('pass').notNull(), // scout | fill
    status: text('status').notNull(), // ok | missing
    rows: integer('rows').notNull(),
    // Figure headlines the Worker kept from the file.
    figures: integer('figures').notNull(),
    fetched_at: text('fetched_at').notNull(),
    recorded_at: text('recorded_at').notNull(),
  },
  // archiveWork reads max(stamp) per pass on every call.
  (t) => [index('gdelt_archive_files_pass_idx').on(t.pass, t.stamp)],
)
