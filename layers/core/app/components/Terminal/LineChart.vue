<script setup lang="ts">
// One line chart as inline SVG from the token layer. Up to three series share one
// y axis; series inks are the accent, the ink and the muted ink, never a second hue
// (DESIGN.md allows one accent per viewport). Every page that renders a chart also
// renders its numbers as a table. The chart cuts itself to the page's range (`?range=`,
// useChartRange) and offers its numbers as CSV and a link to itself.

interface Series {
  id: string
  label: string
  values: (number | null)[]
}

const props = withDefaults(
  defineProps<{
    /** One instant per column, ISO 8601 or YYYY-MM-DD, ascending. */
    x: string[]
    series: Series[]
    /** Step-after: a value holds until the next observation (prices). */
    step?: boolean
    format: (v: number) => string
    /** The y-axis tick text, when it should read shorter than a value (`format` otherwise). */
    tickFormat?: (v: number) => string
    xLabel: (x: string) => string
    /** Accessible name: what is plotted, in one sentence. */
    title: string
    /**
     * A short visible name above the plot, for a chart that shares its panel with tables or
     * other charts. Off by default: a chart alone in a panel or card is named by its heading.
     */
    heading?: string
    /** A dashed level across the plot, labelled: a claim's kill line. */
    rule?: { value: number; label: string }
    /** A dashed vertical line at one of `x`, labelled: the day a SKU was delisted. */
    mark?: { at: string; label: string }
    /** A top for the y-axis shared across a grid of charts, so their heights compare. */
    yMax?: number
    /** Drawing height in px; small multiples draw shorter. */
    height?: number
    /** The hover readout's x text, when the axis ticks read shorter (`xLabel` otherwise). */
    pointLabel?: (x: string) => string
    /** The line saying a break is missing data. Off in a grid of charts, which prints it once. */
    gapNote?: boolean
    /** CSV and link buttons. Off in a grid of charts, which offers them once for the grid. */
    tools?: boolean
    /** Upstream attribution the CSV carries beside ours (a CC BY citation). */
    credit?: string | null
  }>(),
  { step: false, height: 220, gapNote: true, tools: true, credit: null },
)

// The drawing width is the box's own width in CSS pixels, measured on mount, so
// the chart fills its panel and its 12-unit labels stay 12px at any width; a
// fixed viewBox either left wide panels half empty or doubled the label size.
const W = useChartWidth('box')
const H = computed(() => props.height)
// 8 units past the label's own width is the gap to the line.
const END_ROOM = 84
// Room on the right for end labels only when they will be drawn; reserving it
// otherwise left two-series charts 64px narrower than the card.
const endFits = computed(
  () =>
    props.series.length > 1 && props.series.every((s) => chartLabelWidth(s.label) + 8 <= END_ROOM),
)
// The left gutter fits the widest y label ("12,000 MW" clipped in a fixed 56px).
const PAD = computed(() => ({
  l: yGutter(yTicks.value.map((t) => (props.tickFormat ?? props.format)(t))),
  r: endFits.value ? END_ROOM : 20,
  t: 12,
  b: 28,
}))

// Series slot → ink. Fixed by position so a filtered series never repaints
// the survivors.
const INK = ['text-primary', 'text-highlighted', 'text-muted'] as const
// Past the three inks a series keeps the last one and is told apart by its
// stroke: dashed, then dotted.
const DASHES = ['6 4', '2 3'] as const
const dashOf = (k: number) => (k < INK.length ? undefined : DASHES[(k - INK.length) % 2])

const chartRange = useChartRange()
const view = computed(() => clipChart(props.x, props.series, chartRange.days.value))
const xs = computed(() => view.value.x)
const shown = computed(() => view.value.series)
// The accessible name says when the range hides part of what the title spans.
const ariaTitle = computed(() =>
  xs.value.length < props.x.length
    ? `${props.title} (${CHART_RANGES.find((r) => r.value === chartRange.range.value)!.name.toLowerCase()} shown)`
    : props.title,
)

const times = computed(() => columnTimes(xs.value))

// The rule counts toward the range: a kill line off the top of the plot is
// the one line a reader most needs to see.
const extent = computed(() => {
  // A bound the caller didn't set bounds nothing.
  let max = Math.max(0, props.yMax ?? -Infinity, props.rule?.value ?? -Infinity)
  let min = Math.min(0, props.rule?.value ?? Infinity)
  for (const s of shown.value)
    for (const v of s.values) {
      if (v === null) continue
      if (v > max) max = v
      if (v < min) min = v
    }
  return { min, max }
})

// A range that crosses zero (a loss, a fall on a year before) steps in one round
// interval from below zero, so zero is a tick and none reads −$1.25B or −2.5%.
const step = computed(() => {
  const { min, max } = extent.value
  return min < 0 ? niceCeil((max - min) / 4) : null
})

const yMax = computed(() =>
  step.value === null
    ? niceCeil(extent.value.max)
    : Math.max(step.value, Math.ceil(extent.value.max / step.value) * step.value),
)

// Zero unless a value is negative, so the axis still starts at zero.
const yMin = computed(() =>
  step.value === null ? 0 : Math.floor(extent.value.min / step.value) * step.value,
)

/** Round up to 1, 2, 2.5 or 5 × a power of ten, so ticks are clean. */
function niceCeil(v: number): number {
  if (v <= 0) return 1
  const exp = Math.floor(Math.log10(v))
  const base = 10 ** exp
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * base) return m * base
  return 10 * base
}

const xAt = (i: number): number => {
  const inner = W.value - PAD.value.l - PAD.value.r
  const t0 = times.value[0]
  const t1 = times.value.at(-1)
  // No column, or one: the middle of the plot.
  if (t0 === undefined || t1 === undefined || t1 <= t0) return PAD.value.l + inner / 2
  return PAD.value.l + ((times.value[i]! - t0) / (t1 - t0)) * inner
}
const yAt = (v: number): number =>
  PAD.value.t +
  (1 - (v - yMin.value) / (yMax.value - yMin.value)) * (H.value - PAD.value.t - PAD.value.b)

const markX = computed(() => {
  const i = props.mark ? xs.value.indexOf(props.mark.at) : -1
  return i < 0 ? null : xAt(i)
})

const yTicks = computed(() => {
  const st = step.value
  if (st === null) return [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax.value)
  const n = Math.round((yMax.value - yMin.value) / st)
  return Array.from({ length: n + 1 }, (_, i) => yMin.value + i * st)
})

const xTicks = computed(() =>
  spreadXTicks({
    times: times.value,
    labels: xs.value.map((v) => props.xLabel(v)),
    xAt,
    width: W.value,
    plotWidth: W.value - PAD.value.l - PAD.value.r,
  }),
)

const paths = computed(() => shown.value.map((s) => linePath(s.values, xAt, yAt, props.step)))

const lastPoint = (s: Series) => {
  for (let i = s.values.length - 1; i >= 0; i--) {
    const v = s.values[i]
    if (v !== null && v !== undefined) return { x: xAt(i), y: yAt(v) }
  }
  return null
}

// A value with no neighbour draws no path segment, so it gets a dot (the newest has the end dot).
const dots = computed(() =>
  shown.value.map((s) => {
    const last = lastPoint(s)
    return lonePoints(s.values)
      .map((i) => ({ x: xAt(i), y: yAt(s.values[i]!) }))
      .filter((p) => p.x !== last?.x)
  }),
)

// Direct end labels ride the lines when they fit and do not collide; otherwise
// the legend and the readout carry identity (dataviz: never nudge labels
// apart, never clip them). A single line needs none: the title names it.
const endLabels = computed(() => {
  if (!endFits.value) return []
  // A series with no point in the range has no end to label.
  const ends = shown.value.flatMap((s) => {
    const at = lastPoint(s)
    return at ? [{ label: s.label, at }] : []
  })
  for (let a = 0; a < ends.length; a++) {
    for (let b = a + 1; b < ends.length; b++)
      if (Math.abs(ends[a]!.at.y - ends[b]!.at.y) < 16) return []
  }
  return ends
})

// ---- hover readout ---------------------------------------------------------

const svg = ref<SVGSVGElement | null>(null)
const hover = ref<number | null>(null)

function onMove(e: PointerEvent) {
  const el = svg.value
  if (!el || xs.value.length === 0) return
  const rect = el.getBoundingClientRect()
  const px = ((e.clientX - rect.left) / rect.width) * W.value
  let best = 0
  let dist = Infinity
  for (let i = 0; i < xs.value.length; i++) {
    const d = Math.abs(xAt(i) - px)
    if (d < dist) {
      dist = d
      best = i
    }
  }
  hover.value = best
}

const readout = computed(() => {
  const i = hover.value
  if (i === null) return null
  return {
    x: xAt(i),
    left: `${((xAt(i) / W.value) * 100).toFixed(1)}%`,
    flip: xAt(i) / W.value > 0.6,
    label: (props.pointLabel ?? props.xLabel)(xs.value[i]!),
    rows: shown.value.map((s, k) => ({
      ink: INK[k] ?? INK[2],
      dash: dashOf(k),
      label: s.label,
      value: s.values[i] ?? null,
    })),
  }
})
</script>

<template>
  <figure class="space-y-2">
    <p v-if="heading" class="text-sm font-medium text-highlighted">{{ heading }}</p>
    <div
      v-if="shown.length > 1 || tools"
      class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1"
    >
      <figcaption v-if="shown.length > 1" class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-toned">
        <span v-for="(s, k) in shown" :key="s.id" class="inline-flex items-center gap-1.5">
          <span :class="INK[k] ?? INK[2]" aria-hidden="true">
            <svg width="16" height="6" viewBox="0 0 16 6" class="block">
              <line
                x1="0"
                y1="3"
                x2="16"
                y2="3"
                stroke="currentColor"
                stroke-width="2"
                :stroke-dasharray="dashOf(k)"
              />
            </svg>
          </span>
          {{ s.label }}
        </span>
      </figcaption>
      <TerminalChartTools
        v-if="tools"
        class="ml-auto"
        :title="title"
        :tables="[{ x, series }]"
        :credits="[credit]"
      />
    </div>

    <div ref="box" class="relative">
      <svg
        ref="svg"
        :viewBox="`0 0 ${W} ${H}`"
        :height="H"
        preserveAspectRatio="xMinYMid meet"
        class="block w-full"
        role="img"
        :aria-label="ariaTitle"
        @pointermove="onMove"
        @pointerleave="hover = null"
      >
        <!-- Grid and axes: solid hairlines one step off the surface. -->
        <g class="stroke-(--ui-border)" stroke-width="1">
          <line
            v-for="t in yTicks"
            :key="t"
            :x1="PAD.l"
            :x2="W - PAD.r"
            :y1="yAt(t)"
            :y2="yAt(t)"
          />
        </g>
        <g class="fill-(--ui-text-muted) font-mono tabular-nums" font-size="12">
          <text v-for="t in yTicks" :key="t" :x="PAD.l - 6" :y="yAt(t) + 4" text-anchor="end">
            {{ (tickFormat ?? format)(t) }}
          </text>
          <text v-for="t in xTicks" :key="t.i" :x="t.x" :y="H - 8" :text-anchor="t.anchor">
            {{ t.label }}
          </text>
        </g>

        <!-- The rule: dashed, named in words, so it never reads by color alone.
             The name sits below the line (a claim that holds runs above it)
             and wears a halo of the surface, so a series crossing it can't
             strike it through. -->
        <g v-if="rule" class="stroke-(--ui-error) fill-(--ui-error)">
          <line
            :x1="PAD.l"
            :x2="W - PAD.r"
            :y1="yAt(rule.value)"
            :y2="yAt(rule.value)"
            stroke-width="1.5"
            stroke-dasharray="6 4"
          />
          <text
            :x="PAD.l + 4"
            :y="yAt(rule.value) + 16 > H - PAD.b ? yAt(rule.value) - 6 : yAt(rule.value) + 16"
            font-size="12"
            class="stroke-(--ui-bg)"
            stroke-width="4"
            stroke-linejoin="round"
            paint-order="stroke"
          >
            {{ rule.label }}
          </text>
        </g>

        <!-- The mark: dashed and named, like the rule, so it never reads by color alone. -->
        <g v-if="mark && markX !== null" class="stroke-(--ui-text-muted) fill-(--ui-text-muted)">
          <line
            :x1="markX"
            :x2="markX"
            :y1="PAD.t"
            :y2="H - PAD.b"
            stroke-width="1.5"
            stroke-dasharray="6 4"
          />
          <text
            :x="markX - 4"
            :y="PAD.t + 12"
            text-anchor="end"
            font-size="12"
            class="stroke-(--ui-bg)"
            stroke-width="4"
            stroke-linejoin="round"
            paint-order="stroke"
          >
            {{ mark.label }}
          </text>
        </g>

        <!-- Crosshair at the nearest column. -->
        <line
          v-if="readout"
          :x1="readout.x"
          :x2="readout.x"
          :y1="PAD.t"
          :y2="H - PAD.b"
          class="stroke-(--ui-text-dimmed)"
          stroke-width="1"
        />

        <!-- Series: 2px round-joined lines, an 8px end dot with a surface ring. -->
        <g
          v-for="(s, k) in shown"
          :key="s.id"
          :class="INK[k] ?? INK[2]"
          fill="none"
          stroke="currentColor"
        >
          <path
            :d="paths[k]"
            stroke-width="2"
            stroke-linejoin="round"
            :stroke-linecap="dashOf(k) ? 'butt' : 'round'"
            :stroke-dasharray="dashOf(k)"
          />
          <circle
            v-for="(p, n) in dots[k]"
            :key="n"
            :cx="p.x"
            :cy="p.y"
            r="3"
            fill="currentColor"
            stroke="none"
          />
          <template v-if="lastPoint(s)">
            <circle
              :cx="lastPoint(s)!.x"
              :cy="lastPoint(s)!.y"
              r="6"
              class="fill-(--ui-bg)"
              stroke="none"
            />
            <circle
              :cx="lastPoint(s)!.x"
              :cy="lastPoint(s)!.y"
              r="4"
              fill="currentColor"
              stroke="none"
            />
          </template>
          <template v-if="readout && s.values[hover!] !== null && s.values[hover!] !== undefined">
            <circle
              :cx="readout.x"
              :cy="yAt(s.values[hover!]!)"
              r="6"
              class="fill-(--ui-bg)"
              stroke="none"
            />
            <circle
              :cx="readout.x"
              :cy="yAt(s.values[hover!]!)"
              r="4"
              fill="currentColor"
              stroke="none"
            />
          </template>
        </g>

        <g class="fill-(--ui-text-toned)" font-size="12">
          <text
            v-for="e in endLabels"
            :key="e.label"
            :x="e.at.x + 8"
            :y="e.at.y + 4"
          >
            {{ e.label }}
          </text>
        </g>
      </svg>

      <!-- Readout: values lead, series names follow. Hover-only by design; the
           page's table is the keyboard-reachable twin. -->
      <div
        v-if="readout"
        aria-hidden="true"
        class="pointer-events-none absolute top-2 rounded border border-default bg-elevated px-3 py-2 text-xs shadow-sm"
        :class="readout.flip ? '-translate-x-full' : ''"
        :style="{ left: readout.left, marginLeft: readout.flip ? '-8px' : '8px' }"
      >
        <p class="text-toned">{{ readout.label }}</p>
        <p v-for="r in readout.rows" :key="r.label" class="flex items-center gap-2">
          <span :class="r.ink" aria-hidden="true">
            <svg width="12" height="4" viewBox="0 0 12 4" class="block">
              <line
                x1="0"
                y1="2"
                x2="12"
                y2="2"
                stroke="currentColor"
                stroke-width="2"
                :stroke-dasharray="r.dash"
              />
            </svg>
          </span>
          <span class="font-mono text-highlighted">{{
            r.value === null ? 'no data' : format(r.value)
          }}</span>
          <span class="text-toned">{{ r.label }}</span>
        </p>
      </div>
    </div>
    <TerminalGapNote v-if="gapNote" :series="shown" />
  </figure>
</template>
