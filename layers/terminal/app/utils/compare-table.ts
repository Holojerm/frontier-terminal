// The compare page's one table: a row per measure, a column per lab, grouped
// in the lab hub's order. The five readout axes come from readoutCells, so a
// figure here is the figure on the lab page and the home page; the rest read
// the same payloads those pages do. Each cell carries the day it was read and
// its source; a lead is marked only where the two figures measure the same
// thing the same way.

import {
  EMPTY,
  NOT_LOADED,
  absent,
  type Gap,
  type GapLabel,
  type Measured,
} from '#layers/core/shared/utils/empty-states'

export const COMPARE_GROUPS = [
  { id: 'companies', label: 'Companies' },
  { id: 'revenue', label: 'Revenue' },
  { id: 'demand', label: 'Demand' },
  { id: 'prices', label: 'Prices' },
  { id: 'hiring', label: 'Hiring' },
  { id: 'operations', label: 'Operations' },
] as const
export type CompareGroup = (typeof COMPARE_GROUPS)[number]['id']

export type CompareCell = ReadoutCell & {
  /** The day the figure was read: its source's fetch, or the payload's as-of. */
  asOf: string | null
}

export interface CompareRow {
  id: string
  group: CompareGroup
  label: string
  cells: readonly [CompareCell, CompareCell]
  /** The cell that leads, and the word that says how; null where the two don't rank. */
  lead: { index: 0 | 1; word: string } | null
}

/** The press-against-filings reading the page keeps per lab. */
export interface CompareTruth {
  tally: GroundTruthTally
  deals: GroundTruthDealTally
  tolerance_pct: number
  /** The newest filing it scored against; null before the lab files. */
  filed: (Prov & { form: string }) | null
}

export interface CompareInputs extends LabInputs {
  listed: readonly [ListedData | null, ListedData | null]
  truth: readonly [CompareTruth | null, CompareTruth | null]
  capability: Pick<CapabilityData, 'source' | 'labs'> | null
  power: Pick<DataCentersData, 'labs' | 'speculative_only' | 'source'> | null
  /** Ramp AI Index: the newest month and each vendor's series, cut to the pair. */
  ramp: {
    months: string[]
    series: { lab: LabId | null; values: (number | null)[] }[]
    source: Prov
  } | null
  probes: Pick<ProbesData, 'labs' | 'placement'> | null
}

export interface CompareFormat {
  usd: (n: number) => string
  /** A date printed alone, in the reader's form (useStamps().day). */
  day: (date: string) => string
}

type Lead = 'higher' | 'lower'

const plural = (n: number, one: string) => `${count(n)} ${n === 1 ? one : `${one}s`}`

/** The leading index when both figures exist and differ. */
function leader(a: number | null, b: number | null, dir: Lead): 0 | 1 | null {
  if (a === null || b === null || a === b) return null
  return (dir === 'higher' ? a > b : a < b) ? 0 : 1
}

/** What a cell adds to its value or gap; the rest defaults to nothing. */
type CellParts = Measured & Partial<Pick<CompareCell, 'delta' | 'sub' | 'source' | 'asOf'>>

function cell(lab: LabId, anchor: string, label: string, c: CellParts): CompareCell {
  return {
    label,
    delta: null,
    sub: null,
    to: `${labPath(lab)}#${anchor}`,
    source: null,
    asOf: c.source?.fetched_at ?? null,
    ...c,
  }
}

const missing = (lab: LabId, anchor: string, label: string, gap: Gap): CompareCell =>
  cell(lab, anchor, label, { value: null, gap })

const fromReadout = (r: ReadoutCell): CompareCell => ({ ...r, asOf: r.source?.fetched_at ?? null })

/**
 * A lab-page figure as a compare cell, so the two print one measure in one form: its value,
 * its first line, and the one source its footnote would have named. Its gap is the figure's.
 */
function figureCell(
  lab: LabId,
  anchor: string,
  build: (cite: (prov: Prov, label: string) => number) => SheetFigure,
): CompareCell {
  const read: Prov[] = []
  const f = build(
    (prov) => read.push({ source_url: prov.source_url, fetched_at: prov.fetched_at }) - 1,
  )
  if (f.gap) {
    return missing(lab, anchor, f.label, {
      name: `Why ${LAB_DISPLAY[lab]} has no figure for ${f.label.toLowerCase()}`,
      ...f.gap,
    })
  }
  return cell(lab, anchor, f.label, {
    value: f.value,
    gap: null,
    delta: f.delta,
    sub: f.lines[0] ?? null,
    source: f.ref === null ? null : (read[f.ref] ?? null),
  })
}

/** A payload that didn't load: nothing was read, so no resolver has a row to judge. */
const NOT_READ = absent('notReadable', NOT_LOADED)

export function compareRows(
  pair: readonly [LabId, LabId],
  input: CompareInputs,
  fmt: CompareFormat,
): CompareRow[] {
  const s = pair.map((lab) => summarizeLab(lab, input)) as [LabSummary, LabSummary]
  const readout = s.map((x) => readoutCells(x, input.rankings?.provenance, fmt.usd, fmt.day)) as [
    Record<ReadoutAxis, ReadoutCell>,
    Record<ReadoutAxis, ReadoutCell>,
  ]
  const both = <T>(f: (i: 0 | 1) => T) => [f(0), f(1)] as const
  const rows: CompareRow[] = []
  const row = (
    id: string,
    group: CompareGroup,
    label: string,
    cells: readonly [CompareCell, CompareCell],
    lead: { index: 0 | 1 | null; word: string } | null = null,
  ) => {
    // Ranked on what the reader sees: two figures that print alike lead neither way.
    const tied = cells[0].value !== null && cells[0].value === cells[1].value
    rows.push({
      id,
      group,
      label,
      cells,
      lead: lead && lead.index !== null && !tied ? { index: lead.index, word: lead.word } : null,
    })
  }

  // Companies: a count of what the filings, suppliers and power tables name. Not ranked:
  // a tie is that a source names the company, not a view on it.
  row(
    'listed',
    'companies',
    'Listed companies tied',
    both((i) => {
      const lab = pair[i]
      const gap = listedGap(input.listed[i]?.companies.length, LAB_DISPLAY[lab])
      if (gap) return missing(lab, 'listed', 'Listed companies', gap)
      // listedGap returns null exactly when the payload loaded and names a company.
      const d = input.listed[i]!
      const tickers = d.companies.map((c) => c.ticker)
      return cell(lab, 'listed', 'Listed companies', {
        value: count(d.companies.length),
        gap: null,
        sub: tickers.length
          ? `${tickers.slice(0, 4).join(' ')}${tickers.length > 4 ? ' …' : ''}`
          : null,
        asOf: d.as_of,
      })
    }),
  )

  // Revenue: a lead only when both are the lab's own figure for a period of the same length.
  const [ra, rb] = [s[0].revenue, s[1].revenue]
  const revenueComparable =
    ra.newest !== null &&
    rb.newest !== null &&
    ra.view?.disclosure !== 'parent' &&
    rb.view?.disclosure !== 'parent' &&
    ra.newest.days === rb.newest.days
  row(
    'revenue',
    'revenue',
    'SEC revenue',
    both((i) => fromReadout(readout[i].revenue)),
    revenueComparable
      ? { index: leader(ra.newest!.val, rb.newest!.val, 'higher'), word: 'higher' }
      : null,
  )
  // Press reports, in the lab page's two tallies: revenue reports against the lab's own
  // filings, and deal sizes against whichever filing later printed the figure.
  const REVENUE_REPORTS = 'Revenue reports scored'
  row(
    'truth',
    'revenue',
    REVENUE_REPORTS,
    both((i) => {
      const t = input.truth[i]
      const lab = pair[i]
      if (!t) return missing(lab, 'truth', REVENUE_REPORTS, NOT_READ)
      if (!t.filed) {
        // Filed revenue but no report scored against it yet: a real zero.
        const newest = s[i].revenue.newest
        if (newest) {
          return cell(lab, 'truth', REVENUE_REPORTS, {
            value: count(t.tally.reports),
            gap: null,
            sub: 'against its filings',
            source: newest,
          })
        }
        return missing(
          lab,
          'truth',
          REVENUE_REPORTS,
          absent(
            'noneFiled',
            `No SEC filing prints ${LAB_DISPLAY[lab]}’s revenue, so no press report of it can be scored.`,
            `Why ${LAB_DISPLAY[lab]} has no scored revenue reports`,
          ),
        )
      }
      const err = t.tally.median_abs_error_pct
      return cell(lab, 'truth', REVENUE_REPORTS, {
        value: count(t.tally.reports),
        gap: null,
        sub:
          // No median without a scored report that names a period: say only what it is against.
          t.tally.reports === 0 || err === null
            ? `against the ${t.filed.form}`
            : `median off by ${percent(err)} · against the ${t.filed.form}`,
        source: t.filed,
      })
    }),
  )
  const DEALS = 'Deal sizes within tolerance'
  row(
    'deals',
    'revenue',
    `Deal sizes within ${input.truth[0]?.tolerance_pct ?? input.truth[1]?.tolerance_pct ?? 5}% of a filing`,
    both((i) => {
      const t = input.truth[i]
      const lab = pair[i]
      if (!t) return missing(lab, 'truth', DEALS, NOT_READ)
      if (t.deals.scored === 0) {
        return missing(
          lab,
          'truth',
          DEALS,
          absent(
            'noneFiled',
            t.deals.reports
              ? `No filing has yet printed a figure for the ${plural(t.deals.reports, 'deal report')} we hold.`
              : `We hold no press report of a ${LAB_DISPLAY[lab]} deal’s size.`,
            `Why ${LAB_DISPLAY[lab]} has no scored deal reports`,
          ),
        )
      }
      const { within, scored } = dealWithin(t.deals)
      return cell(lab, 'truth', DEALS, {
        value: `${count(within)} of ${count(scored)}`,
        gap: null,
        sub: `reports of ${plural(t.deals.deals, 'deal')} scored against a later filing. ${dealReportsText(t.deals)}`,
        asOf: t.filed?.fetched_at ?? null,
      })
    }),
  )

  // Demand
  row(
    'demand',
    'demand',
    'OpenRouter demand share',
    both((i) => fromReadout(readout[i].demand)),
    {
      index: leader(s[0].demand?.share ?? null, s[1].demand?.share ?? null, 'higher'),
      word: 'higher',
    },
  )
  const ramp = input.ramp
  const month = ramp ? ramp.months.length - 1 : -1
  const rampValue = (lab: LabId) => ramp?.series.find((x) => x.lab === lab)?.values[month] ?? null
  row(
    'ramp',
    'demand',
    'Businesses paying (Ramp)',
    both((i) => {
      const lab = pair[i]
      const gap = rampGap(ramp, lab, LAB_DISPLAY[lab])
      if (gap) return missing(lab, 'enterprise', 'Businesses paying', gap)
      // rampGap returns null exactly when the lab's line has a value in the newest month.
      const v = rampValue(lab)!
      return cell(lab, 'enterprise', 'Businesses paying', {
        value: rampPct(v),
        gap: null,
        sub: `of US businesses on Ramp, ${monthYear(ramp!.months[month]!)}`,
        source: ramp!.source,
      })
    }),
    { index: leader(rampValue(pair[0]), rampValue(pair[1]), 'higher'), word: 'higher' },
  )

  // Prices: cheaper only when one is no dearer on input or output and cheaper on one.
  const fa = s[0].flagship?.priced ? s[0].flagship.row : null
  const fb = s[1].flagship?.priced ? s[1].flagship.row : null
  let priceLead: 0 | 1 | null = null
  if (fa && fb) {
    const inLead = leader(fa.input_per_mtok, fb.input_per_mtok, 'lower')
    const outLead = leader(fa.output_per_mtok, fb.output_per_mtok, 'lower')
    const leads = [inLead, outLead].filter((x) => x !== null)
    if (leads.length && leads.every((x) => x === leads[0])) priceLead = leads[0]!
  }
  row(
    'prices',
    'prices',
    'Flagship price, $/M tokens',
    both((i) => fromReadout(readout[i].prices)),
    { index: priceLead, word: 'cheaper' },
  )
  // The lab page's figure: the newest model, the best of a same-day release.
  const capability = (lab: LabId) =>
    input.capability?.labs.find((l) => l.lab === lab)?.newest ?? null
  row(
    'capability',
    'prices',
    'Newest model, Epoch Capabilities Index',
    both((i) =>
      figureCell(pair[i], 'capability', (cite) =>
        capabilityFigure(input.capability, pair[i], cite),
      ),
    ),
    {
      index: leader(capability(pair[0])?.eci ?? null, capability(pair[1])?.eci ?? null, 'higher'),
      word: 'higher',
    },
  )

  // Hiring. The infrastructure count is its own row, so a board that labels no
  // such department reads "Not disclosed" instead of a zero beside the other's count.
  row(
    'roles',
    'hiring',
    'Open roles',
    both((i) => ({ ...fromReadout(readout[i].hiring), sub: null })),
    { index: leader(s[0].hiring.now, s[1].hiring.now, 'higher'), word: 'more' },
  )
  const infra = (i: 0 | 1) => {
    const c = s[i].hiring.cluster
    return c && c.departments.length > 0 ? c.now : null
  }
  row(
    'infrastructure',
    'hiring',
    'Infrastructure roles',
    both((i) => {
      const lab = pair[i]
      const h = s[i].hiring
      const c = h.cluster
      if (h.now === null || !c)
        return { ...fromReadout(readout[i].hiring), to: `${labPath(lab)}#hiring` }
      if (c.departments.length === 0) {
        // The talent layer's gap, which the lab page and the tear sheet state too.
        return missing(lab, 'hiring', 'Infrastructure roles', {
          ...CLUSTER_UNLABELED_GAP,
          name: `Why ${LAB_DISPLAY[lab]} has no infrastructure count`,
        })
      }
      return cell(lab, 'hiring', 'Infrastructure roles', {
        value: count(c.now),
        gap: null,
        sub: c.label.toLowerCase(),
        source: h.view?.sources[0] ?? null,
      })
    }),
    { index: leader(infra(0), infra(1), 'higher'), word: 'more' },
  )

  // Operations
  const incidents = (i: 0 | 1) =>
    s[i].incidents?.feed === 'ok' ? s[i].incidents!.last_window : null
  row(
    'incidents',
    'operations',
    'Status-page incidents, 30 days',
    both((i) => fromReadout(readout[i].incidents)),
    { index: leader(incidents(0), incidents(1), 'lower'), word: 'fewer' },
  )
  const mw = (lab: LabId) => input.power?.labs.find((l) => l.lab === lab)?.mw || null
  row(
    'power',
    'operations',
    'Data-center power',
    both((i) => {
      const c = powerCell(pair[i], LAB_DISPLAY[pair[i]], input.power)
      return { ...c, asOf: c.source?.fetched_at ?? null }
    }),
    { index: leader(mw(pair[0]), mw(pair[1]), 'higher'), word: 'more' },
  )
  // Probes: the lab page's figure. Each lab reasons for as long as it chooses, so neither the
  // count nor the speeds rank across labs.
  row(
    'probes',
    'operations',
    'Probes rate limited or failed',
    both((i) =>
      figureCell(pair[i], 'probes', (cite) =>
        probesFigure(LAB_DISPLAY[pair[i]], input.probes, pair[i], cite),
      ),
    ),
  )

  return rows
}

/** How the not-covered line names a row: running text, so lower-case unless a name. */
const UNCOVERED_AS: Record<string, string> = {
  listed: 'listed companies',
  revenue: 'SEC revenue',
  truth: 'revenue reports scored',
  deals: 'deal reports scored',
  demand: 'OpenRouter demand share',
  ramp: 'Ramp AI Index',
  prices: 'flagship price',
  capability: 'Epoch capability score',
  roles: 'public job feed',
  infrastructure: 'infrastructure roles',
  incidents: 'status page',
  power: 'data-center power',
  probes: 'latency probes',
}

/** Rows that are the same gap for both labs, under one label, named in one line. */
export interface CompareFolded {
  title: Exclude<GapLabel, typeof EMPTY.notCovered>
  items: NotCoveredItem[]
}

/**
 * Rows both labs state the same gap on are hidden. Not covered rows go to the one
 * "Not covered for …" line; the other labels each get a line of their own (`folded`), so
 * half a table of "None filed | None filed" reads as one sentence.
 */
export function splitUncovered(
  rows: readonly CompareRow[],
  names: readonly [string, string],
): {
  shown: CompareRow[]
  uncovered: NotCoveredItem[]
  folded: CompareFolded[]
} {
  const shown: CompareRow[] = []
  const uncovered: NotCoveredItem[] = []
  const byTitle = new Map<CompareFolded['title'], NotCoveredItem[]>()
  for (const r of rows) {
    const [x, y] = [r.cells[0].gap, r.cells[1].gap]
    if (!x || !y || x.title !== y.title) {
      shown.push(r)
      continue
    }
    const label = UNCOVERED_AS[r.id] ?? r.id
    const reason =
      x.reason === y.reason || !y.reason
        ? (x.reason ?? null)
        : !x.reason
          ? y.reason
          : `${names[0]}: ${x.reason} ${names[1]}: ${y.reason}`
    if (x.title === EMPTY.notCovered) uncovered.push({ label, reason })
    else byTitle.set(x.title, [...(byTitle.get(x.title) ?? []), { label, reason }])
  }
  const folded = [EMPTY.noneFiled, EMPTY.notDisclosed, EMPTY.notReadable].flatMap((title) => {
    const items = byTitle.get(title)
    return items ? [{ title, items }] : []
  })
  return { shown, uncovered, folded }
}
