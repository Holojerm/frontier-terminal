import type { LabId, Prov, ProviderId, Stamp } from '../../../core/shared/types/common'
import type { SnapshotStamp, SourceRunStamp } from '../../../core/shared/types/coverage'

export interface ProviderShare {
  provider: ProviderId
  display: string
  /** Tokens routed in the share window; 0 when `listed` is false, which means unmeasured. */
  tokens: number
  /** False when none of the lab's models made OpenRouter's daily top 50 on any day of the
   * window. The feed folds those into its vendorless `other` row, so the lab's tokens are
   * unknown, not zero. */
  listed: boolean
  /** 0..1 of the window's total across every provider; null when the window is empty or the
   * lab is not listed. */
  share: number | null
  prior_tokens: number
  prior_share: number | null
  /** share minus prior_share, in percentage points; null when either side is missing. */
  delta_pp: number | null
}

export interface TopModel extends Prov {
  provider: ProviderId
  model_permaslug: string
  /** Tokens in the share window. */
  tokens: number
  /** 0..1 of the provider's own window tokens. */
  share_of_provider: number | null
}

export interface ProviderTopModels {
  provider: LabId
  display: string
  models: TopModel[]
}

export interface RankingDay {
  date: string
  tokens: Record<ProviderId, number>
  total: number
}

/** One ISO week (Monday to Sunday, UTC) of the whole stored history. */
export interface RankingWeek {
  /** The week's Monday. */
  week: string
  /** First and last day present in the week; a partial week shares over the days it has. */
  from: string
  to: string
  /** Days present, 1..7. */
  days: number
  tokens: Record<ProviderId, number>
  total: number
  /** 0..1 of the week's total across every provider, `other` included, as ProviderShare.share;
   * null for a lab with no row that week (below OpenRouter's top-50 cut, not zero). */
  share: Record<ProviderId, number | null>
}

/** One UTC calendar month of the long-run read. */
export interface RankingMonth {
  /** The month's first day. */
  month: string
  /** First and last day present in the month. */
  from: string
  to: string
  /** Days present; fewer than days_in_month means the month is running or has days missing. */
  days: number
  days_in_month: number
  tokens: Record<ProviderId, number>
  total: number
  share: Record<ProviderId, number | null>
  /** Newest month only, while it runs and once it has MIN_PROJECTION_DAYS: each lab's tokens
   * at the daily average of the days present, over the whole month. A straight line, not a
   * forecast. Null otherwise. */
  projected: Record<ProviderId, number> | null
  projected_total: number | null
}

export interface DateWindow {
  from: string
  to: string
}

export interface RankingsCoverage {
  /** Distinct UTC days in the store. */
  days: number
  first_date: string | null
  last_date: string | null
  /** The newest SHARE_WINDOW_DAYS days present, and the SHARE_WINDOW_DAYS before them. */
  window: DateWindow | null
  prior_window: DateWindow | null
}

export interface RankingsData extends Stamp {
  /** ok: rows exist. not_configured: the newest run was skipped for want of the key. no_rows: registered, nothing parsed yet. */
  status: 'ok' | 'not_configured' | 'no_rows'
  source: {
    source_id: string
    label: string
    url: string
    caveat: string | null
    license: string | null
    last_run: SourceRunStamp | null
    newest_snapshot: SnapshotStamp | null
  }
  /** The newest fetch of the feed — null only before the first successful fetch. */
  provenance: Prov | null
  meta: {
    /** OpenRouter's meta.as_of for the newest parsed payload. */
    as_of: string | null
    /** The required CC BY 4.0 citation, as_of filled in. */
    citation: string | null
    coverage: RankingsCoverage
  }
  shares: ProviderShare[]
  top_models: ProviderTopModels[]
  series: RankingDay[]
  /** Every stored month, oldest first; the newest carries the month-to-date projection. */
  monthly: RankingMonth[]
  /** Every stored week, oldest first: the long-run share per lab. */
  weekly: RankingWeek[]
  /** The share window's shares folded by where each lab is based (shared/utils/regions.ts). */
  regions: RegionShare[]
  /** `weekly` folded the same way. */
  weekly_regions: RegionWeek[]
}

/** Where a lab is based: the US, China or the EU; `other` is the untracked labs' tokens. */
export type LabRegion = 'us' | 'china' | 'eu'
export type ShareRegion = LabRegion | 'other'

/** One region's share of OpenRouter tokens over the share window, as ProviderShare. */
export interface RegionShare {
  region: ShareRegion
  display: string
  /** The tracked labs folded into it; empty for `other`. */
  labs: LabId[]
  tokens: number
  share: number | null
  prior_tokens: number
  prior_share: number | null
  delta_pp: number | null
}

/** One stored week folded by region, as RankingWeek. */
export interface RegionWeek {
  week: string
  from: string
  to: string
  days: number
  share: Record<ShareRegion, number | null>
}
