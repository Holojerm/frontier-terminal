import type { LabId, Prov, SourceRef, Stamp } from '../../../core/shared/types/common'
import type { GapLabel } from '../../../core/shared/utils/empty-states'

/** One posted incident, as the vendor's own feed states it. */
export interface IncidentView extends Prov {
  entity_key: string
  source_id: string
  provider: LabId
  incident_id: string
  title: string
  /** Vendor vocabulary, verbatim: Statuspage none/minor/major/critical; Google low/medium/high.
   * null where the feed publishes none (Anthropic's Atom history): never inferred. */
  impact: string | null
  status: string
  started_at: string
  /** null while the incident is open. */
  resolved_at: string | null
  /** Statuspage component names / Google affected_products titles. */
  components: string[]
  incident_url: string
}

export interface IncidentProviderView {
  provider: LabId
  display: string
  /** no_public_feed: an audited cut; no_rows: feed registered, nothing parsed yet. */
  feed: 'ok' | 'no_public_feed' | 'no_rows'
  /** Set for no_public_feed: which of the four gap labels the cut states. */
  gap?: GapLabel
  /** Set for no_public_feed: the audit verdict, never a number. */
  reason: string | null
  /** The audit's caveat for the feed (e.g. Google's product filter), in its own words. */
  caveat: string | null
  /**
   * Where this lab's windows count back from: its feed's last successful read
   * (its newest snapshot if never read, the payload's window_to with neither).
   * Null for an audited cut.
   */
  window_to: string | null
  /** Incidents started inside the window_days to window_to. */
  last_window: number
  /** Incidents started in the window_days before that. */
  prior_window: number
  /** Minutes in the newest window with at least one incident open; overlaps count once. */
  minutes_open_last_window: number
  /** Median length in minutes of the newest window's incidents that state both ends; null with none. */
  median_minutes_last_window: number | null
  /** Currently open (resolved_at null), newest first. */
  open: IncidentView[]
  /** Earliest started_at held for this provider: where the count's history begins. */
  coverage_from: string | null
  sources: SourceRef[]
}

/**
 * One product a lab's status page files incidents under by name (STATUS_PRODUCTS):
 * the lab's windows, counted over the incidents that name the product's components.
 */
export interface IncidentProductView {
  key: string
  provider: LabId
  display: string
  /** The vendor's component names counted here, as its feed prints them; empty with none seen yet. */
  components: string[]
  /** The lab's own anchor (IncidentProviderView.window_to); null before its feed's first read. */
  window_to: string | null
  last_window: number
  prior_window: number
  minutes_open_last_window: number
  median_minutes_last_window: number | null
  /** Currently open, newest first. */
  open: IncidentView[]
  /**
   * Earliest start among the lab's incidents that name any component: where this
   * count's history begins. Later than the lab's own coverage_from where the feed's
   * components were first read later (OpenAI's, 2026-12-20). Null with none.
   */
  coverage_from: string | null
  sources: SourceRef[]
}

/**
 * One product group of a lab's status page (STATUS_SURFACES), counted as a product is.
 * An incident counts in every group it names. The `none` row is the lab's incidents
 * since coverage_from that name no component in any group.
 */
export interface IncidentSurfaceView extends IncidentProductView {
  /** api: the developer API. app: the lab's own apps and tools. none: no group named. */
  surface: 'api' | 'app' | 'none'
  /** The group as the vendor's status page labels it; null for the `none` row. */
  group: string | null
}

export interface IncidentsData extends Stamp {
  /** The freshest lab's window_to, or computed_at before any read: where the incident list counts back from. Each lab's counts use its own. */
  window_to: string
  window_days: number
  history_days: number
  providers: IncidentProviderView[]
  /** The agent products the status pages name as components, in STATUS_PRODUCTS order. */
  products: IncidentProductView[]
  /** Each grouped lab's incidents by API and app group, then its `none` row, in STATUS_SURFACES order. */
  surfaces: IncidentSurfaceView[]
  /** Every incident started inside history_days, all providers, newest first. */
  incidents: IncidentView[]
  /** Null while neither our reads nor the backfill (scripts/wayback-backfill.ts --axis status) hold anything. */
  monthly: IncidentMonthlyView | null
}

/**
 * One lab's incidents per month: the Internet Archive's copies of its status feed before
 * our first read, our own reads since, an incident in both counted once.
 */
export interface IncidentMonthlyLab {
  provider: LabId
  display: string
  /** Per IncidentMonthlyView.months: incidents that started that month; null where no read reaches any of it. */
  counts: (number | null)[]
  /**
   * Per month, the share of it (0 to 1) some read reaches: a copy from its oldest listed
   * start to the moment the Archive took it, our reads from the oldest start they hold to
   * last_read. The month last_read falls in is under 1 until it ends.
   */
  covered: number[]
  /** Copies read and skipped (archive_captures, axis status). */
  copies: number
  skipped: number
  /** Distinct incidents counted, all months. */
  incidents: number
  /** Of them and of those our reads also hold, how many a copy listed. */
  archived_incidents: number
  first_copy: string | null
  last_copy: string | null
  /** Stretches of at least a day before last_read that no read reaches. */
  holes: { from: string; until: string }[]
  /** Our first read of the feed (YYYY-MM-DD): earlier months come from copies, or from what that read still listed. */
  live_from: string | null
  /** Our last successful read of the feed; null with none yet. */
  last_read: string | null
  /** Each archived feed read, and the Internet Archive's list of its copies. */
  feeds: { url: string; archive_url: string }[]
}

/** Incidents per lab per month, from the Internet Archive's copies and then our own reads. */
export interface IncidentMonthlyView {
  /** YYYY-MM, ascending, from the first month any read reaches to the month of the newest read. */
  months: string[]
  labs: IncidentMonthlyLab[]
  /** Stretches the Archive holds no copy of, and why. Our own reads reach into some: holes has what nothing reaches. */
  gaps: { provider: LabId; display: string; from: string; until: string; reason: string }[]
  /** Labs with a live feed and no archived history we read, and why. */
  not_covered: { provider: LabId; display: string; reason: string }[]
  method: string
}
