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
