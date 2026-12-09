// The four ways a figure can be absent, worded once so every page says the same thing
// (DESIGN.md › Empty states and gaps). A real zero is a figure: it prints as 0, never as a gap.
// Each label says whose side the absence is on, and the reason behind it names the source.

export const EMPTY = {
  /**
   * We don't track this axis for this entity: no source we read covers it (Meta posts no
   * public job feed; we don't probe Mistral). The panel or row is hidden, and one
   * `notCoveredLine` per tab or page names them all.
   */
  notCovered: 'Not covered',
  /** A filer we read has filed no such figure: OpenAI is private and files no revenue. */
  noneFiled: 'None filed',
  /**
   * A source we read doesn't state it: a price page that names no flagship, a board that
   * labels no infrastructure department, an index that scores no model of this lab.
   */
  notDisclosed: 'Not disclosed',
  /**
   * The source states it, but we can't read it: a price table drawn by scripts, a feed
   * fetched with no row parsed yet, a request that failed.
   */
  notReadable: 'Not readable',
} as const

export type GapLabel = (typeof EMPTY)[keyof typeof EMPTY]

const LABELS: readonly string[] = Object.values(EMPTY)

export const isGapLabel = (t: string | null | undefined): t is GapLabel =>
  t != null && LABELS.includes(t)

/** A gap's label, or Not covered for a gap that states none (a block with nothing to show). */
export const gapLabel = (t: string | null | undefined): GapLabel =>
  isGapLabel(t) ? t : EMPTY.notCovered

export type GapKind = keyof typeof EMPTY

/**
 * Why a figure is absent, as a fact a page reads instead of deciding: which of the four it
 * is, and the reason shown behind the info control. A resolver in the layer that owns the
 * dataset returns it for an entity (revenueGap, demandGap, powerGap), so two pages that
 * print the same absent figure cannot word it two ways.
 */
export interface Gap {
  title: GapLabel
  /** One line saying why, naming the source. Null only when nothing is known but the kind. */
  reason: string | null
  /** The info control's accessible name: 'Why OpenAI has no SEC revenue'. */
  name?: string
}

/**
 * A figure that is either a value or a stated gap, never neither and never a stand-in. A
 * cell typed this way cannot carry a missing value as 0, '' or a dash: with no value it
 * has to say which gap applies. `TerminalMeasured` renders it.
 */
export type Measured<T = string> = { value: T; gap: null } | { value: null; gap: Gap }

/** A gap of one kind: `absent('noneFiled', 'No SEC filing reports this lab’s revenue.')`. */
export const absent = (kind: GapKind, reason: string | null = null, name?: string): Gap =>
  name === undefined ? { title: EMPTY[kind], reason } : { title: EMPTY[kind], reason, name }

/**
 * A figure from its resolver: the gap when there is one, else the value. `value` runs only
 * when there is no gap, so it may read what the resolver just proved present.
 */
export const measured = <T>(gap: Gap | null, value: () => T): Measured<T> =>
  gap ? { value: null, gap } : { value: value(), gap: null }

/** True for a `Measured`, so a table cell can tell one from a plain value. */
export const isMeasured = (v: unknown): v is Measured<unknown> =>
  typeof v === 'object' && v !== null && 'gap' in v && 'value' in v

/** What a figure says when its payload didn't load: the request failed, so nothing was read. */
export const NOT_LOADED = 'The figure didn’t load.'

/** One axis a page has no source for, and why. */
export interface NotCoveredItem {
  /** What is missing, lower-case unless a name: 'SEC filings', 'public job feed'. */
  label: string
  reason?: string | null
}

/** 'Not covered for Mistral: SEC filings, public job feed.' Null when nothing is missing. */
export function notCoveredLine(entity: string, items: readonly NotCoveredItem[]): string | null {
  if (items.length === 0) return null
  return `${EMPTY.notCovered} for ${entity}: ${items.map((i) => i.label).join(', ')}.`
}
