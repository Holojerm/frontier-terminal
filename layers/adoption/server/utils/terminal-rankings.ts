// The demand-share axis: OpenRouter's daily rankings folded into a 7-day token share per
// lab. Split from terminal-db.ts so layers/adoption/test/terminal-rankings.test.ts drives
// the pure half without a database.
//
// Windows count DAYS PRESENT, newest first, not calendar days from the clock: a feed that
// lags two days still reports its newest seven, and the dates ship with the number.

import { and, desc, eq, like, max, sql } from 'drizzle-orm'

import type { LabId, Prov, ProviderId } from '#layers/core/shared/types/common'
import type {
  DateWindow,
  ProviderShare,
  ProviderTopModels,
  RankingDay,
  RankingMonth,
  RankingWeek,
  RankingsCoverage,
  RankingsData,
} from '../../shared/types/rankings'

import * as tables from '#server/db/schema'
import { asOfFromDetail } from '../pipeline/as-of'
import { manifestFixtures } from '#layers/core/server/utils/fixture-provenance'
import { providerOfOpenRouterId } from '#layers/reliability/server/pipeline/parsers/openrouter'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import {
  sourceReads,
  type QueryContext,
  type SourceReads,
} from '#layers/core/server/utils/terminal-db'
import {
  PROVIDER_DISPLAY,
  PROVIDER_ORDER,
  labelOf,
} from '#layers/core/server/utils/terminal-sources'
import { daysInMonthOf, projectable, projectMonth } from '../../shared/utils/month-to-date'
import { regionShares, regionWeeks } from '../../shared/utils/regions'
import { belowCut } from '../../shared/utils/below-cut'

export const RANKINGS_SOURCE_ID = 'openrouter-rankings-daily'
export const SHARE_WINDOW_DAYS = 7
export const SERIES_DAYS = 30
/** Enough days for a whole calendar month: the month-to-date spend reads this many. */
export const MONTH_READ_DAYS = 31
export const TOP_MODELS = 5

const PROVIDERS: readonly ProviderId[] = [...PROVIDER_ORDER, 'other']

export interface RankingObservation extends Prov {
  date: string
  provider: ProviderId
  model_permaslug: string
  total_tokens: number
}

export interface RankingsSummary {
  coverage: RankingsCoverage
  shares: ProviderShare[]
  top_models: ProviderTopModels[]
  series: RankingDay[]
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

const emptyTokens = (): Record<ProviderId, number> => ({
  openai: 0,
  anthropic: 0,
  google: 0,
  xai: 0,
  meta: 0,
  mistral: 0,
  deepseek: 0,
  alibaba: 0,
  moonshot: 0,
  other: 0,
})

const windowOf = (dates: readonly string[]): DateWindow | null =>
  dates.length ? { from: dates[0]!, to: dates.at(-1)! } : null

/** Pure: every number the panel shows, from the stored observations alone. */
export function summarizeRankings(rows: readonly RankingObservation[]): RankingsSummary {
  const dates = [...new Set(rows.map((r) => r.date))].sort(byString)
  const windowDates = dates.slice(-SHARE_WINDOW_DAYS)
  const priorDates = dates.slice(-2 * SHARE_WINDOW_DAYS, -SHARE_WINDOW_DAYS)
  const inWindow = new Set(windowDates)
  const inPrior = new Set(priorDates)

  const windowTokens = emptyTokens()
  const priorTokens = emptyTokens()
  for (const r of rows) {
    if (inWindow.has(r.date)) windowTokens[r.provider] += r.total_tokens
    else if (inPrior.has(r.date)) priorTokens[r.provider] += r.total_tokens
  }
  const windowTotal = PROVIDERS.reduce((acc, p) => acc + windowTokens[p], 0)
  const priorTotal = PROVIDERS.reduce((acc, p) => acc + priorTokens[p], 0)
  const shareOf = (tokens: number, total: number) => (total > 0 ? tokens / total : null)
  const labShare = (provider: ProviderId, tokens: number, total: number) =>
    belowCut(provider, tokens) ? null : shareOf(tokens, total)

  const shares: ProviderShare[] = PROVIDERS.map((provider) => {
    const share = labShare(provider, windowTokens[provider], windowTotal)
    // No prior window at all (fewer than 8 days) is "no comparison", not a
    // change from zero.
    const prior_share = priorDates.length
      ? labShare(provider, priorTokens[provider], priorTotal)
      : null
    return {
      provider,
      display: PROVIDER_DISPLAY[provider],
      tokens: windowTokens[provider],
      listed: windowTotal === 0 || !belowCut(provider, windowTokens[provider]),
      share,
      prior_tokens: priorTokens[provider],
      prior_share,
      delta_pp: share !== null && prior_share !== null ? (share - prior_share) * 100 : null,
    }
  })

  // The aggregated `other` row has no vendor prefix and is not a model.
  const isModel = (slug: string) => slug.includes('/')
  const top_models: ProviderTopModels[] = PROVIDER_ORDER.map((provider) => {
    const byModel = new Map<string, { tokens: number; newest: RankingObservation }>()
    for (const r of rows) {
      if (r.provider !== provider || !inWindow.has(r.date) || !isModel(r.model_permaslug)) continue
      const cur = byModel.get(r.model_permaslug)
      if (!cur) byModel.set(r.model_permaslug, { tokens: r.total_tokens, newest: r })
      else {
        cur.tokens += r.total_tokens
        if (r.fetched_at > cur.newest.fetched_at) cur.newest = r
      }
    }
    const models = [...byModel.entries()]
      .sort(([slugA, a], [slugB, b]) => b.tokens - a.tokens || byString(slugA, slugB))
      .slice(0, TOP_MODELS)
      .map(([model_permaslug, { tokens, newest }]) => ({
        provider,
        model_permaslug,
        tokens,
        share_of_provider: shareOf(tokens, windowTokens[provider]),
        source_url: newest.source_url,
        fetched_at: newest.fetched_at,
      }))
    return { provider: provider as LabId, display: PROVIDER_DISPLAY[provider], models }
  })

  const seriesDates = dates.slice(-SERIES_DAYS)
  const perDay = new Map<string, RankingDay>(
    seriesDates.map((date) => [date, { date, tokens: emptyTokens(), total: 0 }]),
  )
  for (const r of rows) {
    const day = perDay.get(r.date)
    if (!day) continue
    day.tokens[r.provider] += r.total_tokens
    day.total += r.total_tokens
  }

  return {
    coverage: {
      days: dates.length,
      first_date: dates[0] ?? null,
      last_date: dates.at(-1) ?? null,
      window: windowOf(windowDates),
      prior_window: windowOf(priorDates),
    },
    shares,
    top_models,
    series: seriesDates.map((d) => perDay.get(d)!),
  }
}

/** ISO date `days` days before `date` (UTC arithmetic on the calendar, no clock). */
export function daysBefore(date: string, days: number): string {
  const t = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)) - days,
  )
  return new Date(t).toISOString().slice(0, 10)
}

const isRanking = eq(tables.entities.entity_type, 'ranking')
const dateOf = sql<string | null>`json_extract(${tables.entities.payload}, '$.date')`

/** Observations for the newest `days` days, bounded by date because the table grows by
 * ~50 rows a day.
 *
 * The lab is read off the permaslug, not the stored provider column: rows older than
 * OpenRouter's 30-day window are never re-parsed, so the column keeps the prefix map of
 * the day they were stored, and a lab added later would count as "other" before that day. */
export async function rankingObservations(
  db: PipelineDb,
  days: number = SERIES_DAYS,
): Promise<RankingObservation[]> {
  const [bounds] = await db
    .select({ newest: max(dateOf) })
    .from(tables.entities)
    .where(isRanking)
  const newest = bounds?.newest ?? null
  if (!newest) return []
  const cutoff = daysBefore(newest, days - 1)

  const rows = await db
    .select({
      payload: tables.entities.payload,
      source_url: tables.entities.source_url,
      fetched_at: tables.entities.fetched_at,
    })
    .from(tables.entities)
    .where(and(isRanking, sql`${dateOf} >= ${cutoff}`))

  const out: RankingObservation[] = []
  for (const row of rows) {
    let payload: unknown
    try {
      payload = JSON.parse(row.payload)
    } catch {
      continue
    }
    if (typeof payload !== 'object' || payload === null) continue
    const p = payload as Record<string, unknown>
    if (
      typeof p.date !== 'string' ||
      typeof p.model_permaslug !== 'string' ||
      typeof p.total_tokens !== 'number'
    ) {
      continue
    }
    out.push({
      date: p.date,
      provider: providerOfOpenRouterId(p.model_permaslug),
      model_permaslug: p.model_permaslug,
      total_tokens: p.total_tokens,
      source_url: row.source_url,
      fetched_at: row.fetched_at,
    })
  }
  return out
}

/** Pure: the rows of the newest `days` days present in `rows`, by calendar date. */
export function newestDays(
  rows: readonly RankingObservation[],
  days: number,
): RankingObservation[] {
  const newest = rows.reduce<string | null>((m, r) => (m === null || r.date > m ? r.date : m), null)
  if (newest === null) return []
  const cutoff = daysBefore(newest, days - 1)
  return rows.filter((r) => r.date >= cutoff)
}

/** One (period, permaslug prefix) group of the long-run read: a week or a month. */
export interface WeekPrefixTokens {
  /** The period's first day: the week's Monday, or the month's 1st. */
  week: string
  /** Text before the permaslug's `/`, or the whole slug for the aggregated `other` row. */
  prefix: string
  tokens: number
  /** Bit i set when the period's day i (Monday, or the 1st, = 0) has a row in this group. */
  mask: number
}

const popcount = (mask: number) => {
  let n = 0
  for (let m = mask; m; m &= m - 1) n++
  return n
}
const highestBit = (mask: number) => 31 - Math.clz32(mask)

/** Pure: the share per lab per period from the grouped rows, oldest first. Named for weeks,
 * its first caller; the arithmetic is by offset from the period's first day, so months fold
 * the same way (foldRankingMonths). */
export function foldRankingWeeks(groups: readonly WeekPrefixTokens[]): RankingWeek[] {
  const weeks = new Map<string, { tokens: Record<ProviderId, number>; mask: number }>()
  for (const g of groups) {
    let w = weeks.get(g.week)
    if (!w) weeks.set(g.week, (w = { tokens: emptyTokens(), mask: 0 }))
    w.tokens[providerOfOpenRouterId(g.prefix)] += g.tokens
    w.mask |= g.mask
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => byString(a, b))
    .map(([week, { tokens, mask }]) => {
      const total = PROVIDERS.reduce((acc, p) => acc + tokens[p], 0)
      const share = emptyTokens() as Record<ProviderId, number | null>
      for (const p of PROVIDERS) {
        share[p] = total > 0 && !belowCut(p, tokens[p]) ? tokens[p] / total : null
      }
      return {
        week,
        from: daysBefore(week, -highestBit(mask & -mask)),
        to: daysBefore(week, -highestBit(mask)),
        days: popcount(mask),
        tokens,
        total,
        share,
      }
    })
}

/** One group of ranking_days: a UTC day's tokens under one permaslug prefix. */
export interface RankingDayTokens {
  day: string
  prefix: string
  tokens: number
}

const PERIOD_START = {
  // The day's Monday.
  week: (day: string) => daysBefore(day, (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7),
  month: (day: string) => `${day.slice(0, 7)}-01`,
}

/** Pure: the day sums grouped by period (its first day) and prefix. Bit i of a group's
 * mask is set when the period's day i has a row in it. Day 31 is bit 30, so a month's
 * mask still fits the 32 bits JS bitwise operators read. */
export function groupRankingDays(
  days: readonly RankingDayTokens[],
  period: keyof typeof PERIOD_START,
): WeekPrefixTokens[] {
  const groups = new Map<string, WeekPrefixTokens>()
  for (const d of days) {
    const week = PERIOD_START[period](d.day)
    const offset = Math.round((Date.parse(d.day) - Date.parse(week)) / 86_400_000)
    const key = `${week}|${d.prefix}`
    const group = groups.get(key)
    if (group) {
      group.tokens += d.tokens
      group.mask |= 1 << offset
    } else groups.set(key, { week, prefix: d.prefix, tokens: d.tokens, mask: 1 << offset })
  }
  return [...groups.values()]
}

/**
 * The whole stored history per UTC day and permaslug prefix, from the sums
 * triggers keep in ranking_days (migration 0089): about 15 rows a day, where
 * summing the ranking rows themselves read every one of them, twice per
 * recompute. The lab is mapped from the prefix in foldRankingWeeks, for the
 * reason rankingObservations gives.
 */
export async function rankingDays(db: PipelineDb): Promise<RankingDayTokens[]> {
  const d = tables.rankingDays
  return db.select({ day: d.day, prefix: d.prefix, tokens: d.tokens }).from(d)
}

/** The whole stored history by ISO week (Monday first). */
export async function rankingWeeks(db: PipelineDb): Promise<RankingWeek[]> {
  return foldRankingWeeks(groupRankingDays(await rankingDays(db), 'week'))
}

/** The whole stored history by UTC calendar month, the newest one projected while it runs. */
export async function rankingMonths(db: PipelineDb): Promise<RankingMonth[]> {
  return foldRankingMonths(groupRankingDays(await rankingDays(db), 'month'))
}

/** Pure: the monthly fold, with the straight-line projection on the newest month while it runs. */
export function foldRankingMonths(groups: readonly WeekPrefixTokens[]): RankingMonth[] {
  const months = foldRankingWeeks(groups)
  return months.map(({ week, ...m }, i) => {
    const days_in_month = daysInMonthOf(week)
    const project = i === months.length - 1 && projectable(m.to, m.days)
    const projected = project ? emptyTokens() : null
    if (projected) {
      for (const p of PROVIDERS) projected[p] = projectMonth(m.tokens[p], m.days, days_in_month)
    }
    return {
      month: week,
      ...m,
      days_in_month,
      projected,
      projected_total: project ? projectMonth(m.total, m.days, days_in_month) : null,
    }
  })
}

/** meta.as_of from the newest run whose detail carries one (lanes.ts). */
export async function rankingsAsOf(db: PipelineDb): Promise<string | null> {
  const [row] = await db
    .select({ detail: tables.sourceRuns.detail })
    .from(tables.sourceRuns)
    .where(
      and(
        eq(tables.sourceRuns.source_id, RANKINGS_SOURCE_ID),
        like(tables.sourceRuns.detail, '%as_of %'),
      ),
    )
    .orderBy(desc(tables.sourceRuns.started_at))
    .limit(1)
  return asOfFromDetail(row?.detail ?? null)
}

export async function queryRankings(db: PipelineDb, ctx: QueryContext): Promise<RankingsData> {
  const [rows, days, reads, as_of] = await Promise.all([
    rankingObservations(db),
    rankingDays(db),
    sourceReads(db),
    rankingsAsOf(db),
  ])
  const weekly = foldRankingWeeks(groupRankingDays(days, 'week'))
  const monthly = foldRankingMonths(groupRankingDays(days, 'month'))
  const summary = summarizeRankings(rows)
  return {
    as_of: ctx.as_of,
    computed_at: ctx.now().toISOString(),
    ...rankingsMeta(ctx, rows, reads, as_of, summary.coverage),
    shares: summary.shares,
    top_models: summary.top_models,
    series: summary.series,
    monthly,
    weekly,
    regions: regionShares(summary.shares),
    weekly_regions: regionWeeks(weekly),
  }
}

/**
 * Where the rankings came from and how far they reach: the part of the
 * payload querySpend repeats, built from rows and reads a caller has already
 * loaded rather than by running queryRankings again.
 */
export function rankingsMeta(
  ctx: QueryContext,
  rows: readonly RankingObservation[],
  { stamps, reads, runs }: SourceReads,
  as_of: string | null,
  coverage: RankingsCoverage,
): Pick<RankingsData, 'status' | 'source' | 'provenance' | 'meta'> {
  const registered = ctx.registry.sources.find((s) => s.source_id === RANKINGS_SOURCE_ID)
  const stamp = stamps.get(RANKINGS_SOURCE_ID) ?? null
  const last_run = runs.get(RANKINGS_SOURCE_ID) ?? null

  const status: RankingsData['status'] =
    rows.length > 0 ? 'ok' : last_run?.status === 'skipped' ? 'not_configured' : 'no_rows'

  // The citation template is the source's own words (sources.yaml); only the
  // as_of placeholder is filled, from OpenRouter's meta, never from our clock.
  const citation =
    registered?.citation?.replace('{meta.as_of}', as_of ?? '(as_of not yet recorded)') ?? null

  return {
    status,
    source: {
      source_id: RANKINGS_SOURCE_ID,
      label: labelOf(RANKINGS_SOURCE_ID).label,
      url:
        manifestFixtures.find((f) => f.source_id === RANKINGS_SOURCE_ID)?.source_url ??
        registered?.url ??
        '',
      caveat: registered?.caveat ?? null,
      license: registered?.license ?? null,
      last_run,
      newest_snapshot: stamp?.newest ?? null,
    },
    // The shares are as of the last read; newest_snapshot above reports the fetch.
    provenance: stamp
      ? {
          source_url: stamp.newest.source_url,
          fetched_at: reads.get(RANKINGS_SOURCE_ID) ?? stamp.newest.fetched_at,
        }
      : null,
    meta: { as_of, citation, coverage },
  }
}
