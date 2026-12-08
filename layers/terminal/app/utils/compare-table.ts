// The compare page's one table: a row per measure, a column per lab, grouped
// in the lab hub's order. The five readout axes come from readoutCells, so a
// figure here is the figure on the lab page and the home page; the rest read
// the same payloads those pages do. Each cell carries the day it was read and
// its source; a lead is marked only where the two figures measure the same
// thing the same way.

import { EMPTY } from '#layers/core/shared/utils/empty-states'

export const COMPARE_GROUPS = [
  { id: 'companies', label: 'Companies' },
  { id: 'revenue', label: 'Revenue' },
  { id: 'demand', label: 'Demand' },
  { id: 'prices', label: 'Prices' },
  { id: 'hiring', label: 'Hiring' },
  { id: 'operations', label: 'Operations' },
] as const
export type CompareGroup = (typeof COMPARE_GROUPS)[number]['id']

export interface CompareCell extends ReadoutCell {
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
  probes: Pick<ProbesData, 'labs' | 'window_days'> | null
}

export interface CompareFormat {
  usd: (n: number) => string
  /** A date printed alone, in the reader's form (useStamps().day). */
  day: (date: string) => string
}

type Lead = 'higher' | 'lower'

/** The leading index when both figures exist and differ. */
function leader(a: number | null, b: number | null, dir: Lead): 0 | 1 | null {
  if (a === null || b === null || a === b) return null
  return (dir === 'higher' ? a > b : a < b) ? 0 : 1
}

function cell(lab: LabId, anchor: string, label: string, c: Partial<CompareCell>): CompareCell {
  return {
    label,
    value: null,
    delta: null,
    sub: null,
    to: `${labPath(lab)}#${anchor}`,
    source: null,
    gap: null,
    asOf: c.source?.fetched_at ?? null,
    ...c,
  }
}

const fromReadout = (r: ReadoutCell): CompareCell => ({ ...r, asOf: r.source?.fetched_at ?? null })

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
  ) =>
    rows.push({
      id,
      group,
      label,
      cells,
      lead: lead && lead.index !== null ? { index: lead.index, word: lead.word } : null,
    })

  // Companies: a count of what the filings, suppliers and power tables name. Not ranked:
  // a tie is that a source names the company, not a view on it.
  row(
    'listed',
    'companies',
    'Listed companies tied',
    both((i) => {
      const d = input.listed[i]
      const lab = pair[i]
      if (!d) return cell(lab, 'listed', 'Listed companies', { gap: { title: EMPTY.notRead } })
      const tickers = d.companies.map((c) => c.ticker)
      return cell(lab, 'listed', 'Listed companies', {
        value: count(d.counts.companies),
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
  row(
    'truth',
    'revenue',
    'Press reports scored',
    both((i) => {
      const t = input.truth[i]
      const lab = pair[i]
      if (!t) return cell(lab, 'revenue', 'Press reports scored', { gap: { title: EMPTY.notRead } })
      if (!t.filed) {
        // Filed revenue but no report scored against it yet: a real zero.
        const newest = s[i].revenue.newest
        if (newest) {
          return cell(lab, 'revenue', 'Press reports scored', {
            value: count(t.tally.reports),
            sub: 'against its filings',
            source: newest,
          })
        }
        const uncovered = readout[i].revenue.gap?.title === EMPTY.notCovered
        return cell(lab, 'revenue', 'Press reports scored', {
          gap: {
            title: uncovered ? EMPTY.notCovered : EMPTY.notFiled,
            reason: uncovered
              ? 'No SEC filing reports this lab’s revenue, so no press report can be scored.'
              : 'No filing has printed a revenue figure to score press reports against.',
            name: `Why ${LAB_DISPLAY[lab]} has no scored reports`,
          },
        })
      }
      const err = t.tally.median_abs_error_pct
      return cell(lab, 'revenue', 'Press reports scored', {
        value: count(t.tally.reports),
        sub:
          t.tally.reports === 0
            ? `against the ${t.filed.form}`
            : `median off by ${err === null ? '—' : percent(err)} · against the ${t.filed.form}`,
        source: t.filed,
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
      const v = rampValue(lab)
      if (!ramp || v === null) {
        return cell(lab, 'enterprise', 'Businesses paying', {
          gap: {
            title: EMPTY.notCovered,
            reason: `The Ramp AI Index reports no line for ${LAB_DISPLAY[lab]}.`,
            name: `Why ${LAB_DISPLAY[lab]} has no Ramp share`,
          },
        })
      }
      return cell(lab, 'enterprise', 'Businesses paying', {
        value: `${grouped(v, 1)}%`,
        sub: `of US businesses on Ramp, ${monthYear(ramp.months[month]!)}`,
        source: ramp.source,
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
  const capability = (lab: LabId) => input.capability?.labs.find((l) => l.lab === lab)?.best ?? null
  row(
    'capability',
    'prices',
    'Best Epoch capability score',
    both((i) => {
      const lab = pair[i]
      const best = capability(lab)
      if (!input.capability) {
        return cell(lab, 'capability', 'Capability', { gap: { title: EMPTY.notRead } })
      }
      if (!best) {
        return cell(lab, 'capability', 'Capability', {
          gap: {
            title: EMPTY.notPublished,
            reason: 'Epoch’s Capabilities Index scores no model of this lab yet.',
            name: `Why ${LAB_DISPLAY[lab]} has no capability score`,
          },
        })
      }
      return cell(lab, 'capability', 'Capability', {
        value: grouped(best.eci, 1),
        sub: `${best.model}, released ${fmt.day(best.released)}`,
        source: input.capability.source,
      })
    }),
    {
      index: leader(capability(pair[0])?.eci ?? null, capability(pair[1])?.eci ?? null, 'higher'),
      word: 'higher',
    },
  )

  // Hiring. The infrastructure count is its own row, so a board that labels no
  // such department reads "not labeled" instead of a zero beside the other's count.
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
        return cell(lab, 'hiring', 'Infrastructure roles', {
          gap: {
            title: 'Not labeled',
            reason: `No department on ${LAB_DISPLAY[lab]}’s job board is named for physical infrastructure, so these roles can’t be counted apart.`,
            name: `Why ${LAB_DISPLAY[lab]} has no infrastructure count`,
          },
        })
      }
      return cell(lab, 'hiring', 'Infrastructure roles', {
        value: count(c.now),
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
  // Probes: each lab reasons for as long as it chooses, so the speeds don't rank across labs.
  row(
    'probes',
    'operations',
    'Working-hours speed',
    both((i) => {
      const lab = pair[i]
      const p = input.probes?.labs.find((l) => l.lab === lab)
      if (!input.probes) return cell(lab, 'probes', 'Probes', { gap: { title: EMPTY.notRead } })
      if (!p || p.status === 'not_probed') {
        return cell(lab, 'probes', 'Probes', {
          gap: {
            title: EMPTY.notCovered,
            reason: p?.gap ?? `We don’t probe ${LAB_DISPLAY[lab]}.`,
            name: `Why ${LAB_DISPLAY[lab]} isn’t probed`,
          },
        })
      }
      const ratio = p.window?.peak_to_offpeak ?? null
      if (p.status === 'waiting' || ratio === null) {
        return cell(lab, 'probes', 'Probes', { gap: { title: EMPTY.notRead } })
      }
      return cell(lab, 'probes', 'Probes', {
        value: `${grouped(ratio, 2)}×`,
        sub: `of night speed, ${input.probes.window_days} days · ${p.model}`,
        source: p.latest,
      })
    }),
  )

  return rows
}

/** How the not-covered line names a row: running text, so lower-case unless a name. */
const UNCOVERED_AS: Record<string, string> = {
  listed: 'listed companies',
  revenue: 'SEC revenue',
  truth: 'press reports scored',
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

/** Rows neither lab is covered on: hidden, and named on one line under the table. */
export function splitUncovered(rows: readonly CompareRow[]): {
  shown: CompareRow[]
  uncovered: NotCoveredItem[]
} {
  const out = (c: CompareCell) => c.gap?.title === EMPTY.notCovered
  const shown: CompareRow[] = []
  const uncovered: NotCoveredItem[] = []
  for (const r of rows) {
    if (out(r.cells[0]) && out(r.cells[1])) {
      uncovered.push({ label: UNCOVERED_AS[r.id] ?? r.id, reason: r.cells[0].gap?.reason ?? null })
    } else shown.push(r)
  }
  return { shown, uncovered }
}
