// The judge's half of reported figures. readJudgePending offers each
// unread headline as a FIGURE REVIEW entry; submitJudgeRun sends back
// the figures it states, labeled. A label is kept only when its amount is one
// the headline writes, its lab is one the headline names, any period's year
// is in the headline, and a deal's other company is named there as written.
// A headline is read once (syndicated copies share its title_key, and the
// earliest copy stands for all), and again only when the rules changed under
// it. One read before deal sizes were labeled that uses a deal word is offered
// once more, and only that reading's deals are kept. One read before the
// revenue rules of 2026-12-04 that holds a revenue label is offered
// once more too: that reading's revenue labels replace the first's, and a
// first label it drops is withdrawn (withdrawn_at), never deleted. An amount the
// headline gives only for comparison ("up from $1.1 billion a year ago") is not
// stored as the lab's figure (periods.ts); the reading's other labels are.

import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'

import * as tables from '#server/db/schema'
import { GKG_FROM } from '../track-record/gkg'
import {
  DEAL_WORDS,
  REPORTED_LABS,
  amountsIn,
  labsIn,
  type Amount,
  type ReportedLab,
} from './figures'
import { comparisonAmount } from './periods'
import { judgeReview } from '#layers/core/server/pipeline/judge/review'

/** Headlines offered per run. */
const FIGURE_REVIEW_LIMIT = 60

const FIGURE_METRICS = [
  'revenue_run_rate',
  'revenue',
  'valuation',
  'funding',
  'funding_total',
] as const

/**
 * Deal sizes. commitment: what the lab agreed to buy from one company.
 * investment: what one company put into the lab. financing: what one company
 * lends it. commitment_total: everything the lab has agreed to buy, from all.
 */
export const DEAL_METRICS = ['commitment', 'investment', 'financing', 'commitment_total'] as const
export type DealMetric = (typeof DEAL_METRICS)[number]

export const METRICS = [...FIGURE_METRICS, ...DEAL_METRICS] as const
export type Metric = (typeof METRICS)[number]

export const isDealMetric = (metric: string): metric is DealMetric =>
  (DEAL_METRICS as readonly string[]).includes(metric)

/** The lab's own revenue: what the 2026-12-04 rules read again. */
export const REVENUE_METRICS = ['revenue_run_rate', 'revenue'] as const
const isRevenueMetric = (metric: string) => (REVENUE_METRICS as readonly string[]).includes(metric)

// An amount the headline gives per month, week or day: "$2 billion per month",
// "$80 million a month", "$1 Billion Monthly Revenue", "$100M+/month". It is
// neither a run rate nor a period's revenue as written.
const PER_UNIT_OF_TIME =
  /^\+?\s*(?:(?:a|per|each|every)\s+(?:month|week|day)\b|\/\s*(?:month|mo|week|day)\b|(?:monthly|weekly|daily)\b)/i

/** True when the headline writes `amount` as a per-month, per-week or per-day figure. */
export function perUnitOfTime(title: string, amount: string): boolean {
  for (let at = title.indexOf(amount); at !== -1; at = title.indexOf(amount, at + 1)) {
    if (PER_UNIT_OF_TIME.test(title.slice(at + amount.length))) return true
  }
  return false
}

/** A deal with one other company, which the label must name. */
const namesCounterparty = (metric: string) => isDealMetric(metric) && metric !== 'commitment_total'

const BASES = ['reported', 'sought', 'projected'] as const
export type Basis = (typeof BASES)[number]

/** A year, a quarter or a month: 2028, 2026-Q3, 2026-09. */
const PERIOD = /^\d{4}(?:-Q[1-4]|-(?:0[1-9]|1[0-2]))?$/

export const JudgeFigure = z.strictObject({
  lab: z.enum(REPORTED_LABS),
  metric: z.enum(METRICS),
  basis: z.enum(BASES),
  /** The amount exactly as the headline writes it. */
  amount: z.string().min(1).max(40),
  period: z.string().regex(PERIOD).nullable(),
  /** The other company in a deal, exactly as the headline names it. Null for every other figure. */
  counterparty: z.string().min(2).max(60).nullable().default(null),
})
export type JudgeFigure = z.infer<typeof JudgeFigure>

const JudgeFigureReading = z.strictObject({
  article_id: z.string().regex(/^[0-9a-f]{64}$/),
  /** Empty when the headline states no figure we track. */
  figures: JudgeFigure.array().max(6),
})
export type JudgeFigureReading = z.infer<typeof JudgeFigureReading>

type Article = typeof tables.reportedArticles.$inferSelect

interface FigureReview {
  article_id: string
  title: string
  outlet: string
  published_at: string
  labs: ReportedLab[]
  amounts: Amount[]
}

export const reviewId = (title_key: string) => contentHash({ title_key })

/**
 * Each read headline's key, with when it was read for deals and under the revenue
 * rules (null: before either), and whether it holds a revenue label still standing.
 */
interface Reviewed {
  deals_at: string | null
  revenue_at: string | null
  revenue_labels: boolean
}

async function reviewedKeys(
  db: PipelineDb,
  keys: readonly string[],
): Promise<Map<string, Reviewed>> {
  const out = new Map<string, Reviewed>()
  for (const group of chunk([...new Set(keys)], D1_MAX_BOUND_PARAMS)) {
    const rows = await db
      .select({
        title_key: tables.reportedReviews.title_key,
        deals_at: tables.reportedReviews.deals_at,
        revenue_at: tables.reportedReviews.revenue_at,
      })
      .from(tables.reportedReviews)
      .where(inArray(tables.reportedReviews.title_key, group))
    for (const r of rows) out.set(r.title_key, { ...r, revenue_labels: false })
  }
  // One read of every standing revenue label (a few hundred keys), not one per chunk of keys.
  const labeled = await db
    .selectDistinct({ title_key: tables.reportedFigures.title_key })
    .from(tables.reportedFigures)
    .where(
      and(
        inArray(tables.reportedFigures.metric, [...REVENUE_METRICS]),
        isNull(tables.reportedFigures.withdrawn_at),
      ),
    )
  for (const { title_key } of labeled) {
    const r = out.get(title_key)
    if (r) r.revenue_labels = true
  }
  return out
}

/** True for a headline read before deals were labeled that may state one. */
const needsDealReading = (title: string, r: Reviewed | undefined) =>
  r?.deals_at === null && DEAL_WORDS.test(title)

/** True for a headline read before the revenue rules that holds a revenue label. */
const needsRevenueReading = (r: Reviewed | undefined) => r?.revenue_at === null && r.revenue_labels

/** The earliest copy of each headline, oldest first. */
export function earliestPerHeadline(articles: readonly Article[]): Article[] {
  const first = new Map<string, Article>()
  for (const a of articles) {
    const held = first.get(a.title_key)
    if (
      !held ||
      a.published_at < held.published_at ||
      (a.published_at === held.published_at && a.id < held.id)
    ) {
      first.set(a.title_key, a)
    }
  }
  return [...first.values()].sort(
    (a, b) => a.published_at.localeCompare(b.published_at) || a.id.localeCompare(b.id),
  )
}

/**
 * The FIGURE REVIEW block, at most `limit`: unread headlines from GKG_FROM on,
 * oldest first, then unread archive headlines (archive.ts), then headlines to
 * read again for deals, then headlines to read again under the revenue rules.
 * The archive's thousands wait behind the live ones, so a backfill never holds
 * up a headline that ran today.
 */
export async function figureReview(
  db: PipelineDb,
  limit: number = FIGURE_REVIEW_LIMIT,
): Promise<FigureReview[]> {
  const articles = await db
    .select()
    .from(tables.reportedArticles)
    .orderBy(asc(tables.reportedArticles.published_at))
  if (articles.length === 0) return []
  const heads = earliestPerHeadline(articles)
  const done = await reviewedKeys(
    db,
    heads.map((a) => a.title_key),
  )
  const unread = heads.filter((a) => !done.has(a.title_key))
  return [
    ...unread.filter((a) => a.published_at >= GKG_FROM),
    ...unread.filter((a) => a.published_at < GKG_FROM),
    ...heads.filter((a) => needsDealReading(a.title, done.get(a.title_key))),
    ...heads.filter(
      (a) =>
        needsRevenueReading(done.get(a.title_key)) &&
        !needsDealReading(a.title, done.get(a.title_key)),
    ),
  ]
    .slice(0, limit)
    .map((a) => ({
      article_id: a.id,
      title: a.title,
      outlet: a.outlet,
      published_at: a.published_at,
      labs: labsIn(a.title),
      amounts: amountsIn(a.title),
    }))
}

interface FigureReport {
  accepted: number
  inserted: number
  /** First-reading revenue labels a second reading dropped. */
  withdrawn: number
  /** Labels left out because the headline gives the amount only for comparison. */
  compared: number
  rejected: { reason: string; detail: string; article_id: string }[]
}

/** Why a label doesn't hold against its headline, or null when it does. */
export function figureFailure(
  title: string,
  figure: JudgeFigure,
): { reason: string; detail: string } | null {
  if (!labsIn(title).includes(figure.lab)) {
    return { reason: 'lab-not-in-headline', detail: figure.lab }
  }
  if (!amountsIn(title).some((a) => a.text === figure.amount)) {
    return { reason: 'amount-not-in-headline', detail: figure.amount }
  }
  if (figure.period && !title.includes(figure.period.slice(0, 4))) {
    return { reason: 'period-not-in-headline', detail: figure.period }
  }
  if (isRevenueMetric(figure.metric) && perUnitOfTime(title, figure.amount)) {
    return { reason: 'revenue-per-unit-of-time', detail: figure.amount }
  }
  if (namesCounterparty(figure.metric)) {
    const other = figure.counterparty
    if (!other || !title.includes(other)) {
      return { reason: 'counterparty-not-in-headline', detail: other ?? figure.metric }
    }
    if (labsIn(other).includes(figure.lab)) {
      return { reason: 'counterparty-is-the-lab', detail: other }
    }
  }
  return null
}

/** Gate and store the figure readings of one judge run. */
export async function applyFigureReadings(
  db: PipelineDb,
  readings: readonly JudgeFigureReading[],
  now: Date,
): Promise<FigureReport> {
  const report: FigureReport = {
    accepted: 0,
    inserted: 0,
    withdrawn: 0,
    compared: 0,
    rejected: [],
  }
  if (readings.length === 0) return report
  const articles = new Map<string, Article>()
  for (const group of chunk([...new Set(readings.map((r) => r.article_id))], D1_MAX_BOUND_PARAMS)) {
    for (const a of await db
      .select()
      .from(tables.reportedArticles)
      .where(inArray(tables.reportedArticles.id, group)))
      articles.set(a.id, a)
  }
  const done = await reviewedKeys(
    db,
    [...articles.values()].map((a) => a.title_key),
  )
  const judged_at = now.toISOString()
  for (const reading of readings) {
    const article = articles.get(reading.article_id)
    if (!article) {
      report.rejected.push({
        reason: 'unknown-article',
        detail: reading.article_id,
        article_id: reading.article_id,
      })
      continue
    }
    // Read already: a second reading counts only for a headline still owed one, for
    // its deals or under the revenue rules, and keeps only those labels.
    const prior = done.get(article.title_key)
    const reread = prior !== undefined
    const forDeals = needsDealReading(article.title, prior)
    const forRevenue = needsRevenueReading(prior)
    if (reread && !forDeals && !forRevenue) continue
    const failure = reading.figures
      .map((f) => figureFailure(article.title, f))
      .find((f) => f !== null)
    if (failure) {
      report.rejected.push({ ...failure, article_id: reading.article_id })
      continue
    }
    report.accepted++
    done.set(article.title_key, {
      deals_at: judged_at,
      revenue_at: judged_at,
      revenue_labels: false,
    })
    const amounts = amountsIn(article.title)
    const figures = new Map<string, typeof tables.reportedFigures.$inferInsert>()
    for (const f of reading.figures) {
      // A second reading keeps only the labels it was owed for.
      if (
        reread &&
        !(forDeals && isDealMetric(f.metric)) &&
        !(forRevenue && isRevenueMetric(f.metric))
      )
        continue
      // Not refused: the reading's other labels stand, and the headline isn't offered again.
      if (!isDealMetric(f.metric) && comparisonAmount(article.title, f.amount)) {
        report.compared++
        continue
      }
      const amount = amounts.find((a) => a.text === f.amount)!
      const counterparty = namesCounterparty(f.metric) ? f.counterparty : null
      const id = contentHash({
        title_key: article.title_key,
        lab: f.lab,
        metric: f.metric,
        basis: f.basis,
        amount: f.amount,
        ...(counterparty ? { counterparty } : {}),
      })
      figures.set(id, {
        id,
        title_key: article.title_key,
        article_id: article.id,
        lab: f.lab,
        metric: f.metric,
        basis: f.basis,
        counterparty,
        currency: amount.currency,
        amount: amount.value,
        amount_text: f.amount,
        period: f.period,
        published_at: article.published_at,
        judged_at,
        source_url: article.url,
        fetched_at: article.fetched_at,
      })
    }
    // The isNull guards make a reading the second of two runs also sent a no-op.
    const written = reread
      ? await db
          .update(tables.reportedReviews)
          .set({
            ...(forDeals ? { deals_at: judged_at } : {}),
            ...(forRevenue ? { revenue_at: judged_at } : {}),
          })
          .where(
            and(
              eq(tables.reportedReviews.title_key, article.title_key),
              forDeals ? isNull(tables.reportedReviews.deals_at) : undefined,
              forRevenue ? isNull(tables.reportedReviews.revenue_at) : undefined,
            ),
          )
          .returning({ id: tables.reportedReviews.id })
      : await db
          .insert(tables.reportedReviews)
          .values({
            id: reviewId(article.title_key),
            title_key: article.title_key,
            figures: figures.size,
            judged_at,
            deals_at: judged_at,
            revenue_at: judged_at,
          })
          .onConflictDoNothing()
          .returning({ id: tables.reportedReviews.id })
    if (written.length === 0) continue
    if (forRevenue)
      report.withdrawn += await withdrawRevenue(db, article.title_key, figures, judged_at)
    if (figures.size === 0) continue
    const inserted = await db
      .insert(tables.reportedFigures)
      .values([...figures.values()])
      .onConflictDoNothing()
      .returning({ id: tables.reportedFigures.id })
    report.inserted += inserted.length
  }
  return report
}

/**
 * Withdraw the headline's standing revenue labels that a reading under the revenue
 * rules did not give again. A label it gives again has the same id and stands as it was.
 */
async function withdrawRevenue(
  db: PipelineDb,
  title_key: string,
  kept: ReadonlyMap<string, unknown>,
  at: string,
): Promise<number> {
  const standing = await db
    .select({ id: tables.reportedFigures.id })
    .from(tables.reportedFigures)
    .where(
      and(
        eq(tables.reportedFigures.title_key, title_key),
        inArray(tables.reportedFigures.metric, [...REVENUE_METRICS]),
        isNull(tables.reportedFigures.withdrawn_at),
      ),
    )
  const dropped = standing.map((f) => f.id).filter((id) => !kept.has(id))
  if (dropped.length === 0) return 0
  const rows = await db
    .update(tables.reportedFigures)
    .set({ withdrawn_at: at })
    .where(
      and(inArray(tables.reportedFigures.id, dropped), isNull(tables.reportedFigures.withdrawn_at)),
    )
    .returning({ id: tables.reportedFigures.id })
  return rows.length
}

/** The figure review (server/registries/judge.ts): labeled figures in press headlines. */
export const FIGURE_REVIEW = judgeReview({
  key: 'figures',
  reading: JudgeFigureReading,
  max: 100,
  empty: { accepted: 0, inserted: 0, withdrawn: 0, compared: 0, rejected: [] } as FigureReport,
  apply: ({ db, now }, readings) => applyFigureReadings(db, readings, now),
  rejected: { noun: 'figure reading(s)', subject: 'article_id' },
  offer: { key: 'figure_review', read: ({ db }) => figureReview(db) },
})
