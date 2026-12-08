// One lab, read across every axis at once. The axis payloads are each
// organised by axis first and lab second; an investor asks the question the
// other way round. This derives the lab-first reading from the same cached
// payloads the axis pages render, so the strip on the front page, the lab
// page header and the axis panels cannot disagree about a number.

import { alertLabs } from '../../../alerts/shared/utils/terminal-labs'
import { LAB_DISPLAY, LABS, labPath } from '../../../core/shared/utils/lab-names'
import { hiringChange } from '../../../talent/shared/utils/hiring-change'
import type { AlertView } from '../../../alerts/shared/types/alerts'
import type { LabId } from '../../../core/shared/types/common'
import type {
  ClusterSeries,
  HiringHistoryData,
  HiringHistoryProvider,
} from '../../../talent/shared/types/hiring'
import type {
  IncidentProviderView,
  IncidentsData,
} from '../../../reliability/shared/types/incidents'
import type { MatrixCell, PricesData } from '../../../pricing/shared/types/prices'
import type { ProviderShare, RankingsData } from '../../../adoption/shared/types/rankings'
import type {
  RevenueData,
  RevenuePeriod,
  RevenueProviderView,
} from '../../../companies/shared/types/revenue'
import type { SpendData, SpendProviderView } from '../../../adoption/shared/types/spend'

/**
 * The lab pages, in the shape `definePageMeta({ publicPage })` produces for a static page.
 * A dynamic route is one pattern, not a URL per lab, so the route table cannot list these;
 * sitemap.xml and llms.txt append them from here.
 */
export const LAB_PAGES = LABS.map((lab) => ({
  lab,
  path: labPath(lab),
  changefreq: 'daily' as const,
  priority: '0.9',
  title: LAB_DISPLAY[lab],
  summary: `${LAB_DISPLAY[lab]} on every axis the terminal tracks: flagship API price, disclosed revenue, OpenRouter demand and implied spend share, open roles and the infrastructure buildout, status-page incidents, and the alerts that cite it.`,
}))

export const tearSheetPath = (lab: LabId) => `/labs/${lab}/tear-sheet`

/** The printable one-page sheets, one per lab, listed the way LAB_PAGES is. */
export const TEAR_SHEET_PAGES = LABS.map((lab) => ({
  lab,
  path: tearSheetPath(lab),
  changefreq: 'daily' as const,
  priority: '0.6',
  title: `${LAB_DISPLAY[lab]} tear sheet`,
  summary: `${LAB_DISPLAY[lab]} on one printable page: API prices and the last change, disclosed revenue, hyperscaler filings that name it, OpenRouter demand share, open roles, incidents, the newest alerts, and every source with its fetch time.`,
}))

export interface LabInputs {
  /** Only `matrix` is read, so a page may `pick` it and keep the catalog out of its payload. */
  prices?: Pick<PricesData, 'matrix'> | null
  revenue?: RevenueData | null
  rankings?: RankingsData | null
  spend?: SpendData | null
  hiring?: HiringHistoryData | null
  /** Likewise: only `providers`, never the full incident list. */
  incidents?: Pick<IncidentsData, 'providers'> | null
  /** Newest first; filtered here to the ones whose cited rows name the lab. */
  alerts?: AlertView[] | null
}

export interface LabSummary {
  lab: LabId
  display: string
  /** The flagship cell of the like-for-like matrix, priced or not. */
  flagship: MatrixCell | null
  revenue: { view: RevenueProviderView | null; newest: RevenuePeriod | null }
  demand: ProviderShare | null
  spend: SpendProviderView | null
  hiring: {
    view: HiringHistoryProvider | null
    /** Open roles today; null without a feed. */
    now: number | null
    /** Change since the comparison instant, and how many days back that was. */
    delta: number | null
    days: number | null
    /** The series start, when it is younger than the window (hiringChange). */
    since: string | null
    cluster: ClusterSeries | null
  }
  incidents: IncidentProviderView | null
  alerts: AlertView[]
}

export function summarizeLab(lab: LabId, input: LabInputs): LabSummary {
  const revenue = input.revenue?.providers.find((p) => p.provider === lab) ?? null
  const hiring = input.hiring?.providers.find((p) => p.provider === lab) ?? null
  const hasFeed = hiring !== null && hiring.feed === 'ok' && hiring.total.length > 0
  const change = hasFeed ? hiringChange(hiring.compare, input.hiring!.window_days) : null
  return {
    lab,
    display: LAB_DISPLAY[lab],
    flagship:
      input.prices?.matrix.cells.find((c) => c.provider === lab && c.class === 'flagship') ?? null,
    revenue: { view: revenue, newest: revenue?.periods[0] ?? null },
    demand: input.rankings?.shares.find((s) => s.provider === lab) ?? null,
    spend: input.spend?.providers.find((p) => p.provider === lab) ?? null,
    hiring: {
      view: hiring,
      now: hasFeed ? hiring.total.at(-1)! : null,
      delta: change?.delta ?? null,
      days: change?.days ?? null,
      since: change?.since ?? null,
      cluster: hasFeed ? (hiring.clusters[0] ?? null) : null,
    },
    incidents: input.incidents?.providers.find((p) => p.provider === lab) ?? null,
    alerts: (input.alerts ?? []).filter((a) => alertLabs(a).includes(lab)),
  }
}
