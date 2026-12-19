// How the thesis pages read the /api/theses payload: status presentation,
// measured values, a judged event's facts, and the pages sitemap.xml and
// llms.txt list. Pure functions, so the pages carry no formatting logic.
//
// A measured value prints in the `format` the server sends with its claim.
// Context rows are read off the shape of the `detail` the signal recorded
// beside it.

import { companyName, gpuProviderName } from '../../../core/shared/utils/companies'
import { EMPTY } from '../../../core/shared/utils/empty-states'
import {
  absoluteStamp,
  compactTokens,
  compactUsd,
  count,
  dayStamp,
  movePrice,
} from '../../../core/shared/utils/terminal-format'
import type { PublicPage } from '#shared/utils/site'
import type { PressEarlyRead } from '../../../press/shared/types/ground-truth'
import { BELOW_CUT_GAP } from '../../../adoption/shared/utils/below-cut'
import type { ClaimStatus, ClaimView, ThesisDef, ThesisView, ValueFormat } from './thesis-types'
import { isIncidentOpen } from '../../../core/shared/utils/incident-state'

export const thesisPath = (id: string) => `/theses/${id}`

export const journalUrl = (repo: string, docPath: string) => `${repo}/blob/main/${docPath}`

export const datasetRequestUrl = (repo: string) => `${repo}/issues/new?template=dataset-request.yml`

type BadgeColor = 'success' | 'warning' | 'error' | 'neutral'

/** Order is severity-first so a summary reads worst to best. */
export const STATUS_ORDER: readonly ClaimStatus[] = ['broken', 'weakening', 'holding', 'unresolved']

/** Every status pairs its color with a word and an icon (DESIGN.md › Contrast). */
export const STATUS_META: Record<ClaimStatus, { label: string; color: BadgeColor; icon: string }> =
  {
    holding: { label: 'Holding', color: 'success', icon: 'i-lucide-circle-check' },
    weakening: { label: 'Weakening', color: 'warning', icon: 'i-lucide-triangle-alert' },
    broken: { label: 'Broken', color: 'error', icon: 'i-lucide-circle-x' },
    unresolved: { label: 'Unresolved', color: 'neutral', icon: 'i-lucide-circle-help' },
  }

export function statusCounts(claims: readonly { status: ClaimStatus }[]) {
  return STATUS_ORDER.map((status) => ({
    status,
    n: claims.filter((c) => c.status === status).length,
  })).filter((c) => c.n > 0)
}

export const POSITION_LABEL = { long: 'Long', short: 'Short', none: 'No position' } as const

// ---- measured values --------------------------------------------------------

const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export type ValueKind =
  | 'ratio'
  | 'share'
  | 'count'
  | 'tokens'
  | 'usd'
  | 'usd_per_mtok'
  | 'gpu_hours_per_mtok'
  | 'megawatts'
  | 'index'
  | 'plain'

const KIND_OF: Record<ValueFormat, ValueKind> = {
  ratio: 'ratio',
  percent: 'share',
  count: 'count',
  tokens: 'tokens',
  usd: 'usd',
  usd_per_mtok: 'usd_per_mtok',
  gpu_hours_per_mtok: 'gpu_hours_per_mtok',
  megawatts: 'megawatts',
  index: 'index',
}

/** The server's format when it sent one; otherwise the detail's shape. */
export function valueKind(detail: unknown, format: ValueFormat | null = null): ValueKind {
  if (format) return KIND_OF[format]
  const d = asRecord(detail)
  if (!d) return 'plain'
  if (asRecord(d.ratios)) return 'ratio'
  if (asRecord(d.shares)) return 'share'
  if (asRecord(d.by_department)) return 'count'
  return 'plain'
}

/** '1.87×' / '26.4%' / '1,234'. A share tick never ends in a trailing '.0'. */
export function formatValue(kind: ValueKind, v: number): string {
  switch (kind) {
    case 'ratio':
      return `${v.toFixed(2)}×`
    case 'share':
      return `${Number((v * 100).toFixed(1))}%`
    case 'count':
      return count(Math.round(v))
    case 'tokens':
      return `${compactTokens(v)} tokens`
    case 'usd':
      return `$${count(Math.round(v / 1e6))}M`
    case 'usd_per_mtok':
      return `$${v.toFixed(2)}/MTok`
    case 'gpu_hours_per_mtok':
      return `${v.toFixed(2)} GPU-h/MTok`
    case 'megawatts':
      return `${count(Math.round(v))} MW`
    case 'index':
      return v.toFixed(1)
    default:
      return String(Number(v.toFixed(4)))
  }
}

/**
 * An axis tick for the same kind. Ticks are round numbers (1, 2, 2.5, 5 × a
 * power of ten), so a ratio tick drops the reading's fixed decimals: '10×',
 * '2.5×', never '10.00×'.
 */
export function formatTick(kind: ValueKind, v: number): string {
  if (kind === 'ratio') return `${Number(v.toFixed(2))}×`
  if (kind === 'gpu_hours_per_mtok') return `${Number(v.toFixed(2))} GPU-h/MTok`
  if (kind === 'index') return String(Number(v.toFixed(1)))
  return formatValue(kind, v)
}

export interface DetailRow {
  label: string
  value: string
  /** Why a gap row's labs have no figure, behind an info control. */
  reason?: string
}

/** The context a reading carries beside its value: the window, and each lab's figure. */
export function detailRows(detail: unknown): DetailRow[] {
  const d = asRecord(detail)
  if (!d) return []
  const rows: DetailRow[] = []
  const window = asRecord(d.window)
  if (window && typeof window.from === 'string' && typeof window.to === 'string') {
    rows.push({ label: 'Window', value: `${dayStamp(window.from)} to ${dayStamp(window.to)}` })
  }
  if (typeof d.days === 'number') rows.push({ label: 'Window', value: `trailing ${d.days} days` })
  const value = num(d.value)
  const base = num(d.base_value)
  // A level in percent (the Ramp share) prints as a share of its population; unset, it is dollars.
  const percentOf = d.level_unit === 'percent' && typeof d.level_of === 'string' ? d.level_of : null
  const level = (v: number) =>
    percentOf === null ? formatValue('usd', v) : `${Number(v.toFixed(1))}%`
  if (value !== null) {
    rows.push({
      label: 'Value',
      value: percentOf === null ? level(value) : `${level(value)} of ${percentOf}`,
    })
  }
  if (base !== null && typeof d.base_date === 'string') {
    rows.push({ label: 'A year earlier', value: `${level(base)} (${dayStamp(d.base_date)})` })
  }
  const byCompany = (record: unknown, kind: ValueKind, label: string) => {
    const r = asRecord(record)
    if (!r) return
    const parts = Object.entries(r).flatMap(([id, v]) => {
      const n = num(v)
      return n === null ? [] : [`${companyName(id)} ${formatValue(kind, n)}`]
    })
    if (parts.length) rows.push({ label, value: parts.join(' · ') })
  }
  byCompany(d.ratios, 'ratio', 'Each priced lab')
  // The spend premium divides by the priced labs' tokens; /rankings shows the share of all nine.
  const priced = num(d.priced_token_share)
  const all = num(d.token_share)
  if (priced !== null && all !== null) {
    const pct = (n: number) => `${(n * 100).toFixed(1)}%`
    rows.push({
      label: 'Token share',
      value: `${pct(priced)} of the priced labs’ tokens · ${pct(all)} of all nine labs’`,
    })
  }
  byCompany(d.shares, 'share', 'Each lab')
  const tokens = asRecord(d.tokens)
  if (tokens) {
    const parts = Object.entries(tokens).flatMap(([id, v]) => {
      const n = num(v)
      return n === null ? [] : [`${companyName(id)} ${compactTokens(n)}`]
    })
    if (parts.length) rows.push({ label: 'Each lab’s tokens', value: parts.join(' · ') })
  }
  byCompany(d.rivals, 'share', 'Rivals, same period')
  const breakdown = (record: unknown, label: string) => {
    const by = asRecord(record)
    if (!by) return
    const parts = Object.entries(by).flatMap(([name, v]) => {
      const n = num(v)
      return n === null ? [] : [`${name} ${count(n)}`]
    })
    if (parts.length) rows.push({ label, value: parts.join(' · ') })
  }
  breakdown(d.by_department, 'By department')
  breakdown(d.by_key, 'Breakdown')
  const byLab = asRecord(d.by_lab)
  if (byLab) {
    const parts = Object.entries(byLab).flatMap(([id, v]) => {
      const n = num(v)
      return n === null ? [] : [`${companyName(id)} ${count(n)}`]
    })
    if (parts.length) rows.push({ label: 'By lab', value: parts.join(' · ') })
  }
  if (typeof d.compare_unavailable === 'string') {
    rows.push({ label: 'Not compared', value: d.compare_unavailable })
  }
  const names = (record: unknown) => Object.keys(asRecord(record) ?? {}).map(companyName)
  const noFeed = names(d.no_feed)
  if (noFeed.length) rows.push({ label: EMPTY.notCovered, value: noFeed.join(', ') })
  if (Array.isArray(d.below_cut) && d.below_cut.length) {
    rows.push({
      label: BELOW_CUT_GAP.title,
      value: d.below_cut
        .filter((id) => typeof id === 'string')
        .map(companyName)
        .join(', '),
      reason: BELOW_CUT_GAP.reason,
    })
  }
  rows.push(...capacityRows(d), ...computeRows(d))
  return rows
}

const wholePct = (share: number) => `${Math.round(share * 100)}%`

/** The Compute thesis's capacity readings: spot prices, capex guidance, and the probes behind a ratio. */
function capacityRows(d: Record<string, unknown>): DetailRow[] {
  const rows: DetailRow[] = []
  const spot = Object.entries(asRecord(d.spot_providers) ?? {}).flatMap(([id, p]) => {
    const r = asRecord(p)
    const ratio = num(r?.ratio)
    const low = num(r?.spot_low)
    const high = num(r?.spot_high)
    const onDemand = num(r?.on_demand)
    if (ratio === null || low === null || high === null || onDemand === null) return []
    const price = low === high ? perGpuHour(low) : `$${low.toFixed(2)} to ${perGpuHour(high)}`
    return [`${gpuProviderName(id)} ${wholePct(ratio)} (${price} against ${perGpuHour(onDemand)})`]
  })
  if (spot.length) rows.push({ label: 'Spot against on-demand', value: spot.join(' · ') })

  const range = (low: number, high: number) =>
    low === high ? compactUsd(low) : `${compactUsd(low)} to ${compactUsd(high)}`
  for (const f of Object.values(asRecord(d.guidance_filers) ?? {})) {
    const r = asRecord(f)
    if (!r || typeof r.filer !== 'string') continue
    const parts: string[] = []
    const guided = asRecord(r.guided)
    const low = num(guided?.low)
    const high = num(guided?.high)
    if (guided && low !== null && high !== null) {
      const cut = num(guided.cut)
      const peak = num(guided.peak_midpoint)
      const change =
        cut === null || peak === null
          ? 'the first figure for the year'
          : cut > 0
            ? `midpoint ${wholePct(cut)} below its high of ${compactUsd(peak)}`
            : 'not cut'
      parts.push(`${String(guided.fiscal_year)} guidance ${range(low, high)}, ${change}`)
    }
    const landed = asRecord(r.landed)
    const guidedLow = num(landed?.low)
    const guidedHigh = num(landed?.high)
    const actual = num(landed?.actual)
    if (landed && guidedLow !== null && guidedHigh !== null && actual !== null) {
      const under = num(landed.under)
      const gap = under ? `, ${wholePct(under)} under the low end` : ''
      parts.push(
        `${String(landed.fiscal_year)} filed ${compactUsd(actual)} against ${range(guidedLow, guidedHigh)} guided${gap}`,
      )
    }
    if (parts.length) rows.push({ label: r.filer, value: parts.join('. ') })
  }
  const noFigure = Object.values(asRecord(d.no_figure) ?? {}).flatMap((f) => {
    const filer = asRecord(f)?.filer
    return typeof filer === 'string' ? [filer] : []
  })
  if (noFigure.length) rows.push({ label: 'No figure to read', value: noFigure.join(', ') })

  const leftOut = Object.keys(asRecord(d.left_out) ?? {}).map(companyName)
  if (leftOut.length) rows.push({ label: 'Left out', value: leftOut.join(', ') })
  const strained = num(d.strained_share)
  if (strained !== null) {
    rows.push({
      label: 'Rate limited or failed',
      value: `${formatValue('share', strained)} of probes, context only`,
    })
  }
  return rows
}

// ---- the press early read ---------------------------------------------------------

/** The early read as sentences: the page and the digest say the same thing. */
export function earlyReadLines(read: PressEarlyRead): {
  periods: string[]
  unplaced: string | null
  record: string
} {
  const reports = (n: number) => `${count(n)} press ${n === 1 ? 'report' : 'reports'}`
  const periods = read.periods.map((p) => {
    const spread = p.low === p.high ? '' : `, from ${compactUsd(p.low)} to ${compactUsd(p.high)}`
    const figure = `${p.label}: ${compactUsd(p.median)} at the median of ${reports(p.reports)}${spread}.`
    if (!p.base || p.implied_growth === null) {
      return `${figure} The same period a year earlier isn’t filed, so there is no growth to read.`
    }
    const growth =
      p.implied_growth >= 0
        ? `growth of ${wholePct(p.implied_growth)}`
        : `a fall of ${wholePct(-p.implied_growth)}`
    return `${figure} Against the ${compactUsd(p.base.value)} filed for ${p.base.label}, that is ${growth}.`
  })
  const one = read.unplaced === 1
  const r = read.record
  return {
    periods,
    unplaced:
      read.unplaced > 0
        ? `${reports(read.unplaced)} ${one ? 'matches' : 'match'} no filed figure and ${one ? 'names' : 'name'} no period, so we can’t tie ${one ? 'it' : 'them'} to one.`
        : null,
    record:
      r.reports > 0 && r.median_abs_error_pct !== null && r.median_lead_days !== null
        ? `Filings have settled ${reports(r.reports)} so far. They were a median ${r.median_abs_error_pct.toFixed(1)}% off and ran a median ${count(Math.round(r.median_lead_days))} days before the filing.`
        : 'No press report has been settled by a filing yet, so there is no past error to show.',
  }
}

/** One line for the digest. */
export function earlyReadSummary(read: PressEarlyRead): string {
  const lines = earlyReadLines(read)
  const first = lines.periods[0] ?? 'No press report names a period that isn’t filed yet.'
  return `${first} ${lines.record}`
}

const perGpuHour = (v: number) => `$${v.toFixed(2)}/GPU-h`

/** The Compute thesis's price readings: each lab's flagship, and the GPU medians beside them. */
function computeRows(d: Record<string, unknown>): DetailRow[] {
  const rows: DetailRow[] = []
  const median = num(d.flagship_median)
  if (median !== null) {
    rows.push({ label: 'Flagship median', value: formatValue('usd_per_mtok', median) })
  }
  const flagships = Object.entries(asRecord(d.flagships) ?? {}).flatMap(([lab, f]) => {
    const r = asRecord(f)
    const blended = num(r?.blended)
    return r && blended !== null
      ? [`${companyName(lab)} ${String(r.model_slug)} ${formatValue('usd_per_mtok', blended)}`]
      : []
  })
  if (flagships.length) rows.push({ label: 'Flagships, blended', value: flagships.join(' · ') })
  const unmapped = Object.keys(asRecord(d.no_flagship) ?? {}).map(companyName)
  if (unmapped.length) rows.push({ label: 'Left out', value: unmapped.join(', ') })
  const changed = Object.entries(asRecord(d.flagship_changed) ?? {}).map(([lab, c]) => {
    const r = asRecord(c)
    return `${companyName(lab)} ${String(r?.from)} → ${String(r?.to)}`
  })
  if (changed.length) rows.push({ label: 'Flagship changed', value: changed.join(' · ') })
  // A lab or a GPU provider joining or leaving a median steps it with no price moving.
  const setRow = (label: string, change: unknown, name = companyName) => {
    const set = asRecord(change)
    if (!set) return
    const names = (v: unknown) => (Array.isArray(v) ? v.map(String).map(name) : [])
    const parts = [
      ...(names(set.added).length ? [`${names(set.added).join(', ')} joined`] : []),
      ...(names(set.removed).length ? [`${names(set.removed).join(', ')} left`] : []),
    ]
    if (parts.length) rows.push({ label, value: parts.join('; ') })
  }
  setRow('Labs counted changed', d.lab_set_changed)
  const boards = Object.entries(asRecord(d.board_changed) ?? {}).map(([lab, c]) => {
    const r = asRecord(c)
    return `${companyName(lab)}, from ${String(r?.from)} to ${String(r?.to)}`
  })
  if (boards.length) rows.push({ label: 'Job board changed', value: boards.join('; ') })

  const gpuLine = (gpu: unknown, m: unknown, providers: unknown) => {
    const value = num(m)
    const by = asRecord(providers) ?? {}
    if (typeof gpu !== 'string' || value === null) return null
    const each = Object.entries(by).flatMap(([id, p]) => {
      const v = num(asRecord(p)?.value)
      return v === null ? [] : [`${gpuProviderName(id)} ${perGpuHour(v)}`]
    })
    return {
      median: `${perGpuHour(value)} across ${Object.keys(by).length} providers`,
      each: each.join(' · '),
    }
  }
  const main = gpuLine(d.gpu, d.gpu_median, d.gpu_providers)
  if (main) {
    rows.push({ label: `${String(d.gpu)} median`, value: main.median })
    if (main.each) rows.push({ label: `${String(d.gpu)} by provider`, value: main.each })
  }
  setRow('GPU providers counted changed', d.gpu_set_changed, gpuProviderName)
  const failed = Object.keys(asRecord(d.gpu_failed) ?? {}).map(gpuProviderName)
  if (failed.length) rows.push({ label: 'No price today', value: failed.join(', ') })
  const context = asRecord(d.context)
  const ctx = context && gpuLine(context.gpu, context.gpu_median, context.providers)
  const ratio = num(context?.ratio)
  if (context && ctx && ratio !== null) {
    rows.push({
      label: `${String(context.gpu)} ratio, context only`,
      value: `${formatValue('gpu_hours_per_mtok', ratio)} (median ${ctx.median})`,
    })
  }
  if (typeof d.void_reason === 'string') rows.push({ label: 'Not counted', value: d.void_reason })
  return rows
}

// ---- judged facts ------------------------------------------------------------

const FACT_LABELS: Record<string, string> = {
  model_slug: 'Model',
  cut_pct: 'Cut',
  title: 'Title',
  kind: 'Kind',
  impact: 'Impact',
  hours: 'Duration',
  started_at: 'Started',
  resolved_at: 'Resolved',
}

const FACT_ORDER = [
  'title',
  'kind',
  'model_slug',
  'cut_pct',
  'input_before',
  'output_before',
  'impact',
  'started_at',
  'resolved_at',
  'hours',
]

const sentence = (key: string) => {
  const spaced = key.replaceAll('_', ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** What the Worker computed about an event, in the words a reader expects. */
export function factRows(
  facts: Record<string, unknown>,
  at: (iso: string) => string = absoluteStamp,
): DetailRow[] {
  const rows = new Map<string, DetailRow>()
  const set = (key: string, label: string, value: string) => rows.set(key, { label, value })

  for (const [key, raw] of Object.entries(facts)) {
    if (raw === null || raw === undefined) continue
    const n = num(raw)
    switch (key) {
      case 'cut_pct':
        if (n !== null) set(key, FACT_LABELS.cut_pct!, `−${n}%`)
        break
      case 'hours':
        if (n !== null) set(key, FACT_LABELS.hours!, `${n} h`)
        break
      case 'started_at':
      case 'resolved_at':
        if (typeof raw === 'string') set(key, FACT_LABELS[key]!, at(raw))
        break
      case 'input_before':
      case 'input_after':
      case 'output_before':
      case 'output_after':
        break
      default:
        set(
          key,
          FACT_LABELS[key] ?? sentence(key),
          typeof raw === 'object' ? JSON.stringify(raw) : String(raw),
        )
    }
  }

  const price = (side: 'input' | 'output') => {
    const before = num(facts[`${side}_before`])
    const after = num(facts[`${side}_after`])
    if (before === null && after === null) return
    set(
      `${side}_before`,
      `${side === 'input' ? 'Input' : 'Output'} per Mtok`,
      `${movePrice(before)} → ${movePrice(after)}`,
    )
  }
  price('input')
  price('output')

  // A resolved_at of null is an incident still open; saying nothing would hide that.
  if (
    'resolved_at' in facts &&
    facts.resolved_at === null &&
    'started_at' in facts &&
    isIncidentOpen({
      resolved_at: null,
      status: typeof facts.status === 'string' ? facts.status : null,
    })
  ) {
    set('resolved_at', FACT_LABELS.resolved_at!, 'not yet')
  }
  // An impact of null is a feed that publishes none (Anthropic's Atom history).
  if ('impact' in facts && facts.impact === null && 'started_at' in facts) {
    rows.set('impact', {
      label: FACT_LABELS.impact!,
      value: EMPTY.notDisclosed,
      reason: 'The lab’s status feed states no impact for this incident.',
    })
  }

  const known = FACT_ORDER.flatMap((k) => (rows.has(k) ? [rows.get(k)!] : []))
  const rest = [...rows].filter(([k]) => !FACT_ORDER.includes(k)).map(([, row]) => row)
  return [...known, ...rest]
}

// ---- crawler listing ----------------------------------------------------------

/**
 * The thesis pages, in the shape `definePageMeta({ publicPage })` produces for
 * a static page. /theses/[id] is one pattern, not N URLs, so the route table
 * cannot list them; sitemap.xml and llms.txt append them from the registry.
 */
export const thesisPages = (
  theses: readonly Pick<ThesisDef, 'id' | 'company' | 'title'>[],
): PublicPage[] =>
  theses.map((t) => ({
    path: thesisPath(t.id),
    changefreq: 'daily',
    priority: '0.8',
    title: `${t.title ?? companyName(t.company)} thesis`,
    summary: `The ${t.title ?? companyName(t.company)} thesis: each claim, its kill condition, its current status, and the readings and verdicts behind it.`,
  }))

// ---- the index card -----------------------------------------------------------

/**
 * What /theses draws per thesis. The card never reads a claim's text, readings
 * or verdicts (they were 110 kB of that page's hydration payload); those are on
 * the thesis page.
 */
export type ThesisCardView = Pick<
  ThesisView,
  'id' | 'title' | 'ticker' | 'statement' | 'stance' | 'position' | 'opened' | 'horizon'
> & {
  claims: { status: ClaimStatus }[]
  /** Every dataset page a claim measures, once each, in claim order. */
  data: ClaimView['data']
}

export function thesisCardView(t: ThesisView): ThesisCardView {
  return {
    id: t.id,
    title: t.title,
    ticker: t.ticker,
    statement: t.statement,
    stance: t.stance,
    position: t.position,
    opened: t.opened,
    horizon: t.horizon,
    claims: t.claims.map((c) => ({ status: c.status })),
    data: [
      ...new Map(t.claims.flatMap((c) => c.data).map((l) => [l.to.split(/[?#]/)[0]!, l])).values(),
    ],
  }
}
