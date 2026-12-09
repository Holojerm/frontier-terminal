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

/** One tracked lab's model with its gap to the closed frontier at release. */
export interface CapabilityRow extends CapabilityPoint {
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
  caveat: string
}
