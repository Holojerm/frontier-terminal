// One lab's reading on each axis, as the cells the readout shows: the
// figure, its delta, a sub-line, where it links, its source, or the stated gap.
// The front page draws these as a table row per lab and the lab page as a row
// of figures; deriving both from here is what keeps the two from disagreeing.

import { EMPTY, type Measured } from '#layers/core/shared/utils/empty-states'

/** Whose revenue a figure is when it is not the lab's own: a parent's segment, or the whole parent. */
export function revenueScope(view: RevenueProviderView | null): string {
  if (view?.disclosure !== 'parent') return ''
  return view.filer?.segment_label ? ' · parent segment' : ' · parent, consolidated'
}

/**
 * The readout's "Newest alert": the first alert-tier row of a newest-first list,
 * whatever tiers the page fetched. A minor change is never an answer here.
 */
export function newestAlert<A extends { severity: AlertSeverity }>(alerts: readonly A[]): A | null {
  return alerts.find((a) => alertTier(a.severity) === 'alert') ?? null
}

export const READOUT_AXES = ['prices', 'revenue', 'demand', 'hiring', 'incidents'] as const
export type ReadoutAxis = (typeof READOUT_AXES)[number]

interface ReadoutCellBase {
  label: string
  delta: string | null
  sub: string | null
  /** The lab page section that carries this figure in full. */
  to: string
  source: Prov | null
}

/** One figure of the readout: its value, or which gap applies (never neither). */
export type ReadoutCell = ReadoutCellBase & Measured

/** What a cell adds to its value or gap; the rest defaults to nothing. */
type CellParts = Measured & Partial<Pick<ReadoutCellBase, 'delta' | 'sub' | 'source'>>

export const READOUT_LABEL: Record<ReadoutAxis, string> = {
  prices: 'Flagship $/Mtok',
  revenue: 'SEC revenue',
  demand: 'Demand share',
  hiring: 'Open roles',
  incidents: 'Incidents 30d',
}

export function readoutCells(
  s: LabSummary,
  rankingsSource: Prov | null | undefined,
  usd: (n: number) => string = compactUsd,
  /** A date printed alone, in the reader's form (useStamps().day). */
  day: (date: string) => string = (date) => date,
): Record<ReadoutAxis, ReadoutCell> {
  const at = (id: string) => `${labPath(s.lab)}#${id}`
  const cell = (axis: ReadoutAxis, id: string, c: CellParts): ReadoutCell => ({
    label: READOUT_LABEL[axis],
    delta: null,
    sub: null,
    to: at(id),
    source: null,
    ...c,
  })
  // Each gap comes from the resolver of the layer that owns the figure, so the tear sheet
  // and compare, which call the same ones, state the same label and reason.
  const missing = (axis: ReadoutAxis, id: string, gap: Gap) => cell(axis, id, { value: null, gap })

  const f = s.flagship
  const priceGap = priceCellGap(f, s.display)
  // A resolver returns null exactly when the figure exists, which is what the `!`s rest on.
  const row = f?.row
  const prices = priceGap
    ? missing('prices', 'prices', priceGap)
    : cell('prices', 'prices', {
        value: `${money(row!.input_per_mtok)} / ${money(row!.output_per_mtok)}`,
        gap: null,
        sub: `in / out · ${row!.model_slug}`,
        source: priceCitation(row!),
      })

  const r = s.revenue
  const revenueMissing = revenueGap(r.view)
  const newest = r.newest
  const revenue = revenueMissing
    ? missing('revenue', 'revenue', revenueMissing)
    : cell('revenue', 'revenue', {
        // A parent's figure carries its owner in the figure itself, so a skim can't read it
        // as the lab's ("SpaceX $27.1B").
        value: [r.view && revenueOwner(r.view).short, usd(newest!.val)].filter(Boolean).join(' '),
        gap: null,
        sub: `${periodLabel(newest!.days)} to ${day(newest!.end)}${revenueScope(r.view)}`,
        source: newest,
      })

  const d = s.demand
  const demandMissing = demandGap(d)
  const demand = demandMissing
    ? missing('demand', 'demand', demandMissing)
    : cell('demand', 'demand', {
        value: sharePct(d!.share!),
        gap: null,
        delta: d!.delta_pp === null ? null : ppLabel(d!.delta_pp),
        sub: 'of all OpenRouter tokens, 7 days',
        source: rankingsSource ?? null,
      })

  const h = s.hiring
  const hiring =
    h.now !== null
      ? cell('hiring', 'hiring', {
          value: count(h.now),
          gap: null,
          delta:
            h.delta === null
              ? null
              : hiringChangeLabel({ ...h, delta: h.delta, days: h.days! }, 'short'),
          sub: h.cluster
            ? h.cluster.departments.length === 0
              ? `${h.cluster.label}: ${EMPTY.notDisclosed.toLowerCase()}`
              : `${count(h.cluster.now)} ${h.cluster.label.toLowerCase()}`
            : null,
          source: h.view?.sources[0] ?? null,
        })
      : missing('hiring', 'hiring', feedFigureGap('hiring', h.view))

  const i = s.incidents
  const incidents =
    i?.feed === 'ok'
      ? cell('incidents', 'incidents', {
          value: String(i.last_window),
          gap: null,
          delta: `vs ${i.prior_window}`,
          sub: [INCIDENT_SCOPE[s.lab], i.open.length ? `${i.open.length} open now` : 'none open']
            .filter(Boolean)
            .join(' · '),
          source: i.sources[0] ?? null,
        })
      : missing('incidents', 'incidents', feedFigureGap('incidents', i))

  return { prices, revenue, demand, hiring, incidents }
}

/**
 * The lab page's readout in two halves: what the lab charges and earns, then
 * how it staffs and runs. Every axis sits in one group.
 */
export const READOUT_GROUPS = [
  { id: 'economics', label: 'Economics', axes: ['prices', 'revenue', 'demand'] },
  { id: 'operations', label: 'Operations', axes: ['hiring', 'incidents'] },
] as const satisfies readonly { id: string; label: string; axes: readonly ReadoutAxis[] }[]

/**
 * Data-center power as a readout cell, for the lab page's economics group.
 * Not an axis: the front page's strip has no column for it.
 */
export function powerCell(
  lab: LabId,
  display: string,
  data: Pick<DataCentersData, 'labs' | 'speculative_only' | 'source'> | null | undefined,
): ReadoutCell {
  const base = {
    label: 'Data-center power',
    delta: null,
    sub: null,
    to: `${labPath(lab)}#companies`,
    source: null,
  }
  const gap = powerGap(data, lab, display)
  if (gap) return { ...base, value: null, gap }
  const row = data!.labs.find((l) => l.lab === lab)!
  // A real zero is a figure: Epoch counts power already online, and none of these sites is yet.
  return {
    ...base,
    value: `${count(Math.round(row.mw))} MW`,
    gap: null,
    sub: `${count(row.sites)} ${row.sites === 1 ? 'site' : 'sites'}${row.mw === 0 ? ', none online yet' : ''}${row.by_owner ? `, ${count(row.by_owner)} by owner` : ''} · Epoch AI estimate`,
    source: data!.source,
  }
}

/**
 * The listed companies tied to the lab as a readout cell: which tickers move with it. It
 * takes the SEC revenue slot's place for a lab that files none.
 */
export function tiedCell(
  lab: LabId,
  display: string,
  listed: { companies: readonly { ticker: string }[] } | null | undefined,
): ReadoutCell {
  const base = {
    label: 'Tied tickers',
    delta: null,
    sub: null,
    to: `${labPath(lab)}#companies`,
    source: null,
  }
  const gap = listedGap(listed?.companies.length, display)
  if (gap) return { ...base, value: null, gap }
  const tickers = listed!.companies.map((c) => c.ticker)
  return {
    ...base,
    value: String(tickers.length),
    gap: null,
    sub: `${tickers.slice(0, 5).join(' ')}${tickers.length > 5 ? ' …' : ''}`,
  }
}
