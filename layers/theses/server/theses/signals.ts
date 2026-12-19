// Measured signals: each turns data already in the store into dated readings
// for one claim. No signal fetches anything, so a reading's provenance is the
// stored rows it was computed from.
//
// Signals over rankings rows and the job change log recompute their whole
// history on every run (those rows are kept forever). The spend premium does
// too, joining each day to the price catalog rewound to that day.

import { companyName, type CompanyId } from '#layers/core/shared/utils/companies'
import { compactTokens } from '#layers/core/shared/utils/terminal-format'
import type { HiringHistoryData } from '../../../talent/shared/types/hiring'
import type { LabId } from '../../../core/shared/types/common'
import type { ClaimDef, SignalSpec, ValueFormat } from '../../shared/utils/thesis-types'

import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import {
  SHARE_WINDOW_DAYS,
  daysBefore,
  rankingObservations,
  type RankingObservation,
} from '#layers/adoption/server/utils/terminal-rankings'
import { splitPermaslug, summarizeSpend } from '#layers/adoption/server/utils/terminal-spend'
import { skuPrices, type SkuPrice } from '#layers/pricing/server/utils/sku-match'
import { entityRewinder } from '#layers/core/server/utils/terminal-asof'
import { PROVIDER_ORDER } from '#layers/core/server/utils/terminal-sources'
import { capexGuidanceShortfalls, gpuSpotToOnDemand, probePeakToOffpeak } from './capacity-signals'
import {
  clusterRolesAcrossLabs,
  hiringHistoryFor,
  flagshipBlendedPrice,
  flagshipPriceToGpu,
  labsCombinedShare,
} from './compute-signals'
import { belowCut } from '#layers/adoption/shared/utils/below-cut'
import { readNormalizedTrailing } from './download-signals'
import { readRecipeSignal } from './recipe-signals'
import { secRevenueGrowth } from './sec-signals'
import type { Formatter } from './status'

export interface SignalReading {
  date: string
  value: number
  detail: Record<string, unknown> & { compare: number | null }
  source_url: string
  fetched_at: string
}

export interface SignalDeps {
  sourcesYaml: string
  now: () => Date
  /** One run's live hiring history, read once for every claim that needs it (evaluateTheses sets it). */
  hiringHistory?: () => Promise<HiringHistoryData>
}

type Measured = Extract<SignalSpec, { kind: 'measured' }>

const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places

const newestProv = (rows: readonly RankingObservation[]) =>
  rows.reduce((a, b) => (b.fetched_at > a.fetched_at ? b : a))

/**
 * Spend share ÷ token share per lab, one reading per trailing 7 days present.
 * Both shares are over priced tokens: the spend share's denominator is the
 * priced labs' dollars, so a token share over every lab's tokens (unpriced
 * labs included) would understate it and inflate every ratio, as the readings
 * of Nov 4–6, 2026 did.
 *
 * Each window joins the catalog as it stood at the end of its last day, so a
 * reading uses that day's list prices and today's matcher. A matcher fix
 * restates the whole series instead of stepping it on the day it lands: when
 * DeepSeek's dated releases first priced (Dec 7, 2026), 61% of the tokens
 * joined the denominator and every lab's ratio rose about 2.3× overnight.
 *
 * A lab whose list prices the catalog didn't yet hold on a day is out of that
 * day's reading (DeepSeek and Alibaba before Nov 4, 2026, when they were first
 * tracked). The reading where the priced set changes records it in
 * lab_set_changed, so the step is marked on the chart rather than read as demand.
 *
 * Readings dated before `from` are computed only to learn the priced set the
 * first returned reading follows. Without that seed the oldest reading a run
 * rewrites always says its set did not change: on Dec 12, 2026 that reading was
 * Nov 4, the day DeepSeek and Alibaba joined, and its note was wiped (#1086).
 */
export function spendPremiumReadings(
  rows: readonly RankingObservation[],
  catalogAt: (at: string) => readonly SkuPrice[],
  company: LabId,
  comparator: LabId | null,
  from: string | null = null,
): SignalReading[] {
  const dates = [...new Set(rows.map((r) => r.date))].sort()
  const out: SignalReading[] = []
  let pricedBefore: LabId[] | null = null
  for (let i = SHARE_WINDOW_DAYS - 1; i < dates.length; i++) {
    const window = dates.slice(i - SHARE_WINDOW_DAYS + 1, i + 1)
    const to = window.at(-1)!
    const summary = summarizeSpend(rows, catalogAt(`${to}T23:59:59.999Z`), () => window)
    const ratios: Partial<Record<LabId, number>> = {}
    for (const p of summary.providers) {
      if (p.share_low === null || p.share_high === null || !p.priced_token_share) continue
      ratios[p.provider] = round((p.share_low + p.share_high) / 2 / p.priced_token_share)
    }
    const value = ratios[company]
    if (value === undefined) continue
    // A comparator with nothing priced has no ratio. Say so on the reading
    // rather than letting the floor check run as if there were no comparator.
    const compare = comparator ? (ratios[comparator] ?? null) : null
    const compare_unavailable =
      comparator && compare === null
        ? `${companyName(comparator)} had no priced tokens in the window, so it could not be compared.`
        : null
    const prov = newestProv(rows.filter((r) => r.date >= window[0]! && r.date <= to))
    const own = summary.providers.find((p) => p.provider === company)!
    const priced = (Object.keys(ratios) as LabId[]).sort()
    const added = pricedBefore ? priced.filter((l) => !pricedBefore!.includes(l)) : []
    const removed = pricedBefore ? pricedBefore.filter((l) => !priced.includes(l)) : []
    pricedBefore = priced
    if (from && to < from) continue
    out.push({
      date: to,
      value,
      detail: {
        window: summary.window,
        ratios,
        spend_share_low: own.share_low,
        spend_share_high: own.share_high,
        token_share: own.token_share,
        priced_token_share: own.priced_token_share,
        coverage: own.coverage,
        compare,
        compare_unavailable,
        lab_set_changed: added.length || removed.length ? { added, removed } : null,
      },
      source_url: prov.source_url,
      fetched_at: prov.fetched_at,
    })
  }
  return out
}

async function spendPremium(
  db: PipelineDb,
  company: LabId,
  comparator: LabId | null,
  days: number,
): Promise<SignalReading[]> {
  // The first reading needs its window's six earlier days, and the reading the
  // day before it, to say whether its priced set changed.
  const [rows, rewind] = await Promise.all([
    rankingObservations(db, days + SHARE_WINDOW_DAYS),
    entityRewinder(db, 'model'),
  ])
  const newest = rows.reduce((d, r) => (r.date > d ? r.date : d), '')
  if (!newest) return []
  return spendPremiumReadings(
    rows,
    (at) => skuPrices(rewind(at).rows),
    company,
    comparator,
    daysBefore(newest, days - 1),
  )
}

/**
 * The company's own tokens over each trailing 7 days present. A volume, not a
 * share of the tracked labs' tokens: one rival's surge moves a share without
 * the company's demand changing (docs/theses/anthropic.md › Revisions,
 * 2026-12-19). Every lab's tokens ride beside it as context.
 */
async function labTokens(db: PipelineDb, company: LabId, days: number): Promise<SignalReading[]> {
  const rows = (await rankingObservations(db, days)).filter((r) =>
    splitPermaslug(r.model_permaslug),
  )
  const dates = [...new Set(rows.map((r) => r.date))].sort()
  const out: SignalReading[] = []
  for (let i = 6; i < dates.length; i++) {
    const window = new Set(dates.slice(i - 6, i + 1))
    const inWindow = rows.filter((r) => window.has(r.date))
    const tokens = Object.fromEntries(PROVIDER_ORDER.map((p) => [p, 0])) as Record<LabId, number>
    for (const r of inWindow) tokens[r.provider as LabId] += r.total_tokens
    // Below OpenRouter's top-50 cut the company's tokens are unmeasured: no reading, not 0.
    if (belowCut(company, tokens[company])) continue
    const listed = PROVIDER_ORDER.filter((p) => !belowCut(p, tokens[p]))
    const prov = newestProv(inWindow)
    out.push({
      date: dates[i]!,
      value: tokens[company],
      detail: {
        window: { from: dates[i - 6], to: dates[i] },
        tokens: Object.fromEntries(listed.map((p) => [p, tokens[p]])),
        below_cut: PROVIDER_ORDER.filter((p) => belowCut(p, tokens[p])),
        compare: null,
      },
      source_url: prov.source_url,
      fetched_at: prov.fetched_at,
    })
  }
  return out
}

/** Open roles in the named departments at the end of each day, from the job change log. */
async function openRolesIn(
  db: PipelineDb,
  company: LabId,
  departments: readonly string[],
  deps: SignalDeps,
): Promise<SignalReading[]> {
  const history = await hiringHistoryFor(db, deps)
  const board = history.providers.find((p) => p.provider === company)
  const source = board?.sources[0]
  if (!board || board.feed === 'no_public_feed' || !source) return []
  const series = board.departments.filter((d) => departments.includes(d.department))
  return board.dates.map((date, i) => {
    const by = Object.fromEntries(series.map((d) => [d.department, d.series[i] ?? 0]))
    return {
      date,
      value: Object.values(by).reduce((n, v) => n + v, 0),
      detail: { by_department: by, compare: null },
      source_url: source.source_url,
      fetched_at: source.fetched_at,
    }
  })
}

const isLab = (id: CompanyId): id is LabId => (PROVIDER_ORDER as readonly string[]).includes(id)

/** Readings for one measured claim of a thesis about `company`. */
export async function readSignal(
  db: PipelineDb,
  company: CompanyId,
  claim: ClaimDef,
  deps: SignalDeps,
  historyDays: number,
): Promise<SignalReading[]> {
  const spec = claim.spec as Measured
  switch (spec.signal) {
    // The OpenRouter and job-board signals read lab rows only.
    case 'openrouter-spend-premium':
      if (!isLab(company)) return []
      return spendPremium(
        db,
        company,
        spec.rule.rule === 'sustained-floor' ? spec.rule.comparator : null,
        historyDays,
      )
    case 'openrouter-lab-tokens':
      if (!isLab(company)) return []
      return labTokens(db, company, historyDays)
    case 'open-roles-in-departments':
      if (!isLab(company)) return []
      return openRolesIn(db, company, spec.departments, deps)
    case 'sec-revenue-yoy-growth':
      if (!isLab(company)) return []
      return secRevenueGrowth(db, company, deps)
    case 'recipe-yoy-growth':
    case 'recipe-trailing-sum':
    case 'recipe-sum-of-keys':
    case 'recipe-key-ratio':
    case 'recipe-snapshot-total':
      return readRecipeSignal(db, spec)
    case 'npm-normalized-trailing-sum':
      return readNormalizedTrailing(db, spec)
    case 'flagship-blended-price':
      return flagshipBlendedPrice(db, claim.id, spec, deps)
    case 'flagship-price-to-gpu':
      return flagshipPriceToGpu(db, claim.id, spec, deps)
    case 'openrouter-labs-combined-share':
      return labsCombinedShare(db, historyDays)
    case 'cluster-roles-across-labs':
      return clusterRolesAcrossLabs(db, spec, deps)
    case 'gpu-spot-to-on-demand':
      return gpuSpotToOnDemand(db, spec, deps)
    case 'capex-guidance-shortfalls':
      return capexGuidanceShortfalls(db, spec, deps)
    case 'probe-peak-to-offpeak':
      return probePeakToOffpeak(db, spec, deps, historyDays)
  }
}

/** Signals that join today's state (list prices, the class map, the GPU
 * pages as last fetched, guidance as it stands) cannot be recomputed for a
 * past day: only their newest reading is written. */
export const recomputable = (spec: Measured) =>
  spec.signal !== 'flagship-blended-price' &&
  spec.signal !== 'flagship-price-to-gpu' &&
  spec.signal !== 'gpu-spot-to-on-demand' &&
  spec.signal !== 'capex-guidance-shortfalls'

const BY_FORMAT: Record<ValueFormat, Formatter> = {
  ratio: (v) => `${v.toFixed(2)}×`,
  percent: (v) => `${(v * 100).toFixed(1)}%`,
  count: (v) => Math.round(v).toLocaleString('en-US'),
  tokens: (v) => `${compactTokens(v)} tokens`,
  usd: (v) => `$${(v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 })}M`,
  usd_per_mtok: (v) => `$${v.toFixed(2)}/MTok`,
  gpu_hours_per_mtok: (v) => `${v.toFixed(2)} GPU-h/MTok`,
  megawatts: (v) => `${Math.round(v).toLocaleString('en-US')} MW`,
  index: (v) => v.toFixed(1),
}

const formatOf = (spec: Measured): Formatter => {
  switch (spec.signal) {
    case 'open-roles-in-departments':
    case 'cluster-roles-across-labs':
      return (v) => `${Math.round(v)} open roles`
    case 'capex-guidance-shortfalls':
      return (v) => `${Math.round(v)} ${Math.round(v) === 1 ? 'filer' : 'filers'}`
    default:
      return BY_FORMAT[valueFormatOfSpec(spec)]
  }
}

function valueFormatOfSpec(spec: Measured): ValueFormat {
  switch (spec.signal) {
    case 'openrouter-spend-premium':
    case 'probe-peak-to-offpeak':
      return 'ratio'
    case 'gpu-spot-to-on-demand':
    case 'openrouter-labs-combined-share':
    case 'sec-revenue-yoy-growth':
      return 'percent'
    case 'openrouter-lab-tokens':
      return 'tokens'
    case 'open-roles-in-departments':
    case 'cluster-roles-across-labs':
    case 'capex-guidance-shortfalls':
      return 'count'
    case 'flagship-blended-price':
      return 'usd_per_mtok'
    case 'flagship-price-to-gpu':
      return 'gpu_hours_per_mtok'
    default:
      return spec.format
  }
}

/** The value format a measured claim's readings print in, for the pages. */
export function valueFormatOf(claim: ClaimDef): ValueFormat | null {
  return claim.spec.kind === 'judged' ? null : valueFormatOfSpec(claim.spec)
}

/** How a claim's values read in a status reason, and whose value it is compared with. */
export function presentation(claim: ClaimDef): { fmt: Formatter; comparatorName: string | null } {
  const spec = claim.spec
  if (spec.kind === 'judged') return { fmt: String, comparatorName: null }
  const comparator = spec.rule.rule === 'sustained-floor' ? spec.rule.comparator : null
  return {
    fmt: formatOf(spec),
    comparatorName: comparator ? companyName(comparator) : null,
  }
}
