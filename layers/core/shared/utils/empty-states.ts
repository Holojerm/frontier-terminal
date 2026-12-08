// The three ways a figure can be absent, worded once so every page says the
// same thing (DESIGN.md › Empty states and gaps):
//
//   1. A real zero is a figure: it prints as 0, never as a gap.
//   2. Not covered: we have no source for this entity on this axis (Mistral
//      files nothing with the SEC; Meta posts no public job feed). The panel or
//      row is hidden, and one `notCoveredLine` per tab or page names them all.
//   3. Not yet: the source exists and is read, but has nothing for this period
//      or entity so far. It states which: filed, published or read.

export const EMPTY = {
  /** Lead word of the one line naming every axis this page has no source for. */
  notCovered: 'Not covered',
  /** A filer that has not filed this figure yet. */
  notFiled: 'Not filed yet',
  /** A source that has not published this figure yet. */
  notPublished: 'Not published yet',
  /** A source we fetch but have not read a row from yet. */
  notRead: 'Not read yet',
} as const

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
