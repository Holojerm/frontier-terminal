// One lab on one printed page. Built from the lab page's payloads through summarizeLab, so
// the sheet and the lab page cannot disagree.
//
// A printed page has no tooltips or popovers, so every gap carries its reason as text and
// every citation is a numbered footnote with the URL spelled out.

import { EMPTY, type Gap, type Measured } from '#layers/core/shared/utils/empty-states'
import { overtaken } from '#layers/companies/shared/utils/terminal-exposure'
import { SITE_STYLE } from '#layers/core/shared/utils/terminal-format'

/** How many alerts the sheet lists: enough to show what moved, few enough to fit the page. */
export const SHEET_ALERTS = 5
/** How many revenue periods: the newest filing usually reports a quarter and its year to date. */
export const SHEET_PERIODS = 4
/** Reported rounds the sheet prints: the newest. */
export const SHEET_ROUNDS = 4
/** Catalog rows the sheet prints for a lab whose page names no price class. */
export const SHEET_CATALOG = 4

/**
 * A block with nothing to print, titled freely ("No new SKU since Sep 22, 2026"). A figure's
 * absence is a `Gap`, one of the four labels.
 */
export interface SheetGap {
  title: string
  reason: string | null
}

export interface SheetSource {
  n: number
  label: string
  url: string
  fetched_at: string
}

export interface SheetPrice {
  class: ModelClassId
  label: string
  model: string | null
  /** Null on a gap row, and for a side the page prices no model of the class on. */
  input: Measured | null
  output: Measured | null
  /** The newest change on the row, as a reader says it. */
  change: string
  gap: Gap | null
  ref: number | null
}

/** A SKU from the lab's catalog, printed when no class has a price. */
export interface SheetCatalogRow {
  key: string
  model: string
  input: Measured | null
  output: Measured | null
  ref: number
}

export interface SheetLine {
  key: string
  label: string
  period: string
  value: string
  ref: number
}

interface SheetFigureBase {
  label: string
  /** The change beside the value, its sign always visible. */
  delta: string | null
  lines: string[]
  ref: number | null
  /** Further footnotes, for a figure that rests on more than one read (implied spend). */
  refs?: number[]
}

/** One figure on the sheet: its value, or which gap applies (never neither). */
export type SheetFigure = SheetFigureBase & Measured

/** A figure with no value: the label, and the gap its dataset's resolver returned. */
export const gapFigure = (label: string, gap: Gap): SheetFigure => ({
  label,
  value: null,
  delta: null,
  lines: [],
  gap,
  ref: null,
})

export interface SheetListed {
  ticker: string
  company: string
  /** What the company is: a cloud, a chip maker, a utility. */
  group: string
  /** What each table that names it says ties it to a lab. */
  ties: string
}

/** One filed revenue figure and the press reports scored against it. */
export interface SheetTruthLine {
  key: string
  period: string
  filed: string
  reports: number
  median: string
  /** The median report against the filed figure, its sign always visible. */
  error: string
  ref: number
}

/** One funding round the press reported: two or more headlines of about one size. */
export interface SheetRound {
  key: string
  date: string
  amount: string
  valuation: string | null
  reports: number
  ref: number
  /** The check against the lab's filed sale (Confirmed, −0.7%), or None filed. */
  filing: string
  /** The filing's footnote, or null when none states a sale near it. */
  filingRef: number | null
}

export interface SheetAlert {
  id: string
  date: string
  severity: AlertSeverity
  headline: string
  ref: number
}

export interface TearSheet {
  lab: LabId
  display: string
  prices: SheetPrice[]
  /** The lab's dearest chat SKUs, when no price class has a price; else empty. */
  catalog: SheetCatalogRow[]
  /** The vendor's tier the matrix reads, stated once. */
  tierNote: string | null
  revenue: { scope: string | null; lines: SheetLine[]; gap: Gap | null }
  exposure: { lines: SheetLine[]; gaps: SheetGap[] }
  /** Press reports against the filings: the tallies as sentences, then one line per filed figure. */
  truth: { summary: string[]; lines: SheetTruthLine[]; gap: SheetGap | null }
  /** The lab's funding rounds as the press reported them, newest first, at most SHEET_ROUNDS. */
  rounds: SheetRound[]
  /** The ties are the site's own reading of filings and cited pages, so one ref points at that table. */
  listed: { rows: SheetListed[]; ref: number | null; gap: Gap | null }
  /** Open roles at the listed companies tied to the lab (tear-sheet-listed.ts). */
  boards: SheetListedPanels['boards']
  /** Their earnings-call guidance against later filings. */
  calls: SheetListedPanels['calls']
  /** New SKUs, newest first (tear-sheet-panels.ts). */
  releases: SheetPanels['releases']
  demand: SheetFigure
  /** Implied spend share, read beside the OpenRouter share. */
  spend: SheetFigure
  hiring: SheetFigure
  incidents: SheetFigure
  probes: SheetFigure
  disclosures: SheetFigure
  capability: SheetFigure
  tokens: SheetFigure
  /** Ramp adoption and coding-agent PRs, read beside the OpenRouter share. */
  adoption: SheetFigure[]
  downloads: SheetRecipes['downloads']
  pay: SheetRecipes['pay']
  power: SheetFigure
  limits: SheetRecipes['limits']
  alerts: SheetAlert[]
  thesis: {
    path: string
    title: string
    stance: string
    claims: number
    statuses: string
  } | null
  /** Upstream attribution a source requires (OpenRouter's CC BY string), verbatim. */
  citations: string[]
  /** The caveat of each recipe dataset the sheet prints. */
  caveats: SheetCaveat[]
  sources: SheetSource[]
}

export interface TearSheetInputs
  extends Omit<LabInputs, 'spend'>, RecipeInputs, PanelInputs, ListedPanelInputs {
  /**
   * `matrix` by class; `tier_note` is printed under the price table. `rows`, the lab's
   * catalog, prices the sheet when no class has a price (SHEET_CATALOG).
   */
  prices?: (Pick<PricesData, 'matrix'> & Partial<Pick<PricesData, 'rows'>>) | null
  /** `window_days` names the incident window on the sheet. */
  incidents?: Pick<IncidentsData, 'providers' | 'window_days'> | null
  exposure?: Pick<ExposureData, 'series' | 'gaps' | 'filers'> | null
  theses?: Pick<ThesesData, 'theses'> | null
  /** /api/ground-truth?lab=, slimmed by truthInput. */
  truth?: SheetTruthInput | null
  /** /api/reported, narrowed to the lab's rounds. */
  rounds?: readonly ReportedRound[] | null
  /** /api/listed?lab=. */
  listed?: Pick<ListedData, 'companies' | 'computed_at'> | null
  /** The site's origin, so a citation of one of its own tables prints in full. */
  siteUrl?: string
}

/** What the sheet reads from /api/ground-truth?lab=: the tallies, and each filed figure with its report count. */
export interface SheetTruthInput {
  tolerance_pct: number
  tally: GroundTruthTally
  deals: GroundTruthDealTally
  /** Reports of a figure no filing we read can score yet. */
  waiting: number
  resolutions: (Omit<GroundTruthResolution, 'reports'> & { reports: number })[]
}

/** The useFetch transform: the newest SHEET_PERIODS filed figures, with counts in place of the report lists. */
export function truthInput(d: GroundTruthData): SheetTruthInput {
  return {
    tolerance_pct: d.tolerance_pct,
    tally: d.tally,
    deals: d.deals.tally,
    waiting: waitingReports(d.waiting),
    resolutions: d.resolutions
      .slice(0, SHEET_PERIODS)
      .map((r) => ({ ...r, reports: r.reports.length })),
  }
}

/**
 * A URL short enough for a printed footnote: no scheme, no `www.`, no query,
 * and a long path cut to its host and last segment.
 * 'sec.gov/…/msft-20260930_htm.xml'.
 */
export function shortUrl(url: string, max = 56): string {
  const clip = (s: string) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return clip(url)
  }
  const host = u.host.replace(/^www\./, '')
  const path = u.pathname.replace(/\/+$/, '')
  if (host.length + path.length <= max) return `${host}${path}`
  // gap-check-ignore: a URL's last path segment, not a figure.
  const last = path.split('/').filter(Boolean).at(-1) ?? ''
  return clip(`${host}/…/${last}`)
}

const day = (iso: string) => dayStamp(iso)

/** The newest change on a price row: 'Listed Sep 22, 2026', 'In $3.00 → $2.00 (−33.3%) on Oct 7, 2026'. */
export function priceChangeLabel(delta: PriceDeltaView | null): string {
  if (delta === null) return 'None on record'
  const on = day(delta.detected_at)
  if (delta.change_type === 'added') return `Listed ${on}`
  if (delta.change_type === 'removed') return `Delisted ${on}`
  const moves = priceMoves(delta).map(moveText)
  if (moves.length === 0) return `Edited ${on}, ${SAME_PRICE}`
  const text = moves.join(', ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} on ${on}`
}

/** One exposure value as filed: dollars, a percentage, or a share count. */
export function exposureValue(series: Pick<ExposureSeries, 'unit'>, v: number): string {
  if (series.unit === 'USD') return compactUsd(v)
  if (series.unit === 'pure') return `${Math.round(v * 1000) / 10}%`
  return `${count(v)}${series.unit === 'shares' ? ' shares' : ''}`
}

/** The span an exposure value covers: a balance date, a quarter, or a longer flow. */
export function exposurePeriod(p: Pick<ExposurePoint, 'months' | 'end'>): string {
  if (p.months === null) return `at ${day(p.end)}`
  return p.months === 3 ? `quarter to ${day(p.end)}` : `${p.months} months to ${day(p.end)}`
}

/** Whose revenue the lines are, when it isn't the lab's own filing. */
function revenueScopeLine(view: RevenueProviderView | null): string | null {
  const f = view?.filer
  if (!f || view?.disclosure !== 'parent') return null
  const parent = f.entity_name ?? f.ticker ?? 'the parent'
  const ticker = f.ticker && f.entity_name ? ` (${f.ticker})` : ''
  return f.segment_label
    ? `${f.segment_label} segment, as ${parent}${ticker} reports it. It’s the parent’s figure.`
    : `All of ${parent}${ticker}, the parent. It’s the parent’s figure.`
}

const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`

/** The tallies as sentences a printed page can carry. */
function truthSummary(t: SheetTruthInput, display: string): string[] {
  const r = t.tally
  const lines =
    r.reports > 0 && r.median_abs_error_pct !== null
      ? [
          `${plural(r.reports, 'press report')} stated ${display}’s revenue for a named period before a filing printed it, across ${plural(r.periods, 'filed figure')}.`,
          `The median report was ${percent(r.median_abs_error_pct)} off${
            r.median_lead_days === null
              ? '.'
              : `, and the first report came a median ${plural(r.median_lead_days, 'day')} before the filing.`
          }`,
        ]
      : ['No filing has printed a revenue figure the press reported first.']
  if (r.missed) {
    lines.push(
      `${plural(r.missed, 'report')} named a period and missed by more than ${t.tolerance_pct}%.`,
    )
  }
  if (r.near) {
    lines.push(
      `${plural(r.near, 'report')} named no period and came within ${t.tolerance_pct}% of a later figure. They aren’t scored.`,
    )
  }
  if (t.deals.reports) lines.push(dealTallyText(t.deals, t.tolerance_pct))
  if (t.waiting) lines.push(waitingText(t.waiting))
  return lines
}

/** Every figure on the sheet, with its footnote numbers resolved against one source list. */
export function buildTearSheet(
  lab: LabId,
  input: TearSheetInputs,
  style: StampStyle = SITE_STYLE,
): TearSheet {
  // The sheet's spend payload is slimmed for print; the panels read it, not the summary.
  const s = summarizeLab(lab, { ...input, spend: null })

  const sources: SheetSource[] = []
  const byUrl = new Map<string, SheetSource>()
  const cite = (prov: Prov, label: string): number => {
    const seen = byUrl.get(prov.source_url)
    if (seen) {
      if (prov.fetched_at > seen.fetched_at) seen.fetched_at = prov.fetched_at
      return seen.n
    }
    const src = {
      n: sources.length + 1,
      label,
      url: prov.source_url,
      fetched_at: prov.fetched_at,
    }
    sources.push(src)
    byUrl.set(src.url, src)
    return src.n
  }

  const matrix = input.prices?.matrix ?? null
  const prices: SheetPrice[] = (matrix?.classes ?? []).map((c) => {
    const cell = matrix!.cells.find((x) => x.provider === lab && x.class === c.id) ?? null
    const row = cell?.row ?? null
    const gap = priceCellGap(cell)
    if (gap) {
      return {
        class: c.id,
        label: c.label,
        model: row?.model_slug ?? null,
        input: null,
        output: null,
        change: '',
        gap,
        ref: row ? cite(priceCitation(row), `${s.display} pricing`) : null,
      }
    }
    // priceCellGap returns null exactly when the cell has a priced row.
    return {
      class: c.id,
      label: c.label,
      model: row!.model_slug,
      input: priceCells(row!).input,
      output: priceCells(row!).output,
      change: priceChangeLabel(row!.delta),
      gap: null,
      ref: cite(priceCitation(row!), `${s.display} pricing`),
    }
  })

  const catalog: SheetCatalogRow[] = prices.some((p) => p.gap === null)
    ? []
    : labCatalogOrder(
        (input.prices?.rows ?? []).filter(
          (r) => r.provider === lab && !r.removed && r.output_per_mtok !== null,
        ),
      )
        .slice(0, SHEET_CATALOG)
        .map((r) => ({
          key: r.entity_key,
          model: r.model_slug,
          input: priceCells(r).input,
          output: priceCells(r).output,
          ref: cite(priceCitation(r), `${s.display} pricing`),
        }))

  const rv = s.revenue.view
  const revenueLines: SheetLine[] = (rv?.periods ?? []).slice(0, SHEET_PERIODS).map((p) => ({
    key: p.entity_key,
    label: `${p.form} filed ${day(p.filed)}`,
    period: `${periodLabel(p.days)} to ${day(p.end)}${p.unaudited ? ', unaudited' : ''}`,
    value: compactUsd(p.val),
    ref: cite(p, `${p.form} filed ${day(p.filed)}`),
  }))
  // The resolver the readout, compare and /revenue call, so all four state one gap.
  const revenueMissing = revenueGap(rv)

  const exposure = input.exposure ?? null
  const exposureSeries = exposure?.series ?? []
  const exposureLines: SheetLine[] = exposureSeries
    .filter((x) => x.group === lab && x.points.length > 0 && !overtaken(x, exposureSeries))
    .map((x) => {
      const p = x.points.at(-1)!
      return {
        key: x.id,
        label: `${x.filer}: ${x.label}`,
        period: exposurePeriod(p),
        value: exposureValue(x, p.value),
        ref: cite(p, `${x.ticker} ${p.form} filed ${day(p.filed)}`),
      }
    })
  const exposureGaps: SheetGap[] = (exposure?.gaps ?? [])
    .filter((g) => g.group === lab)
    .map((g) => ({ title: g.title, reason: g.reason }))

  const ti = input.truth ?? null
  const truthLines: SheetTruthLine[] = (ti?.resolutions ?? []).map((r) => ({
    key: `${r.filed.start}:${r.filed.end}`,
    period: r.filed.label,
    filed: preciseUsd(r.filed.val),
    reports: r.reports,
    median: preciseUsd(r.median),
    error: signedPercent(r.error_pct),
    ref: cite(r.filed, `${r.filed.form} filed ${day(r.filed.first_filed)}`),
  }))
  const stored = ti
    ? ti.tally.reports +
      ti.tally.near +
      ti.tally.open +
      ti.tally.mismatched +
      ti.deals.reports +
      ti.waiting
    : 0
  const truth = {
    summary: ti && stored ? truthSummary(ti, s.display) : [],
    lines: truthLines,
    gap: stored
      ? null
      : {
          title: EMPTY.notDisclosed,
          reason: `We haven’t stored a press report that states ${s.display}’s revenue or a deal’s size.`,
        },
  }

  // In its own currency: a round in euros keeps the euro sign.
  const roundMoney = (amount: number, currency: ReportedRound['currency']) =>
    currency === 'EUR' ? compactUsd(amount).replace('$', '€') : compactUsd(amount)
  const rounds: SheetRound[] = (input.rounds ?? [])
    .filter((r) => r.lab === lab)
    .slice(0, SHEET_ROUNDS)
    .map((r) => ({
      key: `${r.currency}|${r.first_reported}`,
      date: day(r.first_reported),
      amount: roundMoney(r.amount, r.currency),
      valuation: r.valuation === null ? null : roundMoney(r.valuation, r.currency),
      reports: r.reports,
      ref: cite(r.first, `${r.first.outlet}, ${day(r.first.published_at)}`),
      filing: r.filed
        ? r.filed.state === 'restated'
          ? 'Already filed'
          : `${r.filed.state === 'confirmed' ? 'Confirmed' : 'Differs'}, ${signedPercent(r.filed.error_pct)}`
        : EMPTY.noneFiled,
      filingRef: r.filed ? cite(r.filed, `${r.filed.form}, filed ${day(r.filed.filed)}`) : null,
    }))

  const companies = input.listed?.companies ?? []
  const listed = {
    rows: companies.map((c) => ({
      ticker: c.ticker,
      company: c.company,
      group: listedGroup(c),
      ties: c.ties.map((t) => listedTieText(t, c)).join(' '),
    })),
    ref:
      companies.length && input.listed
        ? cite(
            {
              // gap-check-ignore: the site's origin; without one the link is relative.
              source_url: `${input.siteUrl ?? ''}/dependencies#listed`,
              fetched_at: input.listed.computed_at,
            },
            'Listed companies table, which links each filing and page',
          )
        : null,
    gap: listedGap(input.listed ? companies.length : null, s.display),
  }

  const citations: string[] = []
  const d = s.demand
  const rankings = input.rankings ?? null
  const window = rankings?.meta.coverage.window ?? null
  const prior = rankings?.meta.coverage.prior_window ?? null
  const DEMAND_LABEL = 'OpenRouter share of all tokens'
  const demandMissing = demandGap(d)
  const demand: SheetFigure = demandMissing
    ? gapFigure(DEMAND_LABEL, demandMissing)
    : {
        label: DEMAND_LABEL,
        value: sharePct(d!.share!),
        // The prior window can be shorter than seven days while the feed is
        // young, so the delta names the span it was taken against.
        delta:
          d!.delta_pp === null || !prior
            ? null
            : `${ppLabel(d!.delta_pp)} vs ${day(prior.from)} to ${day(prior.to)}`,
        lines: [
          `Every provider’s tokens counted, ${window ? `${day(window.from)} to ${day(window.to)}` : 'last 7 days'}.`,
        ],
        gap: null,
        ref: rankings?.provenance ? cite(rankings.provenance, 'OpenRouter rankings') : null,
      }
  if (demand.ref !== null && rankings?.meta.citation) citations.push(rankings.meta.citation)

  const h = s.hiring
  const hiringSource = h.view?.sources[0] ?? null
  const cluster = h.cluster
  // The department whose count moved most since the comparison instant, if any moved.
  let mover: { department: string; d: number } | null = null
  for (const r of h.view?.compare?.departments ?? []) {
    const d = r.now - r.then
    if (d !== 0 && (mover === null || Math.abs(d) > Math.abs(mover.d)))
      mover = { department: r.department, d }
  }
  const hiring: SheetFigure =
    h.now !== null
      ? {
          label: 'Open roles',
          value: count(h.now),
          delta:
            h.delta === null
              ? null
              : hiringChangeLabel({ ...h, delta: h.delta, days: h.days! }, 'long'),
          lines: [
            ...(cluster
              ? [
                  `${cluster.label}: ${clusterCount(cluster)}${
                    cluster.departments.length === 0
                      ? `. ${CLUSTER_UNLABELED_GAP.reason}`
                      : cluster.then === null
                        ? ', no earlier count.'
                        : `, ${hiringChangeLabel({ delta: cluster.now - cluster.then, days: h.days!, since: h.since }, 'long')}.`
                  }`,
                ]
              : []),
            ...(mover ? [`Moved most: ${mover.department}, ${signed(mover.d)}.`] : []),
            // The source audit's blend mark (xAI's roles sit on SpaceX's board).
            ...(h.view?.caveat ? [h.view.caveat] : []),
          ],
          gap: null,
          ref: hiringSource ? cite(hiringSource, hiringSource.label) : null,
        }
      : gapFigure('Open roles', feedFigureGap('hiring', h.view))

  const i = s.incidents
  const incidentSource = i?.sources[0] ?? null
  const days = input.incidents?.window_days ?? 30
  const incidents: SheetFigure =
    i?.feed === 'ok'
      ? {
          label: `Incidents, ${days} days`,
          value: String(i.last_window),
          delta: `${i.prior_window} in the ${days} days before`,
          lines: [
            i.open.length ? `${i.open.length} open now.` : 'None open now.',
            ...(i.window_to
              ? [`Counted to ${absoluteStamp(i.window_to, style)}, our last read of the feed.`]
              : []),
          ],
          gap: null,
          ref: incidentSource ? cite(incidentSource, incidentSource.label) : null,
        }
      : gapFigure(`Incidents, ${days} days`, feedFigureGap('incidents', i))

  const recipes = buildRecipeSections(lab, s.display, input, cite)
  citations.push(...recipes.citations)
  const panels = buildLabPanels(lab, s.display, input, cite)
  const around = buildListedPanels(s.display, input, cite)

  const alerts: SheetAlert[] = s.alerts
    .filter((a) => a.severity !== 'info')
    .slice(0, SHEET_ALERTS)
    .map((a) => ({
      id: a.id,
      date: day(a.created_at),
      severity: a.severity,
      headline: a.headline,
      ref: cite(a, `Read for the ${day(a.created_at)} alert`),
    }))

  const t = input.theses?.theses.find((x) => x.company === lab) ?? null
  const thesis = t
    ? {
        path: thesisPath(t.id),
        title: t.title,
        stance: t.stance === 'bullish' ? 'Bullish' : 'Bearish',
        claims: t.claims.length,
        statuses: statusCounts(t.claims)
          .map((c) => `${c.n} ${STATUS_META[c.status].label.toLowerCase()}`)
          .join(', '),
      }
    : null

  return {
    lab,
    display: s.display,
    prices,
    catalog,
    tierNote: matrix?.tier_note ?? null,
    revenue: { scope: revenueScopeLine(rv), lines: revenueLines, gap: revenueMissing },
    exposure: { lines: exposureLines, gaps: exposureGaps },
    truth,
    rounds,
    listed,
    boards: around.boards,
    calls: around.calls,
    releases: panels.releases,
    demand,
    spend: panels.spend,
    hiring,
    incidents,
    probes: panels.probes,
    disclosures: panels.disclosures,
    capability: panels.capability,
    tokens: panels.tokens,
    adoption: recipes.adoption,
    downloads: recipes.downloads,
    pay: recipes.pay,
    power: recipes.power,
    limits: recipes.limits,
    alerts,
    thesis,
    citations,
    caveats: [...recipes.caveats, ...panels.caveats, ...around.caveats],
    sources,
  }
}
