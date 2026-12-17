/** A model as Epoch's Capabilities Index scores it. */
export interface CapabilityPoint {
  model: string
  /** The tracked lab Epoch credits it to; null for any other developer. */
  lab: LabId | null
  organization: string
  /** Release date, as Epoch records it. */
  released: string
  eci: number
}

/**
 * Where a release sat against the closed frontier on its day: `ahead` when its
 * whole credible interval is above the best closed score released before it,
 * `behind` when the whole interval is below, `at` when the interval spans it.
 * `first` when no closed model in Epoch's file was released before it.
 */
export type FrontierPosition = 'ahead' | 'at' | 'behind' | 'first'

/**
 * How a capability row met its price row. `name`: a price row spells this model, or this
 * snapshot of it. `undated`: a dated snapshot read from the lab's undated row, as the
 * newest snapshot on the index. `alias`: no row carries its version, and it is the newest
 * release of a line the lab sells under an unversioned name. `curated`: a hand-kept entry.
 */
export type PriceMatch = 'name' | 'undated' | 'alias' | 'curated'

/**
 * Why a capability row has no price row. `no_price_list`: we read no price from this lab.
 * `unpriced`: the lab lists the model with no standard-tier price. `preview`: a preview or
 * beta the lab has no row for. `earlier_release`: the only row its name reaches is undated
 * or unversioned, and a later release on the index holds it. `no_api`: Epoch lists it as
 * unreleased or hosted with no API. `open_weights`: open weights the lab doesn't sell
 * under this name. `unlisted`: an API model with no row in the price list we read.
 */
export type PriceGap =
  | 'no_price_list'
  | 'unpriced'
  | 'preview'
  | 'earlier_release'
  | 'no_api'
  | 'open_weights'
  | 'unlisted'

/** The join from a capability row to the price catalog: exactly one of the key and the gap is set. */
export interface PriceLink {
  /** The `entity_key` of the standard-tier price row in /api/prices; null when there is none. */
  price_key: string | null
  price_match: PriceMatch | null
  price_gap: PriceGap | null
}

/** One tracked lab's model with its gap to the closed frontier at release. */
export interface CapabilityRow extends CapabilityPoint, PriceLink {
  lab: LabId
  /** The credible interval; null for Epoch's anchor models, whose scores are fixed. */
  ci_low: number | null
  ci_high: number | null
  weights: 'open' | 'closed' | 'other'
  /** Epoch's own words for the access: "API access", "Open weights (unrestricted)". */
  accessibility: string
  /** The best closed model released before this one; null when there was none. */
  frontier: CapabilityPoint | null
  position: FrontierPosition
  /**
   * The first closed model that scored at least as high, released on or
   * before this one. null when none did.
   */
  matched_by: CapabilityPoint | null
  /** Days from matched_by's release to this one's; null without a match. */
  lag_days: number | null
  /**
   * True when matched_by is the earliest closed model in Epoch's file, so the
   * closed frontier may have reached the score earlier than the file shows.
   */
  lag_is_floor: boolean
}

/** One tracked lab's best-scoring and newest model. */
export interface CapabilityLab {
  lab: LabId
  best: CapabilityRow
  /** The newest release; of several released the same day, the best-scoring. */
  newest: CapabilityRow
}

export interface CapabilityData extends Stamp {
  /** The newest read of Epoch's file; null before the first. */
  source: RecipeCitation | null
  license: string
  /** Every model in the file, every developer: how many and the release dates they span. */
  coverage: { models: number; from: string; to: string } | null
  /** The best closed and best open score in the file today. */
  frontier: { closed: CapabilityPoint | null; open: CapabilityPoint | null }
  /** Best score to date on each release date, closed and open, ascending: the two frontier lines. */
  series: { date: string; closed: number | null; open: number | null }[]
  labs: CapabilityLab[]
  /** The tracked labs' models, newest release first. */
  rows: CapabilityRow[]
  method: string
  /** How price_key is matched, and what it never does. */
  price_method: string
  caveat: string
}
