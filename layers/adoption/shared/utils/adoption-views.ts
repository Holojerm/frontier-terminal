// The payload behind the adoption panels (layers/adoption/server/utils/terminal-adoption.ts),
// read from the thesis recipes. Every figure carries its source URL and fetch time.

import type { AgentTrafficRole } from './agent-traffic'

/** One ISO week (Monday to Sunday, UTC) of a daily count, summed. */
export interface AdoptionWeek {
  /** The Monday, YYYY-MM-DD. */
  week: string
  /** Days of the week on record; under 7 is `partial`, and `total` covers only those. */
  days: number
  total: number
  partial: boolean
}

/** One ISO week of a derived download series: a ratio of sums over the days on record. */
export interface AdoptionRatioWeek {
  /** The Monday, YYYY-MM-DD. */
  week: string
  /** Days of the week the ratio rests on. */
  days: number
  value: number
}

export interface AgentPrWeek extends AdoptionWeek {
  /** Any day of the week was counted after the fact, from the PRs that still existed. */
  retrospective: boolean
}

export interface AdoptionData {
  as_of: string | null
  ramp: {
    /** Months, YYYY-MM-01, ascending. */
    months: string[]
    /** `overall` first, then each vendor Ramp reports, by its newest rate. */
    series: { key: string; label: string; lab: LabId | null; values: (number | null)[] }[]
    /** The day the newest release was first stored, and Ramp's own version key. */
    release_seen: string
    data_version: string | null
    source: RecipeCitation
  } | null
  downloads: {
    recipe_id: string
    lab: LabId
    registry: 'npm' | 'PyPI'
    package: string
    kind: 'sdk' | 'agent'
    /** Downloads over the newest 28 days on record, and the 28 before. */
    last_28d: number | null
    prior_28d: number | null
    through: string | null
    /** Every complete week on record, oldest first; the week still running is left out. */
    weekly: AdoptionWeek[]
    /** npm only: downloads ÷ the control index (download-series.ts), as a 28-day window and per week. */
    normalized_last_28d: number | null
    normalized_prior_28d: number | null
    normalized: AdoptionRatioWeek[]
    /** Core SDKs only: the share of the registry’s tracked core SDK downloads, last 28 days and per week. */
    share_28d: number | null
    share: AdoptionRatioWeek[]
    /** Stable ids of this package’s derived series (DOWNLOAD_SERIES), null where it has none. */
    series: { normalized: string | null; share: string | null }
    source: RecipeCitation | null
  }[]
  /** The non-AI npm packages the normalized series are divided by. */
  controls: {
    series_id: string
    base: { from: string; to: string }
    packages: { recipe_id: string; package: string; source: RecipeCitation | null }[]
    /** The index’s mean per week: 1.0 is the base weeks’ registry volume. */
    index: AdoptionRatioWeek[]
    /** Days npm reported zero for every package (stats outages), left out of every series. */
    outage_days: string[]
  }
  agent_prs: {
    recipe_id: string
    lab: LabId
    agent: string
    query: string
    days: { date: string; value: number }[]
    /** Every complete week on record, oldest first; the week still running is left out. */
    weekly: AgentPrWeek[]
    source: RecipeCitation | null
  }[]
  /** Cloudflare Radar's AI-assistant bots: each one's share of that category's requests, per week. */
  agent_traffic: {
    /** Mondays (UTC), YYYY-MM-DD, ascending: every finished week on record. */
    weeks: string[]
    /** The tracked labs' bots by their newest share, then `rest`: every other bot in the category, summed. */
    series: {
      key: string
      label: string
      lab: LabId | null
      /** agent: acts for a user in its own browser. fetcher: loads a page a chat asked for. */
      role: AgentTrafficRole | null
      /** Percent of the category's requests; null where Radar lists no value for the week. */
      values: (number | null)[]
    }[]
    source: RecipeCitation
  } | null
  caveats: {
    ramp: string
    downloads: string
    normalized: string
    share: string
    agent_prs: string
    agent_traffic: string
  }
}

/** Decimals for Ramp shares: two under 1%, so a lab at 0.18% reads apart from one at 0.20%. */
const rampDigits = (...values: number[]) => (values.some((v) => Math.abs(v) < 1) ? 2 : 1)

/** A Ramp share as the panels print it: '0.18%', '12.4%'. */
export const rampPct = (v: number): string =>
  `${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: rampDigits(v), maximumFractionDigits: rampDigits(v) })}%`

/** The change between two Ramp shares in points, at their precision: '+0.04 pp', '−1.2 pp'. */
export function rampChange(now: number, before: number): string {
  const digits = rampDigits(now, before)
  const d = Number((now - before).toFixed(digits))
  const sign = d > 0 ? '+' : d < 0 ? '−' : ''
  return `${sign}${Math.abs(d).toFixed(digits)} pp`
}

/** A stated gap in the Ramp index, under the info control's name when the cell has one. */
const rampAbsent = (reason: string, name?: string): Gap => absent('notDisclosed', reason, name)

/**
 * Why one month of a Ramp series has no share, for the vendor table and rampGap: the index
 * doesn't reach back to the month (`index` below 0), or Ramp leaves the vendor's month
 * blank. Null when the month has a value.
 */
export function rampMonthGap(
  months: readonly string[],
  values: readonly (number | null)[],
  index: number,
  name?: string,
): Gap | null {
  if (index < 0) return rampAbsent('Ramp’s index doesn’t reach back a year yet.', name)
  if ((values[index] ?? null) !== null) return null
  return index === months.length - 1
    ? rampAbsent('Ramp’s newest month is blank.', name)
    : rampAbsent(`Ramp reports no share for ${monthYear(months[index]!)}.`, name)
}

/**
 * Why a lab has no Ramp share, for every page that prints one: the index reports no line
 * for it, or its newest month is blank. Null when the newest month has a value.
 */
export function rampGap(
  ramp:
    | {
        months: readonly string[]
        series: readonly { lab: LabId | null; values: readonly (number | null)[] }[]
      }
    | null
    | undefined,
  lab: LabId,
  display: string,
): Gap | null {
  if (!ramp) return absent('notReadable', NOT_LOADED)
  const name = `Why ${display} has no Ramp share`
  const series = ramp.series.find((s) => s.lab === lab)
  if (!series) return rampAbsent(`The Ramp AI Index reports no line for ${display}.`, name)
  return rampMonthGap(ramp.months, series.values, ramp.months.length - 1, name)
}

export interface RampRow {
  key: string
  label: string
  now: Measured
  year: Measured
  /** The change in points. Its gap is the gap of the month it lacks, the newest first. */
  change: Measured
}

/** One vendor's line of the Ramp table: its newest month, the month a year earlier, the change. */
export function rampRow(
  months: readonly string[],
  s: { key: string; label: string; values: readonly (number | null)[] },
): RampRow {
  const last = months.length - 1
  const side = (index: number, what: string): Measured<number> => {
    const gap = rampMonthGap(months, s.values, index, `Why ${s.label} has no ${what}`)
    return gap ? { value: null, gap } : { value: s.values[index]!, gap: null }
  }
  const now = side(last, 'share in the newest month')
  const year = side(last - 12, 'share a year earlier')
  const text = (m: Measured<number>): Measured =>
    m.gap ? m : { value: rampPct(m.value), gap: null }
  const missing = now.gap ?? year.gap
  return {
    key: s.key,
    label: s.label,
    now: text(now),
    year: text(year),
    change: missing
      ? { value: null, gap: { ...missing, name: `Why ${s.label} has no change` } }
      : { value: rampChange(now.value!, year.value!).replace(' pp', ''), gap: null },
  }
}
