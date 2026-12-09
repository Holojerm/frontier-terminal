// The reported-figures payload (the "Reported in the press" panel on /revenue):
// each private lab's revenue, valuation and funding as press headlines state
// them, the median of the last RECENT_DAYS of reports, the newest report and a
// median per quarter, kept apart from anything filed. A headline syndicated to
// many outlets counts once, at its earliest copy. Only figures the judge read
// as `reported` feed the series; talks and forecasts are listed, never averaged
// in. Revenue is split by the kind of period it covers (periods.ts), and
// revenue that names no period is listed without a median.
//
// The judge's labels are corrected on read (joinFigures), so history shows the
// same way as new rows: an amount a headline gives only for comparison is
// dropped, and revenue a headline gives as a run rate is read as one.
//
// Every table read here is append-only but for a figure's withdrawn_at, so
// `as_of` is a cut on found_at, judged_at and figures_at, and a figure withdrawn
// after as_of still counts.

import { and, count, gt, inArray, isNotNull, isNull, lte, max, eq, or, type SQL } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { GKG_FROM } from '../pipeline/track-record/gkg'
import { DEAL_METRICS, earliestPerHeadline, isDealMetric } from '../pipeline/reported/review'
import {
  PERIOD_KINDS,
  comparisonAmount,
  revenuePeriodKind,
  type RevenuePeriodKind,
} from '../pipeline/reported/periods'

/** Headlines listed under "recent". */
export const RECENT_LIMIT = 30

/** Quarters shown per series. */
export const QUARTERS_SHOWN = 4

/** A series' headline figure is the median of its reports in this many days up to the newest. */
export const RECENT_DAYS = 30

/**
 * A cache variant: the newest article, reading, withdrawal and backfilled file, and the newest
 * read of a filing's preferred-stock sales, which the poll stamp does not see. A second reading
 * that only withdraws moves no judged_at.
 */
export async function reportedStamp(db: PipelineDb): Promise<string> {
  const [[a], [r], [w], [f], [s]] = await Promise.all([
    db.select({ at: max(tables.reportedArticles.found_at) }).from(tables.reportedArticles),
    db.select({ at: max(tables.reportedReviews.judged_at) }).from(tables.reportedReviews),
    db.select({ at: max(tables.reportedFigures.withdrawn_at) }).from(tables.reportedFigures),
    db.select({ at: max(tables.gdeltFiles.figures_at) }).from(tables.gdeltFiles),
    // The filed sales the rounds are checked against (scoreRounds).
    db
      .select({ at: max(tables.entities.fetched_at) })
      .from(tables.entities)
      .where(eq(tables.entities.entity_type, 'equity_sales')),
  ])
  return `${a?.at ?? 'none'}|${r?.at ?? 'none'}|${w?.at ?? 'none'}|${f?.at ?? 'none'}|${s?.at ?? 'none'}`
}

/** Figures standing at `at` (now when null): never withdrawn, or withdrawn after it. */
export const standingAt = (at: string | null): SQL | undefined =>
  at
    ? or(isNull(tables.reportedFigures.withdrawn_at), gt(tables.reportedFigures.withdrawn_at, at))
    : isNull(tables.reportedFigures.withdrawn_at)

/** 2026-11-02T18:15:00Z -> 2026-Q4 */
export function quarterOf(iso: string): string {
  return `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`
}

const isRevenue = (metric: string) => metric === 'revenue' || metric === 'revenue_run_rate'

/** The kind of period a figure covers: null for anything but revenue, and for revenue that doesn't say. */
const kindOf = (h: ReportedHeadline): RevenuePeriodKind | null =>
  isRevenue(h.metric) ? revenuePeriodKind(h) : null

/** A report under a quarter of the median or over four times it is left out of low to high. */
export const RANGE_BAND = 4

/**
 * The median of the reports, and the range of those within RANGE_BAND of it. One misread
 * headline (an old round's $14B in a November headline on Anthropic) set the low end of a
 * $1.5T median; `outside` counts the reports so left out.
 */
export function spread(amounts: readonly number[]) {
  const median = middle(amounts)
  const near = amounts.filter((a) => a >= median / RANGE_BAND && a <= median * RANGE_BAND)
  return {
    median,
    low: Math.min(...near),
    high: Math.max(...near),
    reports: amounts.length,
    outside: amounts.length - near.length,
  }
}

/**
 * One series per lab, metric, currency and kind of period from `reported`
 * figures, newest report first. Its headline is the median of the RECENT_DAYS up
 * to its newest report, so one outlet's outlier doesn't stand for the lab.
 */
export function seriesOf(headlines: readonly ReportedHeadline[]): ReportedSeries[] {
  const groups = new Map<string, { kind: RevenuePeriodKind | null; group: ReportedHeadline[] }>()
  for (const h of headlines) {
    if (h.basis !== 'reported') continue
    const kind = kindOf(h)
    const key = `${h.lab}|${h.metric}|${h.currency}|${kind}`
    const held = groups.get(key) ?? { kind, group: [] }
    held.group.push(h)
    groups.set(key, held)
  }
  const out: ReportedSeries[] = []
  for (const { kind, group } of groups.values()) {
    group.sort((a, b) => b.published_at.localeCompare(a.published_at))
    const latest = group[0]!
    // Revenue that names no period could be a quarter, a year or a run rate: no median.
    const pooled = !(latest.metric === 'revenue' && kind === null)
    const from = new Date(Date.parse(latest.published_at) - RECENT_DAYS * DAY_MS).toISOString()
    const byQuarter = new Map<string, number[]>()
    for (const h of group) {
      const q = quarterOf(h.published_at)
      byQuarter.set(q, [...(byQuarter.get(q) ?? []), h.amount])
    }
    const quarters: ReportedQuarter[] = pooled
      ? [...byQuarter.entries()]
          .sort(([a], [b]) => b.localeCompare(a))
          .slice(0, QUARTERS_SHOWN)
          .map(([quarter, amounts]) => ({ quarter, ...spread(amounts) }))
      : []
    out.push({
      lab: latest.lab,
      metric: latest.metric,
      currency: latest.currency,
      period_kind: kind,
      recent: pooled
        ? {
            from,
            to: latest.published_at,
            ...spread(group.filter((h) => h.published_at >= from).map((h) => h.amount)),
          }
        : null,
      latest,
      reports: group.length,
      quarters,
    })
  }
  const kindRank = (k: RevenuePeriodKind | null) =>
    k ? PERIOD_KINDS.indexOf(k) : PERIOD_KINDS.length
  return out.sort(
    (a, b) =>
      a.lab.localeCompare(b.lab) ||
      METRIC_ORDER[a.metric] - METRIC_ORDER[b.metric] ||
      kindRank(a.period_kind) - kindRank(b.period_kind) ||
      a.currency.localeCompare(b.currency),
  )
}

const METRIC_ORDER: Readonly<Record<ReportedMetric, number>> = {
  revenue_run_rate: 0,
  revenue: 1,
  valuation: 2,
  funding: 3,
  funding_total: 4,
}

/** A headline as the payload lists it, plus when we stored its earliest copy. */
export type StoredHeadline = ReportedHeadline & { found_at: string }

/** A deal size one headline states: the same row, with the deal's metric and its other company. */
export type StoredDeal = Omit<StoredHeadline, 'metric' | 'period'> & {
  metric: DealMetric
  counterparty: string | null
  judged_at: string
}

type FigureRow = typeof tables.reportedFigures.$inferSelect
type ArticleRow = typeof tables.reportedArticles.$inferSelect

/**
 * Pure: every figure at its headline's earliest copy, newest first, deal sizes
 * kept apart in `deals` (they are not a lab's own revenue, valuation or funding).
 */
export function joinFigures(
  figures: readonly FigureRow[],
  articles: readonly ArticleRow[],
): {
  headlines: StoredHeadline[]
  deals: StoredDeal[]
  /** Each headline key's earliest copy. */
  earliest: Map<string, ArticleRow>
} {
  const copies = new Map<string, Set<string>>()
  for (const a of articles) {
    copies.set(a.title_key, (copies.get(a.title_key) ?? new Set()).add(a.outlet))
  }
  const earliest = new Map(earliestPerHeadline(articles).map((a) => [a.title_key, a]))

  const headlines: StoredHeadline[] = []
  const deals: StoredDeal[] = []
  // By id, so figures sharing a published_at (one headline's several metrics)
  // list in the same order whichever query read them (storedHeadlines' lab join).
  for (const f of [...figures].sort((a, b) => a.id.localeCompare(b.id))) {
    const article = earliest.get(f.title_key)
    if (!article) continue
    const row = {
      lab: f.lab as LabId,
      basis: f.basis as ReportedBasis,
      currency: f.currency as 'USD' | 'EUR',
      amount: f.amount,
      amount_text: f.amount_text,
      title: article.title,
      outlet: article.outlet,
      url: article.url,
      published_at: article.published_at,
      outlets: copies.get(f.title_key)?.size ?? 1,
      source_url: article.url,
      fetched_at: article.fetched_at,
      found_at: article.found_at,
    }
    if (isDealMetric(f.metric)) {
      deals.push({
        ...row,
        metric: f.metric,
        counterparty: f.counterparty,
        judged_at: f.judged_at,
      })
    } else {
      headlines.push({ ...row, metric: f.metric as ReportedMetric, period: f.period })
    }
  }
  deals.sort((a, b) => b.published_at.localeCompare(a.published_at))
  return { headlines: asWritten(headlines), deals, earliest }
}

/** A revenue amount within this many percent of a run rate reported the same month is that run rate. */
const RUN_RATE_MATCH_PCT = 2

/**
 * The judge's labels as the headlines write them, newest first: an amount given
 * only for comparison ("up from $1.1 billion a year ago") is dropped, revenue the
 * headline calls a run rate is a run rate, and so is revenue that names no period
 * when it is within RUN_RATE_MATCH_PCT of a run rate the press reported within
 * RECENT_DAYS ("OpenAI Revenue at $50 Billion" beside "annualized revenue nears
 * $50 billion"). A label that becomes another of the same headline's is kept once.
 */
export function asWritten(headlines: readonly StoredHeadline[]): StoredHeadline[] {
  const kept = headlines
    .filter((h) => !comparisonAmount(h.title, h.amount_text))
    .map((h) =>
      h.metric === 'revenue' && revenuePeriodKind(h) === 'run-rate'
        ? { ...h, metric: 'revenue_run_rate' as const }
        : h,
    )
  const runRates = kept.filter((h) => h.metric === 'revenue_run_rate')
  const near = (h: StoredHeadline) =>
    runRates.some(
      (r) =>
        r.lab === h.lab &&
        r.currency === h.currency &&
        Math.abs(r.amount - h.amount) <= (r.amount * RUN_RATE_MATCH_PCT) / 100 &&
        Math.abs(Date.parse(r.published_at) - Date.parse(h.published_at)) <= RECENT_DAYS * DAY_MS,
    )
  const seen = new Set<string>()
  return kept
    .map((h) =>
      h.metric === 'revenue' && revenuePeriodKind(h) === null && near(h)
        ? { ...h, metric: 'revenue_run_rate' as const }
        : h,
    )
    .filter((h) => {
      const key = `${h.url}|${h.lab}|${h.metric}|${h.basis}|${h.amount_text}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
}

/**
 * Every figure the judge kept, at its headline's earliest copy, newest first,
 * and the headline keys read. Deal sizes are kept apart in `deals`.
 *
 * With `lab`, only that lab's figures and their headlines' copies are read, in
 * one join, so `keys` and `titles` cover that lab's headlines alone. A lab page
 * computes its own entry for every lab on every poll, and reading the whole of
 * both tables for each one drove D1 into "overloaded" under cold renders. The
 * join reads each figure once, where a separate figures query reads them twice.
 * A figure with no copy by `at` drops out of the inner join, as joinFigures
 * would drop it anyway.
 *
 * The all-lab read stays two scans: figures cover three quarters of the
 * articles, so narrowing it saves little.
 */
export async function storedHeadlines(
  db: PipelineDb,
  at: string | null,
  lab?: LabId,
): Promise<{
  headlines: StoredHeadline[]
  deals: StoredDeal[]
  keys: string[]
  /** Each headline key's title, at its earliest copy. */
  titles: Map<string, string>
}> {
  const judged = and(at ? lte(tables.reportedFigures.judged_at, at) : undefined, standingAt(at))
  const found = at ? lte(tables.reportedArticles.found_at, at) : undefined
  const [figures, articles] = lab
    ? await labFiguresAndCopies(db, lab, and(judged, found))
    : await Promise.all([
        db.select().from(tables.reportedFigures).where(judged),
        db.select().from(tables.reportedArticles).where(found),
      ])
  const { headlines, deals, earliest } = joinFigures(figures, articles)
  return {
    headlines,
    deals,
    keys: [...earliest.keys()],
    titles: new Map([...earliest].map(([key, a]) => [key, a.title])),
  }
}

/** One lab's figures and every copy of their headlines, from one figures × copies join. */
async function labFiguresAndCopies(
  db: PipelineDb,
  lab: LabId,
  cut: SQL | undefined,
): Promise<[FigureRow[], ArticleRow[]]> {
  const rows = await db
    .select({ figure: tables.reportedFigures, article: tables.reportedArticles })
    .from(tables.reportedFigures)
    .innerJoin(
      tables.reportedArticles,
      eq(tables.reportedArticles.title_key, tables.reportedFigures.title_key),
    )
    .where(and(eq(tables.reportedFigures.lab, lab), cut))
  const figures = new Map<string, FigureRow>()
  const articles = new Map<string, ArticleRow>()
  for (const { figure, article } of rows) {
    figures.set(figure.id, figure)
    articles.set(article.id, article)
  }
  return [[...figures.values()], [...articles.values()]]
}

/**
 * The deal sizes the judge read as fact, as `storedHeadlines` lists them, reading only their
 * headlines' copies: the deal alert rule runs on the survey tick, which never loads every article.
 */
export async function storedDeals(db: PipelineDb): Promise<StoredDeal[]> {
  const figures = await db
    .select()
    .from(tables.reportedFigures)
    .where(
      and(
        inArray(tables.reportedFigures.metric, [...DEAL_METRICS]),
        eq(tables.reportedFigures.basis, 'reported'),
        standingAt(null),
      ),
    )
  return joinFigures(figures, await articlesOf(db, figures)).deals
}

/** A lab's reported USD revenue headline, with when the judge labeled it. */
export type JudgedHeadline = StoredHeadline & { judged_at: string }

/**
 * The USD revenue figures the judge read as fact, as `storedHeadlines` lists them, each with its
 * judged_at: the revenue-score rule (layers/press/server/pipeline/revenue-alerts.ts) runs on the
 * survey tick, and its flood guard is the day each headline was labeled.
 */
export async function storedRevenueHeadlines(db: PipelineDb): Promise<JudgedHeadline[]> {
  const figures = await db
    .select()
    .from(tables.reportedFigures)
    .where(
      and(
        eq(tables.reportedFigures.metric, 'revenue'),
        eq(tables.reportedFigures.basis, 'reported'),
        eq(tables.reportedFigures.currency, 'USD'),
        standingAt(null),
      ),
    )
  const copies = new Map<string, ArticleRow[]>()
  for (const a of await articlesOf(db, figures)) {
    copies.set(a.title_key, [...(copies.get(a.title_key) ?? []), a])
  }
  // One figure at a time, so each headline keeps its own figure's judged_at.
  return figures.flatMap((f) =>
    joinFigures([f], copies.get(f.title_key) ?? []).headlines.map((h) => ({
      ...h,
      judged_at: f.judged_at,
    })),
  )
}

/** Every stored copy of the figures' headlines. */
async function articlesOf(db: PipelineDb, figures: readonly FigureRow[]): Promise<ArticleRow[]> {
  const keys = [...new Set(figures.map((f) => f.title_key))]
  const articles: ArticleRow[] = []
  for (const group of chunk(keys, D1_MAX_BOUND_PARAMS)) {
    articles.push(
      ...(await db
        .select()
        .from(tables.reportedArticles)
        .where(inArray(tables.reportedArticles.title_key, group))),
    )
  }
  return articles
}

export async function queryReported(db: PipelineDb, ctx: QueryContext): Promise<ReportedData> {
  const at = ctx.at
  const [stored, [read], [waiting], sales] = await Promise.all([
    storedHeadlines(db, at),
    db
      .select({ n: count() })
      .from(tables.gdeltFiles)
      .where(
        at
          ? and(isNotNull(tables.gdeltFiles.figures_at), lte(tables.gdeltFiles.figures_at, at))
          : isNotNull(tables.gdeltFiles.figures_at),
      ),
    db
      .select({ n: count() })
      .from(tables.gdeltFiles)
      .where(and(eq(tables.gdeltFiles.status, 'ok'), isNull(tables.gdeltFiles.figures_at))),
    labEquitySales(db, at),
  ])
  const headlines = stored.headlines.map(({ found_at: _found, ...h }): ReportedHeadline => h)

  const reviewed = new Set<string>()
  for (const group of chunk(stored.keys, D1_MAX_BOUND_PARAMS - 1)) {
    const rows = await db
      .select({ title_key: tables.reportedReviews.title_key })
      .from(tables.reportedReviews)
      .where(
        at
          ? and(
              inArray(tables.reportedReviews.title_key, group),
              lte(tables.reportedReviews.judged_at, at),
            )
          : inArray(tables.reportedReviews.title_key, group),
      )
    for (const r of rows) reviewed.add(r.title_key)
  }

  return {
    series: seriesOf(headlines),
    rounds: scoreRounds(roundsOf(stored.headlines).rounds, sales, TOLERANCE_PCT),
    recent: headlines.slice(0, RECENT_LIMIT),
    coverage: {
      from: GKG_FROM,
      files_read: read?.n ?? 0,
      // A point-in-time payload can't rewind a file that was waiting then; it reports today's.
      files_waiting: waiting?.n ?? 0,
      unread: stored.keys.filter((k) => !reviewed.has(k)).length,
    },
    as_of: ctx.as_of,
    computed_at: ctx.now().toISOString(),
  }
}
