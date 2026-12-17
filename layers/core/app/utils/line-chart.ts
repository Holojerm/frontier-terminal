// The line chart's geometry, kept apart from the component so it can be tested without a DOM.

/** 12px monospaced labels set 0.6em a character. */
export const CHART_LABEL_CHAR = 7.2

/** Width in px of a 12px label. */
export const chartLabelWidth = (label: string) => Math.ceil(label.length * CHART_LABEL_CHAR)

/**
 * Each column's position on the time axis. A column that isn't a date (a "2026-Q3" key)
 * would put NaN into every coordinate, so when any column fails to parse the columns are
 * spaced evenly by index instead.
 */
export function columnTimes(x: readonly string[]): number[] {
  const t = x.map((v) => Date.parse(v))
  return t.every(Number.isFinite) ? t : x.map((_, i) => i)
}

/**
 * The SVG path of one series; a null breaks the line rather than bridging it. Step-after
 * holds a value flat until the next observation.
 */
export function linePath(
  values: readonly (number | null)[],
  xAt: (i: number) => number,
  yAt: (v: number) => number,
  step = false,
): string {
  const parts: string[] = []
  let open = false
  values.forEach((v, i) => {
    if (v === null || v === undefined) {
      open = false
      return
    }
    const px = xAt(i).toFixed(1)
    const py = yAt(v).toFixed(1)
    if (!open) parts.push(`M${px} ${py}`)
    else parts.push(step ? `H${px} V${py}` : `L${px} ${py}`)
    open = true
  })
  return parts.join(' ')
}

/** Columns whose value has no value beside it on either side: a path draws nothing there. */
export function lonePoints(values: readonly (number | null)[]): number[] {
  const has = (i: number) => values[i] !== null && values[i] !== undefined
  const out: number[] = []
  for (let i = 0; i < values.length; i++) if (has(i) && !has(i - 1) && !has(i + 1)) out.push(i)
  return out
}

/** A y-axis top rounded up to 1, 2, 2.5 or 5 × a power of ten, so its quarter ticks are clean. */
export function chartCeil(v: number): number {
  if (v <= 0) return 1
  const base = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * base) return m * base
  return 10 * base
}

/** The left gutter: room for the widest y tick label, its 6px gap to the axis, and a margin. */
export function yGutter(labels: readonly string[]): number {
  const widest = Math.max(0, ...labels.map(chartLabelWidth))
  return Math.max(40, widest + 6 + 4)
}

export interface XTick {
  i: number
  x: number
  label: string
  anchor: 'start' | 'middle' | 'end'
}

/**
 * Up to five x labels, spread evenly in time (an irregular series would bunch them if spread
 * by index), and as few as the plot's width holds without two labels touching.
 */
export function spreadXTicks(opts: {
  times: readonly number[]
  labels: readonly string[]
  xAt: (i: number) => number
  width: number
  plotWidth: number
  gap?: number
}): XTick[] {
  const { times: t, labels, xAt, width, plotWidth } = opts
  const gap = opts.gap ?? 12
  const n = t.length
  if (n === 0) return []
  const slot = Math.max(...labels.map(chartLabelWidth)) + gap
  const want = Math.max(1, Math.min(5, n, Math.floor(plotWidth / slot) + 1))
  const span = t[n - 1]! - t[0]!
  const idx = new Set<number>()
  for (let k = 0; k < want; k++) {
    const target = t[0]! + (k * span) / Math.max(1, want - 1)
    let best = 0
    for (let i = 1; i < n; i++) if (Math.abs(t[i]! - target) < Math.abs(t[best]! - target)) best = i
    idx.add(best)
  }
  // A centred label at either end ran past the box ("Sep '2"): those anchor to their own edge.
  const ticks = [...idx]
    .sort((a, b) => a - b)
    .map((i): XTick => {
      const x = xAt(i)
      const label = labels[i]!
      const half = chartLabelWidth(label) / 2
      const anchor = x + half > width ? 'end' : x - half < 0 ? 'start' : 'middle'
      return { i, x, label, anchor }
    })
  // Labels of uneven length or clustered columns can still collide. The newest label always
  // stays; the oldest stays when it clears it, and each one between when it clears both
  // neighbours.
  const extent = (k: XTick): [number, number] => {
    const w = chartLabelWidth(k.label)
    return k.anchor === 'start'
      ? [k.x, k.x + w]
      : k.anchor === 'end'
        ? [k.x - w, k.x]
        : [k.x - w / 2, k.x + w / 2]
  }
  const clears = (a: XTick, b: XTick) => extent(b)[0] >= extent(a)[1] + gap / 2
  const last = ticks.at(-1)!
  const kept: XTick[] = []
  for (const k of ticks.slice(0, -1)) {
    const prev = kept.at(-1)
    if ((!prev || clears(prev, k)) && clears(k, last)) kept.push(k)
  }
  kept.push(last)
  return kept
}
