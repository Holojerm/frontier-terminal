// The front page's figures: one per dataset under the nav's groups (layers/terminal/app/utils/
// site-nav.ts). Each function is a `useFetch` transform, so the page's hydration payload holds
// one small figure per dataset instead of its payload.

import { capexHeadline, capexQuarters } from '#layers/companies/shared/utils/exposure-summary'
import type { IncidentsData } from '#layers/reliability/shared/types/incidents'
import type { ReleasesData } from '#layers/models/shared/types/releases'

export interface FundamentalFigure {
  label: string
  value: string | null
  /** The change beside the value, its window named. */
  delta: string | null
  sub: string | null
  /** The page section that shows this figure in full. */
  to: string
  /** One source the figure was read from. */
  source: (Prov & { label?: string }) | null
  /** A figure summed over many sources credits them all: how many, and the newest read. */
  sources: SourceCount | null
  gap: Gap | null
  /** A short trend beside the value, oldest first; empty for none. */
  spark: (number | null)[]
}

/** '9 price pages', with the newest read among them and where they are listed. */
export interface SourceCount {
  count: number
  /** Singular and plural: ['price page', 'price pages']. */
  noun: readonly [string, string]
  /** The newest fetch among them. */
  newest: string
  /** Where the page lists them. */
  to: string
}

const figure = (
  f: Pick<FundamentalFigure, 'label' | 'to'> & Partial<FundamentalFigure>,
): FundamentalFigure => ({
  value: null,
  delta: null,
  sub: null,
  source: null,
  sources: null,
  gap: null,
  spark: [],
  ...f,
})

const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`

const share = (n: number) => percent(n * 100)
const range = (b: Bounds) =>
  share(b.low) === share(b.high) ? share(b.low) : `${share(b.low)}–${share(b.high)}`

/** Points a sparkline draws (Sparkline.vue holds 12 or fewer). */
const SPARK = 12

const DAY_MS = 86_400_000

const newest = <T extends Prov>(rows: readonly T[]): T | null =>
  rows.reduce<T | null>((a, r) => (!a || r.fetched_at > a.fetched_at ? r : a), null)

const prov = (p: Prov | null, label?: string): FundamentalFigure['source'] =>
  p ? { source_url: p.source_url, fetched_at: p.fetched_at, ...(label ? { label } : {}) } : null

/**
 * The distinct sources among `rows` (by URL, or by `key`), with the newest read; null for none.
 * `readAt` is when a row's page was last read: a price row's own fetched_at is when its price
 * last changed, so a price card would look stale by however long prices held.
 */
function sourceCount<T extends Prov>(
  rows: readonly T[],
  noun: SourceCount['noun'],
  to: string,
  key: (r: T) => string = (r) => r.source_url,
  readAt: (r: T) => string = (r) => r.fetched_at,
): SourceCount | null {
  if (!rows.length) return null
  const last = rows.map(readAt).reduce((a, b) => (b > a ? b : a))
  return { count: new Set(rows.map(key)).size, noun, newest: last, to }
}

/** The median press report against the filed revenue figure, cited to the newest filing scored. */
export function truthFigure(d: GroundTruthData): FundamentalFigure {
  const t = d.tally
  const base = { label: 'Press against filings', to: '/ground-truth#summary' }
  if (t.reports === 0 || t.median_abs_error_pct === null) {
    return figure({
      ...base,
      gap: {
        title: EMPTY.noneFiled,
        reason:
          'No report scored yet: no filing has printed a revenue figure the press reported first.',
      },
    })
  }
  const filed = d.resolutions[0]
  return figure({
    ...base,
    value: percent(t.median_abs_error_pct),
    sub: `Median error of ${plural(t.reports, 'report')} against ${plural(t.periods, 'filed figure')}`,
    source: filed ? prov(filed.filed, `${labName(filed.lab)} ${filed.filed.form}`) : null,
  })
}

/** How many listed companies a filing or a cited page ties to a tracked lab. */
export function listedFigure(d: ListedData): FundamentalFigure {
  const n = d.counts
  const base = { label: 'Listed companies', to: '/dependencies#listed' }
  if (n.companies === 0) {
    return figure({
      ...base,
      gap: { title: EMPTY.notReadable, reason: 'No listed company named yet.' },
    })
  }
  return figure({
    ...base,
    value: `${count(n.lab_tied)} of ${count(n.companies)}`,
    sub: 'Listed companies a filing or a cited page ties to a lab',
    sources: {
      count: n.companies,
      noun: ['company read', 'companies read'],
      newest: d.computed_at,
      to: '/dependencies#listed',
    },
  })
}

/** The H100 median rental price, cited to the newest provider page counted. */
export function gpuFigure(d: GpuPricesData): FundamentalFigure {
  const h100 = d.medians.find((m) => m.gpu === 'H100')
  const base = { label: 'H100 rental', to: '/compute#gpu' }
  if (!h100 || h100.median === null) {
    return figure({
      ...base,
      gap: { title: EMPTY.notReadable, reason: 'No H100 price at the last check.' },
    })
  }
  return figure({
    ...base,
    value: gpuHour(h100.median),
    sub: 'Median on-demand $ per GPU-hour',
    sources: sourceCount(h100.providers, ['provider page', 'provider pages'], '/compute#gpu'),
    spark: d.history.gpus.find((g) => g.gpu === 'H100')?.median.slice(-SPARK) ?? [],
  })
}

/**
 * The first utilization reading /compute shows: spot against on-demand once
 * enough providers print spot, then CoreWeave's billed share of its power,
 * then OpenRouter's average day against its busiest.
 */
export function utilizationFigure(d: UtilizationData): FundamentalFigure {
  const label = 'Utilization'
  const spot = d.spot.combined.find((c) => c.ratio !== null)
  if (spot?.ratio) {
    return figure({
      label,
      to: '/compute#spot',
      value: range(spot.ratio),
      sub: `${spot.gpu} spot as a share of on-demand, median of ${plural(spot.providers, 'provider')}`,
      source: prov(newest(d.spot.providers.filter((p) => p.gpu === spot.gpu))),
    })
  }
  const cw = d.coreweave
  if (cw?.floor) {
    return figure({
      label,
      to: '/compute#revenue-per-mw',
      value: range(cw.floor.share),
      sub: `CoreWeave’s ${cw.floor.quarter} revenue as a share of what its power bills at list price`,
      source: prov(newest(cw.sources)),
    })
  }
  const shape = d.demand_shape
  if (d.implied && shape) {
    return figure({
      label,
      to: '/compute#implied-load',
      value: share(shape.ratio),
      sub: `OpenRouter’s average day against its busiest, last ${plural(shape.days, 'day')}`,
      source: prov(shape.source),
    })
  }
  const most = Math.max(0, ...d.spot.combined.map((c) => c.providers))
  return figure({
    label,
    to: '/compute#spot',
    gap: {
      title: EMPTY.notReadable,
      reason: `Only ${most} of the ${d.spot.providers_needed} providers we need print a spot price.`,
    },
  })
}

/** The claim whose status changed last, cited to the reading or verdict behind it. */
export function thesisFigure(d: ThesesData): FundamentalFigure {
  const claims = d.theses.flatMap((t) => t.claims.map((c) => ({ t, c })))
  const last = claims.reduce<(typeof claims)[number] | null>(
    (a, x) => (x.c.status_since && (!a || x.c.status_since > a.c.status_since!) ? x : a),
    null,
  )
  const base = { label: 'Newest thesis change', to: '/theses' }
  if (!last)
    return figure({
      ...base,
      gap: { title: EMPTY.notReadable, reason: 'No claim has a status yet.' },
    })
  const { t, c } = last
  return figure({
    ...base,
    to: `${thesisPath(t.id)}#claim-${c.n}`,
    value: STATUS_META[c.status].label,
    sub: `${t.title} thesis, claim ${c.n}, since ${dayStamp(c.status_since!)}`,
    source: prov(c.verdicts[0] ?? c.latest),
  })
}

/** Counts per week for the SPARK weeks up to `to`, oldest first. */
function weekly(instants: readonly string[], to: string): number[] {
  const end = Date.parse(to)
  const weeks = Array.from({ length: SPARK }, () => 0)
  for (const at of instants) {
    const back = Math.floor((end - Date.parse(at)) / (7 * DAY_MS))
    if (back >= 0 && back < SPARK) weeks[SPARK - 1 - back]! += 1
  }
  return weeks
}

// ── The labs ────────────────────────────────────────────────────────────────

/** How many SKUs carry a list price, cited to the newest price page read. */
export function pricesFigure(d: PricesData): FundamentalFigure {
  const base = { label: 'Priced SKUs', to: '/prices' }
  if (d.counts.priced === 0)
    return figure({ ...base, gap: { title: EMPTY.notReadable, reason: 'No price read yet.' } })
  return figure({
    ...base,
    value: count(d.counts.priced),
    sub: `${count(d.counts.removed)} more since delisted`,
    // A lab's prices can span several pages (one per Google model), so count labs.
    sources: sourceCount(
      d.rows.filter((r) => !r.removed),
      ['lab’s price pages', 'labs’ price pages'],
      '/prices#catalog',
      (r) => r.provider,
      (r) => priceCitation(r).fetched_at,
    ),
  })
}

/** The lab with the largest share of OpenRouter tokens, with its daily share as the trend. */
export function demandFigure(d: RankingsData): FundamentalFigure {
  const base = { label: 'Largest lab share of OpenRouter tokens, 7 days', to: '/rankings' }
  // OpenRouter's vendorless `other` row is not a lab.
  const top = d.shares.reduce<ProviderShare | null>(
    (a, s) => (isLab(s.provider) && s.share !== null && (!a || s.share > a.share!) ? s : a),
    null,
  )
  if (!top || top.share === null) {
    return figure({ ...base, gap: { title: EMPTY.notReadable, reason: 'No token share yet.' } })
  }
  return figure({
    ...base,
    value: share(top.share),
    delta: top.delta_pp === null ? null : `${ppLabel(top.delta_pp)} on the week before`,
    sub: top.display,
    source: prov(d.provenance),
    // A day the lab has no row is a day below OpenRouter's cut: unmeasured, so a break in
    // the line and never a zero.
    spark: d.series.slice(-SPARK).map((day) => {
      const tokens = day.tokens[top.provider]
      return day.total > 0 && tokens !== undefined && !belowCut(top.provider, tokens)
        ? tokens / day.total
        : null
    }),
  })
}

/**
 * A figure whose sources are the price pages, given the newest read of them that the prices
 * card found: a release row's fetched_at is when the model was first seen, not the last read.
 */
export function withPriceRead(
  f: FundamentalFigure | null | undefined,
  prices: FundamentalFigure | null | undefined,
): FundamentalFigure | null | undefined {
  const read = prices?.sources?.newest
  if (!f?.sources || !read) return f
  return { ...f, sources: { ...f.sources, newest: read } }
}

/**
 * The models /releases lists (a model's tiers fold into one), since tracking began, the newest
 * named, with a weekly count of first listings as the trend. Its read time comes from the prices
 * card (withPriceRead).
 */
export function releasesFigure(d: ReleasesData): FundamentalFigure {
  const base = { label: 'New models', to: '/releases' }
  const models = releaseModels(d.rows, [], dayStamp)
  const latest = d.rows[0]
  if (!latest || !d.as_of || models.length === 0) {
    return figure({
      ...base,
      gap: { title: EMPTY.notReadable, reason: 'No new model since tracking began.' },
    })
  }
  return figure({
    ...base,
    value: count(models.length),
    sub: `${d.log_from ? `First listed since ${dayStamp(d.log_from)}. ` : ''}Newest: ${labName(latest.provider)} ${latest.model_slug}, ${dayStamp(latest.first_seen_at.slice(0, 10))}`,
    sources: sourceCount(
      d.rows,
      ['lab’s price pages', 'labs’ price pages'],
      '/releases#listings',
      (r) => r.provider,
    ),
    spark: weekly(
      d.rows.map((r) => r.first_seen_at),
      d.as_of,
    ),
  })
}

/**
 * The newest revenue a lab filed for itself. A parent's figure is the parent's (all of
 * SpaceX, Google Cloud), so it never stands in for a lab's here; /revenue shows it labelled.
 */
export function revenueFigure(d: RevenueData): FundamentalFigure {
  const base = { label: 'Newest revenue a lab filed itself', to: '/revenue' }
  const filed = d.providers
    .filter((p) => p.disclosure === 'issuer' && p.periods[0])
    .map((p) => ({ p, period: p.periods[0]! }))
    .sort((a, b) => b.period.filed.localeCompare(a.period.filed))[0]
  if (!filed) {
    const parents = d.providers.filter((p) => p.disclosure === 'parent').length
    return figure({
      ...base,
      gap: {
        title: EMPTY.noneFiled,
        reason: `No lab files revenue for itself yet. ${plural(parents, 'lab')} report inside a public parent.`,
      },
    })
  }
  const { p, period } = filed
  return figure({
    ...base,
    value: compactUsd(period.val),
    sub: `${p.display}, the ${periodLabel(period.days)} to ${dayStamp(period.end)}`,
    source: prov(period, `${p.display} ${period.form}`),
  })
}

/** Open roles across the labs' boards, the last SPARK days that every board covers as the trend. */
export function hiringFigure(d: HiringHistoryData): FundamentalFigure {
  const base = { label: 'Open roles at the labs', to: '/hiring' }
  const boards = d.providers.filter((p) => p.feed === 'ok' && p.total.length > 0)
  if (boards.length === 0)
    return figure({ ...base, gap: { title: EMPTY.notReadable, reason: 'No job board read yet.' } })
  const byDay = new Map<string, { sum: number; n: number }>()
  for (const p of boards) {
    p.dates.forEach((date, i) => {
      const day = byDay.get(date) ?? { sum: 0, n: 0 }
      byDay.set(date, { sum: day.sum + p.total[i]!, n: day.n + 1 })
    })
  }
  const covered = [...byDay.entries()]
    .filter(([, v]) => v.n === boards.length)
    .sort(([a], [b]) => a.localeCompare(b))
  const now = boards.reduce((n, p) => n + p.total.at(-1)!, 0)
  const compared = boards.flatMap((p) => (p.compare ? [p.compare] : []))
  const change = compared.reduce((n, c) => n + c.total_now - c.total_then, 0)
  const days = Math.max(0, ...compared.map((c) => c.days))
  // A board read for less than the window (xAI's, since its move) says so beside the total.
  const short = compared.filter((c) => c.days < days).length
  return figure({
    ...base,
    value: count(now),
    delta: compared.length
      ? `${signed(change)} in ${days}d${short ? `, ${plural(short, 'board')} over a shorter span` : ''}`
      : null,
    sub: null,
    sources: sourceCount(
      boards.flatMap((p) => p.sources.map((s) => ({ ...s, lab: p.provider }))),
      ['lab’s job boards', 'labs’ job boards'],
      '/hiring',
      (s) => s.lab,
    ),
    spark: covered.slice(-SPARK).map(([, v]) => v.sum),
  })
}

/** Status-page incidents in the window against the window before, with a weekly count as the trend. */
export function incidentsFigure(d: IncidentsData): FundamentalFigure {
  const base = { label: `Status-page incidents, last ${d.window_days} days`, to: '/incidents' }
  const feeds = d.providers.filter((p) => p.feed === 'ok')
  if (feeds.length === 0)
    return figure({
      ...base,
      gap: { title: EMPTY.notReadable, reason: 'No status page read yet.' },
    })
  const last = feeds.reduce((n, p) => n + p.last_window, 0)
  const prior = feeds.reduce((n, p) => n + p.prior_window, 0)
  const open = feeds.reduce((n, p) => n + p.open.length, 0)
  return figure({
    ...base,
    value: count(last),
    delta: `${count(prior)} the ${d.window_days} days before`,
    sub: `${count(open)} open now`,
    sources: sourceCount(
      feeds.flatMap((p) => p.sources),
      ['status page', 'status pages'],
      '/incidents',
    ),
    spark: weekly(
      d.incidents.map((i) => i.started_at),
      d.window_to,
    ),
  })
}

/** Misalignment reports the labs publish about their own models. */
export function disclosuresFigure(d: DisclosuresData): FundamentalFigure {
  const base = { label: 'Misalignment reports', to: '/disclosures' }
  const feeds = d.providers.filter((p) => p.feed === 'ok')
  const reports = feeds.reduce((n, p) => n + p.reports, 0)
  if (reports === 0)
    return figure({ ...base, gap: { title: EMPTY.notReadable, reason: 'No report listed yet.' } })
  const latest = d.entries.reduce<DisclosureView | null>(
    (a, e) => (!a || e.listed_on > a.listed_on ? e : a),
    null,
  )
  return figure({
    ...base,
    value: count(reports),
    sub: latest ? `Newest: ${labName(latest.provider)}, ${dayStamp(latest.listed_on)}` : null,
    sources: sourceCount(
      feeds.flatMap((p) => p.sources),
      ['lab index', 'lab indexes'],
      '/disclosures',
    ),
  })
}

// ── Companies ───────────────────────────────────────────────────────────────

/**
 * Capex across the five hyperscalers for the newest quarter all of them have filed, by the
 * rule /exposure uses (capexHeadline): Oracle's quarter to Aug 31 counts with the rest's to Sep 30.
 */
export function exposureFigure(d: ExposureData): FundamentalFigure {
  const base = { label: 'Hyperscaler capex, newest quarter', to: '/exposure#capex' }
  const head = capexHeadline(d.series)
  if (!head)
    return figure({ ...base, gap: { title: EMPTY.noneFiled, reason: 'No capex filed yet.' } })
  const { quarter } = head
  const odd = quarter.filers.filter((f) => f.point.end !== quarter.end)
  return figure({
    ...base,
    value: compactUsd(quarter.value),
    delta: head.change === null ? null : `${signedPercent(head.change * 100)} on a year before`,
    sub: `${andList(quarter.filers.map((f) => f.filer))}, the quarter to ${dayStamp(quarter.end)}${odd
      .map((f) => ` (${f.filer}’s to ${dayStamp(f.point.end)})`)
      .join('')}`,
    sources: sourceCount(
      quarter.filers.map((f) => f.point),
      ['filing', 'filings'],
      '/exposure#capex',
    ),
    spark: capexQuarters(d.series)
      .slice(-SPARK)
      .map((q) => q.value),
  })
}

/** The newest new-issue spread any tracked company priced, cited to its term sheet. */
export function creditFigure(d: CreditData): FundamentalFigure {
  const base = { label: 'Newest new-issue spread', to: '/credit' }
  const priced = d.issuers
    .flatMap((i) => {
      const deal = i.deals.find((x) => x.offering_id === i.latest_priced)
      return deal ? [{ i, deal }] : []
    })
    .sort((a, b) => b.deal.trade_date.localeCompare(a.deal.trade_date))[0]
  if (!priced)
    return figure({
      ...base,
      gap: { title: EMPTY.notReadable, reason: 'No deal priced against Treasuries yet.' },
    })
  const { i, deal } = priced
  const tenor = deal.spread_5y !== null ? 5 : 10
  const spread = deal.spread_5y ?? deal.spread_10y!
  const change = tenor === 5 ? i.change_5y : i.change_10y
  return figure({
    ...base,
    value: `${count(spread)} bp`,
    delta: change === null ? null : `${signed(change)} bp on its deal before`,
    sub: `${i.name}, ${tenor}-year over Treasuries, priced ${dayStamp(deal.trade_date)}`,
    source: prov(deal, `${i.name} ${deal.form}`),
  })
}

// ── Infrastructure ──────────────────────────────────────────────────────────

/** TSMC's newest monthly revenue against a year before, with the last SPARK months as the trend. */
export function printsFigure(d: PrintsData): FundamentalFigure {
  const base = { label: 'TSMC monthly revenue', to: '/hardware' }
  const tsmc = d.series.find((s) => s.entity.id === 'tsmc' && s.series === s.entity.series)
  const latest = tsmc?.points[0]
  if (!tsmc || !latest)
    return figure({ ...base, gap: { title: EMPTY.notDisclosed, reason: 'No month printed yet.' } })
  return figure({
    ...base,
    value: `NT$${trimmed(latest.value / 1e9)}B`,
    delta: latest.yoy_pct === null ? null : `${signedPercent(latest.yoy_pct)} on a year before`,
    sub: monthYear(`${latest.period}-01`),
    source: { source_url: latest.source_url, fetched_at: latest.first_seen_at },
    spark: tsmc.points
      .slice(0, SPARK)
      .map((p) => p.value)
      .reverse(),
  })
}

/** The data-center power Epoch AI estimates for the sites it tracks. */
export function powerFigure(d: DataCentersData): FundamentalFigure {
  const base = { label: 'Data-center power tracked', to: '/power' }
  if (d.sites === 0)
    return figure({ ...base, gap: { title: EMPTY.notReadable, reason: 'No site read yet.' } })
  return figure({
    ...base,
    value: `${trimmed(d.total_mw / 1000)} GW`,
    sub: `${count(d.sites)} sites, Epoch AI’s estimates`,
    source: prov(d.source),
  })
}

// ── Headline ────────────────────────────────────────────────────────────────

/** How much the terminal has read: the store's own table counts. */
export function depthFigures(d: OverviewData): FundamentalFigure[] {
  const t = d.totals
  return [
    figure({
      label: 'Sources read',
      to: '/data?tab=sources#coverage',
      value: count(d.movement.sources_total),
      sub: 'Price pages, job boards, status pages, filings, feeds',
    }),
    figure({
      label: 'Snapshots kept',
      to: '/data?tab=sources#coverage',
      value: count(t.snapshots),
      sub: 'Each fetch, with its raw bytes',
    }),
    figure({
      label: 'Changes recorded',
      to: '/alerts',
      value: count(t.changes),
      sub: 'Every difference between two snapshots',
    }),
    figure({
      label: 'Alerts',
      to: '/alerts',
      value: count(d.alert_count),
      sub: `Changes rated notable or critical, and ${count(d.info_count)} minor`,
    }),
  ]
}
