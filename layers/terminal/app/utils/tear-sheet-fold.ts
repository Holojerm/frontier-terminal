// What the tear sheet leaves out. Paper has no popover, so a gap used to print its reason as a
// paragraph, and a thin lab's sheet was half explanation. Instead, every figure, price class
// or block the sheet has nothing for is dropped and named once, in one "Not covered for <lab>"
// line at the top, the lab page's rule. Each reason stays behind the lab page's ⓘ and in the
// method on /data.

/** One thing the sheet leaves out, and the footnotes its gap rested on (sites at 0 MW). */
export interface SheetFolded {
  label: string
  refs: number[]
}

export type SheetBlock =
  | 'companies'
  | 'exposure'
  | 'boards'
  | 'calls'
  | 'revenue'
  | 'truth'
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
  const first = label.split(' ')[0] ?? ''
  return /[A-Z]/.test(first.slice(1)) ? label : label.charAt(0).toLowerCase() + label.slice(1)
}

const refsOf = (f: Pick<SheetFigure, 'ref' | 'refs'>) =>
  [f.ref, ...(f.refs ?? [])].filter((n): n is number => n !== null)

/** Whether a figure prints on the sheet: a value, or nothing and folded. */
export const sheetShows = (f: Pick<SheetFigure, 'value'>) => f.value !== null

export function foldSheet(sheet: TearSheet): SheetFold {
  const folded: SheetFolded[] = []
  const fold = (label: string, refs: number[] = []) => folded.push({ label, refs })
  /** Folds each empty figure under its name; true when any figure is left. */
  const figures = (pairs: [SheetFigure, string?][]) => {
    for (const [f, name] of pairs) if (!sheetShows(f)) fold(name ?? midSentence(f.label), refsOf(f))
    return pairs.some(([f]) => sheetShows(f))
  }

  const tied = sheet.listed.rows.length > 0
  if (!tied) fold('listed companies')
  const companies = figures([[sheet.power, 'data-center power']]) || tied

  const exposure = sheet.exposure.lines.length > 0
  if (!exposure) fold('hyperscaler filings')
  // With no tied company, the line already says why there is no board or call to read.
  const boards = sheet.boards.rows.length > 0
  if (!boards && tied) fold('hiring at listed companies')
  const calls = sheet.calls.rows.length > 0
  if (!calls && tied) fold('earnings-call guidance')

  const revenue = sheet.revenue.lines.length > 0
  if (!revenue) fold('SEC revenue')
  const truth = sheet.truth.gap === null
  if (!truth) fold('press reports against filings')

  const demand = figures([
    [sheet.demand, 'OpenRouter share'],
    [sheet.spend, 'implied spend share'],
    ...sheet.adoption.map((f): [SheetFigure] => [f]),
    [sheet.tokens, 'stated token volume'],
  ])
  const downloads = sheet.downloads.rows.length > 0
  if (!downloads) fold('package downloads')

  const prices = sheet.prices.filter((p) => p.gap === null)
  const unpriced = sheet.prices.filter((p) => p.gap !== null)
  if (unpriced.length) {
    const classes = andList(unpriced.map((p) => p.label.toLowerCase()))
    fold(`${classes} price${unpriced.length > 1 ? 's' : ''}`)
  }
  // The capability figure shares the new-SKU block, which always prints its reading.
  figures([[sheet.capability, 'capability index']])

  const hiring = figures([[sheet.hiring, 'open roles']])
  const pay = sheet.pay.rows.length > 0
  if (!pay) fold('posted pay')

  const operations = figures([
    [sheet.incidents, 'public status feed'],
    [sheet.probes, 'latency probes'],
    [sheet.disclosures, 'disclosure index'],
  ])
  const limits = sheet.limits.rows.length > 0
  if (!limits) fold('rate limits')

  return {
    show: {
      companies,
      exposure,
      boards,
      calls,
      revenue,
      truth,
      demand,
      downloads,
      // A price matrix that didn't load says so, so the block stays.
      prices: prices.length > 0 || sheet.prices.length === 0,
      hiring,
      pay,
      operations,
      limits,
    },
    prices,
    folded,
  }
}
