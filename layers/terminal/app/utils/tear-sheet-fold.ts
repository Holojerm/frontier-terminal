// What the tear sheet leaves out. Paper has no popover, so a gap used to print its reason as a
// paragraph, and a thin lab's sheet was half explanation. Instead, every figure, price class
// or block the sheet has nothing for is dropped and named once, in one line at the top, under
// the gap label it carries (empty-states.ts): "Not covered: …; None filed: …". Each reason stays
// behind the lab page's ⓘ and in the method on /data.

import { EMPTY, gapLabel, type GapLabel } from '#layers/core/shared/utils/empty-states'

/** One thing the sheet leaves out, and the footnotes its gap rested on (sites at 0 MW). */
export interface SheetFolded {
  label: string
  refs: number[]
  /** Which of the four gaps it is; the line groups by it. */
  title: GapLabel
}

/** The folded items grouped by label, in EMPTY's order, each group in sheet order. */
export function foldedGroups(items: readonly SheetFolded[]) {
  return Object.values(EMPTY)
    .map((title) => ({ title, items: items.filter((i) => i.title === title) }))
    .filter((g) => g.items.length > 0)
}

export type SheetBlock =
  | 'companies'
  | 'exposure'
  | 'boards'
  | 'calls'
  | 'revenue'
  | 'truth'
  | 'rounds'
  | 'demand'
  | 'downloads'
  | 'prices'
  | 'hiring'
  | 'pay'
  | 'operations'
  | 'limits'

export interface SheetFold {
  /** Whether each block has anything left to print. */
  show: Record<SheetBlock, boolean>
  /** The price classes with a price; the rest are folded. */
  prices: SheetPrice[]
  folded: SheetFolded[]
}

/** A figure label mid-sentence: 'Stated token volume' → 'stated token volume', 'OpenRouter share' kept. */
export function midSentence(label: string): string {
  // gap-check-ignore: the first word of a label, not a figure.
  const first = label.split(' ')[0] ?? ''
  return /[A-Z]/.test(first.slice(1)) ? label : label.charAt(0).toLowerCase() + label.slice(1)
}

const refsOf = (f: Pick<SheetFigure, 'ref' | 'refs'>) =>
  [f.ref, ...(f.refs ?? [])].filter((n): n is number => n !== null)

/** Whether a figure prints on the sheet: a value, or nothing and folded. */
export const sheetShows = (f: Pick<SheetFigure, 'value'>) => f.value !== null

export function foldSheet(sheet: TearSheet): SheetFold {
  const folded: SheetFolded[] = []
  const fold = (label: string, title: string | null | undefined, refs: number[] = []) =>
    folded.push({ label, refs, title: gapLabel(title) })
  /** Folds each empty figure under its name; true when any figure is left. */
  const figures = (pairs: [SheetFigure, string?][]) => {
    for (const [f, name] of pairs)
      if (!sheetShows(f)) fold(name ?? midSentence(f.label), f.gap?.title, refsOf(f))
    return pairs.some(([f]) => sheetShows(f))
  }

  const tied = sheet.listed.rows.length > 0
  if (!tied) fold('listed companies', sheet.listed.gap?.title ?? EMPTY.noneFiled)
  const companies = figures([[sheet.power, 'data-center power']]) || tied

  const exposure = sheet.exposure.lines.length > 0
  if (!exposure) fold('hyperscaler filings', EMPTY.noneFiled)
  // With no tied company, the line already says why there is no board or call to read.
  const boards = sheet.boards.rows.length > 0
  if (!boards && tied) fold('hiring at listed companies', EMPTY.notCovered)
  const calls = sheet.calls.rows.length > 0
  if (!calls && tied) fold('earnings-call guidance', EMPTY.notCovered)

  const revenue = sheet.revenue.lines.length > 0
  if (!revenue) fold('SEC revenue', sheet.revenue.gap?.title)
  const truth = sheet.truth.gap === null
  if (!truth) fold('press reports against filings', sheet.truth.gap?.title)

  // No round reported is no gap: most labs and every listed company raise none in the press.
  const rounds = sheet.rounds.length > 0

  const demand = figures([
    [sheet.demand, 'OpenRouter share'],
    [sheet.spend, 'implied spend share'],
    ...sheet.adoption.map((f): [SheetFigure] => [f]),
    [sheet.tokens, 'stated token volume'],
  ])
  const downloads = sheet.downloads.rows.length > 0
  if (!downloads) fold('package downloads', sheet.downloads.gap?.title)

  const prices = sheet.prices.filter((p) => p.gap === null)
  const unpriced = sheet.prices.filter((p) => p.gap !== null)
  // One item per label: a class the page doesn't name and one we can't read are different gaps.
  for (const title of new Set(unpriced.map((p) => gapLabel(p.gap?.title)))) {
    const these = unpriced.filter((p) => gapLabel(p.gap?.title) === title)
    const classes = andList(these.map((p) => p.label.toLowerCase()))
    fold(`${classes} price${these.length > 1 ? 's' : ''}`, title)
  }
  // The capability figure shares the new-SKU block, which always prints its reading.
  figures([[sheet.capability, 'capability index']])

  const hiring = figures([[sheet.hiring, 'open roles']])
  const pay = sheet.pay.rows.length > 0
  if (!pay) fold('posted pay', sheet.pay.gap?.title)

  const operations = figures([
    [sheet.incidents, 'public status feed'],
    [sheet.probes, 'latency probes'],
    [sheet.disclosures, 'disclosure index'],
  ])
  const limits = sheet.limits.rows.length > 0
  if (!limits) fold('rate limits', sheet.limits.gap?.title)

  return {
    show: {
      companies,
      exposure,
      boards,
      calls,
      revenue,
      truth,
      rounds,
      demand,
      downloads,
      // A price matrix that didn't load says so, so the block stays.
      prices: prices.length > 0 || sheet.catalog.length > 0 || sheet.prices.length === 0,
      hiring,
      pay,
      operations,
      limits,
    },
    prices,
    folded,
  }
}
