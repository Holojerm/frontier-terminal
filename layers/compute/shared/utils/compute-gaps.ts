// Why a figure on /power, /compute or /hardware is absent, decided once per measure (DESIGN.md
// › Empty states and gaps). Each returns null exactly when the figure exists. The lab-level
// power figure has its own resolver (power-gap.ts).

import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import type { ArchivedGpuPoint } from '../types/gpu-prices'
import type { DataCentersData, FrontierContractRow, SiteDebt } from './compute-views'
import type { ErcotMonth, GridAreaReading } from './grid-load'
import type { PrintSeries } from './prints'

type Site = DataCentersData['site_list'][number]

/**
 * A site's H100-equivalents. A site still being built reads 0 in Epoch's data, for its chips
 * as for its power: that is the page's "planned", not a gap and not a zero.
 */
export function siteH100eGap(site: Pick<Site, 'name' | 'h100e'>): Gap | null {
  if (site.h100e !== null) return null
  return absent(
    'notDisclosed',
    'Epoch AI’s data gives this site no H100-equivalent count.',
    `Why ${site.name} has no H100e figure`,
  )
}

/** A site's owner or users, where Epoch's row leaves the column empty. */
export function siteNamesGap(
  names: readonly unknown[],
  what: 'owner' | 'users',
  site: string,
): Gap | null {
  if (names.length) return null
  return absent(
    'notDisclosed',
    what === 'owner'
      ? 'Epoch AI’s data names no owner for this site.'
      : 'Epoch AI’s data names no user for this site.',
    `Why ${site} has no ${what === 'owner' ? 'owner' : 'user'}`,
  )
}

/** The principal of the notes behind a site: summed over the US-dollar tranches that state one. */
export function siteDebtSizeGap(deal: Pick<SiteDebt, 'principal_usd' | 'ticker'>): Gap | null {
  if (deal.principal_usd !== null) return null
  return absent(
    'notDisclosed',
    'The filing states no US-dollar principal for these notes.',
    `Why ${deal.ticker}’s deal has no size`,
  )
}

/** One of ERCOT's two large-load figures for a month no report we read states it for. */
export function ercotFigureGap(
  month: ErcotMonth,
  figure: 'approved_mw' | 'observed_peak_mw',
): Gap | null {
  if (month[figure] !== null) return null
  return absent(
    'notDisclosed',
    figure === 'approved_mw'
      ? 'No ERCOT report we read states the load approved to energize for this month.'
      : 'No ERCOT report we read states the sum of monthly peaks for this month.',
  )
}

type GridAreaView = GridAreaReading

/** A grid's newest whole month of demand. */
export function gridLoadGap(area: Pick<GridAreaView, 'short' | 'latest'>): Gap | null {
  if (area.latest) return null
  return absent(
    'notReadable',
    'We hold no whole month of EIA-930 demand for this grid yet.',
    `Why ${area.short} has no load figure`,
  )
}

/** The change on a year before: it needs a whole month at both ends. */
export function gridYoyGap(area: Pick<GridAreaView, 'short' | 'latest'>): Gap | null {
  if (!area.latest) return gridLoadGap(area)
  if (area.latest.yoy !== null) return null
  return absent(
    'notDisclosed',
    'EIA-930 reports under 97% of the hours in the same month a year before.',
    `Why ${area.short} has no change on a year before`,
  )
}

/** The listed companies tied to a grid's lab sites. */
export function gridTickersGap(area: Pick<GridAreaView, 'short' | 'tickers'>): Gap | null {
  if (area.tickers.length) return null
  return absent(
    'notDisclosed',
    'No filing, regulator’s page or company page we have read ties a listed company to these sites.',
    `Why ${area.short} has no listed company`,
  )
}

export type ContractFigure = 'capacity' | 'chips' | 'term' | 'against'

const CONTRACT_REASON: Readonly<Record<Exclude<ContractFigure, 'against'>, string>> = {
  capacity: 'The source states neither a power figure nor a GPU count.',
  chips: 'The source names no chip.',
  term: 'The source states no term.',
}

/** A disclosed contract's capacity, chips, term, or its rate against the on-demand price then. */
export function contractGap(c: FrontierContractRow, figure: ContractFigure): Gap | null {
  const name = `Why ${c.buyer} from ${c.seller} has no ${figure === 'against' ? 'comparison' : figure}`
  if (figure === 'against') {
    if (c.against_on_demand) return null
    // No rate: the table's own gap cell says why. No price then: our record doesn't reach it.
    return c.missing
      ? absent('notDisclosed', c.missing, name)
      : absent('notCovered', 'We hold no on-demand price for the week it was announced.', name)
  }
  const has =
    figure === 'capacity'
      ? Boolean(c.capacity_mw || c.gpus)
      : figure === 'chips'
        ? c.gpu_model !== null
        : Boolean(c.term_years)
  return has ? null : absent('notDisclosed', CONTRACT_REASON[figure], name)
}

/** CoreWeave's revenue per average megawatt: the average needs the quarter before. */
export function revenuePerMwGap(q: { quarter: string; revenue_per_mw: number | null }): Gap | null {
  if (q.revenue_per_mw !== null) return null
  return absent(
    'notDisclosed',
    'The average needs the active power at the end of the quarter before, which no release we read states.',
    `Why ${q.quarter} has no revenue per megawatt`,
  )
}

/** A date in the price history on which no provider we read priced the GPU. */
export function historyMedianGap(median: number | null | undefined, gpu: string): Gap | null {
  if (median !== null && median !== undefined) return null
  return absent(
    'notReadable',
    `No provider's page we read listed an on-demand ${gpu} price on this date.`,
    `Why the ${gpu} has no median on this date`,
  )
}

/** An archived copy of a provider's price page that lists no on-demand price for the GPU. */
export function archivedPriceGap(
  point: Pick<ArchivedGpuPoint, 'h100' | 'b200'>,
  gpu: 'h100' | 'b200',
): Gap | null {
  if (point[gpu] !== null) return null
  return absent(
    'notDisclosed',
    `This copy of the page lists no on-demand ${gpu === 'h100' ? 'H100' : 'B200'} price.`,
  )
}

/** A provider none of whose archived copies lists an H100. */
export function archivedReachGap(
  points: readonly Pick<ArchivedGpuPoint, 'h100'>[],
  provider: string,
): Gap | null {
  if (points.some((p) => p.h100 !== null)) return null
  return absent(
    points.length ? 'notDisclosed' : 'notReadable',
    points.length
      ? 'No archived copy of its price page lists an on-demand H100.'
      : 'No archived copy of its price page has been read.',
    `Why ${provider} has no archived H100 price`,
  )
}

/**
 * A monthly print's change on a year earlier. TWSE and Korea Customs print their own; for
 * Comtrade's HS 8542 it is ours, from the two months' values.
 */
export function printYoyGap(series: PrintSeries, yoy: number | null): Gap | null {
  if (yoy !== null) return null
  return absent(
    'notDisclosed',
    series === 'kr_hs8542_exports'
      ? 'UN Comtrade holds no value for the same month a year earlier.'
      : series === 'tw_revenue'
        ? 'TWSE’s feed prints no change on a year earlier for this month.'
        : 'The Korea Customs release states no change on a year earlier.',
  )
}
