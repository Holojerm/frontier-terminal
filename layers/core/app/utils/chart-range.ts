// One date range for every time-series chart on a page (`?range=`), and the CSV a chart
// downloads. The range counts back from each chart's own newest point, not from the clock, so
// a chart whose feed lags still shows its last three months rather than a blank.

export const CHART_RANGES = [
  { value: '3m', label: '3M', name: 'Last 3 months', days: 92 },
  { value: '6m', label: '6M', name: 'Last 6 months', days: 183 },
  { value: '1y', label: '1Y', name: 'Last year', days: 366 },
  { value: 'all', label: 'All', name: 'Everything on record', days: null },
] as const

export type ChartRange = (typeof CHART_RANGES)[number]['value']

export const RANGE_PARAM = 'range'

/** The range a query value names; anything else is everything on record. */
export function parseRange(q: unknown): ChartRange {
  const v = Array.isArray(q) ? q[0] : q
  return CHART_RANGES.find((r) => r.value === v)?.value ?? 'all'
}

export const rangeDays = (r: ChartRange): number | null =>
  CHART_RANGES.find((c) => c.value === r)?.days ?? null

const dayOf = (v: string) => Date.parse(`${v.slice(0, 10)}T00:00:00Z`)

/**
 * The first column inside the range, keeping at least two so a line can still be drawn.
 * Columns that aren't dates are never cut on: a chart that has no dated column shows
 * everything, since a range must never throw while a page renders.
 */
export function rangeStart(x: readonly string[], days: number | null): number {
  if (days === null || x.length < 3) return 0
  const newest = x.findLast((v) => Number.isFinite(dayOf(v)))
  if (newest === undefined) return 0
  const cutoff = new Date(dayOf(newest) - days * DAY_MS).toISOString().slice(0, 10)
  const i = x.findIndex((v) => Number.isFinite(dayOf(v)) && v.slice(0, 10) >= cutoff)
  return Math.min(Math.max(0, i), x.length - 2)
}

/** The chart's columns and series cut to the range. */
export function clipChart<S extends { values: readonly (number | null)[] }>(
  x: readonly string[],
  series: readonly S[],
  days: number | null,
): { x: string[]; series: S[] } {
  const start = rangeStart(x, days)
  if (start === 0) return { x: [...x], series: [...series] }
  return {
    x: x.slice(start),
    series: series.map((s) => ({ ...s, values: s.values.slice(start) }) as S),
  }
}

/** One chart's data as the CSV holds it: columns and the series over them. */
export interface CsvTable {
  x: readonly string[]
  series: readonly { label: string; values: readonly (number | null)[] }[]
}

const cell = (v: string) => (/[",\n#]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)

/**
 * A CSV of one or more charts, merged on their dates: one row per date, one column per
 * series, then the license that row is under (rowLicense). An empty cell is no data, never
 * zero. Lines starting `#` above the header carry the title, the page and the credits.
 *
 * A chart can't tell when a row was first published here (an archived copy is dated years
 * before we read it), so a row older than the window is labelled with the history license
 * and the split's exception is stated above the header rather than claimed per row.
 */
export function chartCsv(opts: {
  title: string
  pageUrl: string
  credits: readonly string[]
  tables: readonly CsvTable[]
  windowStart: string
}): string {
  const columns = opts.tables.flatMap((t) => t.series.map((s) => s.label))
  const rows = new Map<string, (number | null)[]>()
  let offset = 0
  for (const t of opts.tables) {
    t.x.forEach((x, i) => {
      let row = rows.get(x)
      if (!row) rows.set(x, (row = Array<number | null>(columns.length).fill(null)))
      t.series.forEach((s, k) => (row![offset + k] = s.values[i] ?? null))
    })
    offset += t.series.length
  }
  const lines = [
    `# ${opts.title}`,
    `# ${opts.pageUrl}`,
    ...opts.credits.map((c) => `# ${c}`),
    '# An empty cell is no data, not zero.',
    `# license: ${DATA_LICENSE.short} for rows from ${opts.windowStart} on; older rows ${HISTORY_LICENSE.short}, except what we first published before ${LICENSE_SPLIT_EFFECTIVE}, which stays ${DATA_LICENSE.short}.`,
    ['date', ...columns, 'license'].map(cell).join(','),
  ]
  for (const [date, values] of [...rows.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const day = date.slice(0, 10)
    const license = rowLicense(day, null, opts.windowStart).short
    lines.push(
      [date, ...values.map((v) => (v === null ? '' : String(v))), license].map(cell).join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

/** A file name from a chart's title: lowercase words joined by hyphens. */
export function csvFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)
  return `${slug || 'chart'}.csv`
}
