// One lab's reading on each axis, as the cells the readout shows: the
// figure, its delta, a sub-line, where it links, its source, or the stated gap.
// The front page draws these as a table row per lab and the lab page as a row
// of figures; deriving both from here is what keeps the two from disagreeing.

import { EMPTY } from '#layers/core/shared/utils/empty-states'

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

export interface ReadoutCell {
  label: string
  value: string | null
  delta: string | null
  sub: string | null
  /** The lab page section that carries this figure in full. */
  to: string
  source: Prov | null
  gap: GapRef | null
}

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
  const cell = (axis: ReadoutAxis, id: string, c: Partial<ReadoutCell>): ReadoutCell => ({
    label: READOUT_LABEL[axis],
    value: null,
    delta: null,
    sub: null,
    to: at(id),
    source: null,
    gap: null,
    ...c,
  })

  const f = s.flagship
  const prices = f?.priced
    ? cell('prices', 'prices', {
        value: `${money(f.row!.input_per_mtok)} / ${money(f.row!.output_per_mtok)}`,
        sub: `in / out · ${f.row!.model_slug}`,
        source: priceCitation(f.row!),
      })
    : cell('prices', 'prices', {
        // No row: the lab names no flagship among the SKUs it lists, which isn't "not covered".
        gap: {
          title: f?.row ? EMPTY.notPublished : `No flagship named by ${s.display}`,
          reason: f?.gap ?? undefined,
          name: `Why ${s.display} has no flagship price`,
        },
      })

  const r = s.revenue
  const revenue = r.newest
    ? cell('revenue', 'revenue', {
        // A parent's figure carries its owner in the figure itself, so a skim can't read it
        // as the lab's ("SpaceX $27.1B").
        value: [r.view && revenueOwner(r.view).short, usd(r.newest.val)].filter(Boolean).join(' '),
        sub: `${periodLabel(r.newest.days)} to ${day(r.newest.end)}${revenueScope(r.view)}`,
        source: r.newest,
      })
    : cell('revenue', 'revenue', {
        gap:
          r.view?.disclosure === 'no_rows'
            ? {
                title: EMPTY.notRead,
                reason:
                  r.view.filer?.relation === 'issuer'
                    ? 'S-1 filed. No revenue read yet.'
                    : 'Filer known. No XBRL revenue read yet.',
              }
            : {
                title: EMPTY.notCovered,
                reason:
                  'No SEC filing reports this lab’s revenue. We don’t use run-rates from press reports.',
                name: `Why ${s.display} has no SEC revenue`,
              },
      })

  const d = s.demand
  const demand =
    d && d.share !== null
      ? cell('demand', 'demand', {
          value: sharePct(d.share),
          delta: d.delta_pp === null ? null : ppLabel(d.delta_pp),
          sub: 'of all OpenRouter tokens, 7 days',
          source: rankingsSource ?? null,
        })
      : d && !d.listed
        ? cell('demand', 'demand', { gap: { title: BELOW_CUT, reason: BELOW_CUT_REASON } })
        : cell('demand', 'demand', { gap: { title: 'No rankings data yet' } })

  const h = s.hiring
  const hiring =
    h.now !== null
      ? cell('hiring', 'hiring', {
          value: count(h.now),
          delta:
            h.delta === null
              ? null
              : hiringChangeLabel({ ...h, delta: h.delta, days: h.days! }, 'short'),
          sub: h.cluster
            ? h.cluster.departments.length === 0
              ? `${h.cluster.label.toLowerCase()} not labeled`
              : `${count(h.cluster.now)} ${h.cluster.label.toLowerCase()}`
            : null,
          source: h.view?.sources[0] ?? null,
        })
      : cell('hiring', 'hiring', {
          gap: (h.view && feedGap('hiring', h.view)) ?? { title: 'No parsed roles yet' },
        })

  const i = s.incidents
  const incidents =
    i?.feed === 'ok'
      ? cell('incidents', 'incidents', {
          value: String(i.last_window),
          delta: `vs ${i.prior_window}`,
          sub: i.open.length ? `${i.open.length} open now` : 'none open',
          source: i.sources[0] ?? null,
        })
      : cell('incidents', 'incidents', {
          gap: (i && feedGap('incidents', i)) ?? { title: 'No parsed incidents yet' },
        })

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
  const cell = (c: Partial<ReadoutCell>): ReadoutCell => ({
    label: 'Data-center power',
    value: null,
    delta: null,
    sub: null,
    to: `${labPath(lab)}#companies`,
    source: null,
    gap: null,
    ...c,
  })
  if (!data) return cell({ gap: { title: 'No power data yet' } })
  const row = data.labs.find((l) => l.lab === lab)
  if (!row) {
    return cell({
      gap: data.speculative_only.includes(lab)
        ? {
            title: 'No site counted',
            reason: 'Epoch names this lab as a user only at #speculative, which we don’t count.',
          }
        : {
            title: 'No site named',
            reason: `Epoch AI’s data names no data center with ${display} as a user.`,
            name: `Why ${display} has no power figure`,
          },
    })
  }
  if (row.mw === 0) {
    return cell({
      gap: {
        title: 'No power yet',
        reason: `Epoch puts current power at 0 MW for ${display}’s ${row.sites === 1 ? 'site' : 'sites'}. Its data counts power already online, so a site still being built reads as zero.`,
        name: `Why ${display} has no power figure`,
      },
    })
  }
  return cell({
    value: `${count(Math.round(row.mw))} MW`,
    sub: `${count(row.sites)} ${row.sites === 1 ? 'site' : 'sites'}${row.by_owner ? `, ${count(row.by_owner)} by owner` : ''} · Epoch AI estimate`,
    source: data.source,
  })
}
