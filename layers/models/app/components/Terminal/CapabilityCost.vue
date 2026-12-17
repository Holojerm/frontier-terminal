<script setup lang="ts">
// What a score costs: every Epoch-scored model with a list price as a dot, score up and
// price across on a log scale, and two lines through them. Each line is the best score at
// or under a price: among the models listed today, and among the models released by the
// same day a year earlier. The gap between the lines is a year of the frontier getting
// cheaper. Inline SVG at the box's own width, in the line chart's inks (DESIGN.md ›
// Charts). The table under it is the chart's keyboard-reachable twin.

import { costFronts, costLead, type CostPoint } from '../../../shared/utils/capability-cost'

const props = defineProps<{
  /** costPoints(): every scored model with a list price, cheapest first. */
  points: CostPoint[]
  /** The day the payload reflects, YYYY-MM-DD. */
  today: string
}>()

const stamps = useStamps()
const score = (n: number) => grouped(n, 1)
const dollars = (v: number) => (v >= 1 ? `$${count(v)}` : money(v))

const points = computed(() => props.points)
const fronts = computed(() => costFronts(points.value, props.today))
// One model a year back is a dot. A line through it would say nothing.
const thenFront = computed(() => (fronts.value.then.length > 1 ? fronts.value.then : []))
const lead = computed(() => costLead(points.value, fronts.value.cutoff))
const onFront = computed(() => new Set(fronts.value.now.map((p) => p.model)))

// ---- geometry ------------------------------------------------------------------

const W = useChartWidth('box')
const H = 260

const xDomain = computed(() => {
  const prices = points.value.map((p) => p.blended)
  const lo = Math.floor(Math.log10(Math.min(...prices)))
  const hi = Math.ceil(Math.log10(Math.max(...prices)))
  return { lo, hi: hi > lo ? hi : lo + 1 }
})
const yStep = computed(() => {
  const scores = points.value.map((p) => p.eci)
  return Math.max(...scores) - Math.min(...scores) > 80 ? 20 : 10
})
const yDomain = computed(() => {
  const scores = points.value.map((p) => p.eci)
  const lo = Math.floor(Math.min(...scores) / yStep.value) * yStep.value
  const hi = Math.ceil(Math.max(...scores) / yStep.value) * yStep.value
  return { lo, hi: hi > lo ? hi : lo + yStep.value }
})
const yTicks = computed(() => {
  const n = Math.round((yDomain.value.hi - yDomain.value.lo) / yStep.value)
  return Array.from({ length: n + 1 }, (_, i) => yDomain.value.lo + i * yStep.value)
})
const PAD = computed(() => ({ l: yGutter(yTicks.value.map(count)), r: 16, t: 16, b: 28 }))
const xAt = (price: number) =>
  PAD.value.l +
  ((Math.log10(price) - xDomain.value.lo) / (xDomain.value.hi - xDomain.value.lo)) *
    (W.value - PAD.value.l - PAD.value.r)
const yAt = (eci: number) =>
  PAD.value.t +
  (1 - (eci - yDomain.value.lo) / (yDomain.value.hi - yDomain.value.lo)) *
    (H - PAD.value.t - PAD.value.b)
// Each power of ten, leaving out one whose label would crowd the one before.
const xTicks = computed(() => {
  const out: number[] = []
  for (let e = xDomain.value.lo; e <= xDomain.value.hi; e++) {
    const v = 10 ** e
    const before = out.at(-1)
    if (before === undefined || xAt(v) - xAt(before) >= 56) out.push(v)
  }
  return out
})

/** The best score at or under each price: flat to the next model on the front, then up. */
function steps(front: readonly CostPoint[]): string {
  const first = front[0]
  if (!first) return ''
  const d = [`M${xAt(first.blended)},${yAt(first.eci)}`]
  for (const p of front.slice(1)) d.push(`H${xAt(p.blended)}V${yAt(p.eci)}`)
  d.push(`H${W.value - PAD.value.r}`)
  return d.join('')
}

const dots = computed(() => points.value.map((p) => ({ ...p, x: xAt(p.blended), y: yAt(p.eci) })))
const lines = computed(() => [
  {
    id: 'then',
    ink: 'text-highlighted',
    path: steps(thenFront.value),
    dots: thenFront.value.map((p) => ({ key: p.model, x: xAt(p.blended), y: yAt(p.eci) })),
  },
  {
    id: 'now',
    ink: 'text-primary',
    path: steps(fronts.value.now),
    dots: fronts.value.now.map((p) => ({ key: p.model, x: xAt(p.blended), y: yAt(p.eci) })),
  },
])
// The two models the sentence names, named on the chart.
const named = computed(() =>
  (lead.value ? [lead.value.then, lead.value.now] : []).map((p) => {
    const x = xAt(p.blended)
    const end = x / W.value > 0.6
    return {
      model: p.model,
      x: x + (end ? 4 : -4),
      y: yAt(p.eci) - 9,
      anchor: end ? 'end' : 'start',
    }
  }),
)

const title = computed(
  () =>
    `Epoch Capabilities Index score against list price for ${points.value.length} models. Two lines trace the best score at or under each price: among models listed today, and among models released by ${stamps.day(fronts.value.cutoff)}.`,
)

// ---- hover readout: the nearest model --------------------------------------------

const svg = ref<SVGSVGElement | null>(null)
const hover = ref<number | null>(null)

function onMove(e: PointerEvent) {
  const el = svg.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const px = ((e.clientX - rect.left) / rect.width) * W.value
  const py = e.clientY - rect.top
  let best: number | null = null
  let dist = Infinity
  dots.value.forEach((d, i) => {
    const at = (d.x - px) ** 2 + (d.y - py) ** 2
    if (at < dist) {
      dist = at
      best = i
    }
  })
  hover.value = best
}

const readout = computed(() => {
  const d = hover.value === null ? undefined : dots.value[hover.value]
  if (!d) return null
  return {
    ...d,
    left: `${Math.round((d.x / W.value) * 1000) / 10}%`,
    flip: d.x / W.value > 0.5,
    // A dot in the top half reads out at the bottom, clear of it.
    upper: d.y < H / 2,
  }
})

// ---- the table ---------------------------------------------------------------------

const columns: TableColumn[] = [
  { key: 'model', label: 'Model' },
  {
    key: 'released',
    label: 'Released',
    class: 'whitespace-nowrap font-mono text-xs text-muted',
    stack: 'inline',
  },
  { key: 'eci', label: 'ECI', numeric: true, stack: 'inline' },
  { key: 'price', label: 'List price' },
  // Left off a phone's stacked row: it is the two prices beside it, blended.
  { key: 'blended', label: 'Blended', numeric: true, stack: 'hide' },
  { key: 'standing', label: 'Today' },
]
</script>

<template>
  <figure class="space-y-2">
    <p v-if="lead" class="text-sm text-default">
      On {{ stamps.day(fronts.cutoff) }} the top-scoring model with a price here was
      {{ lead.then.model }}, at {{ score(lead.then.eci) }} for
      <TerminalPrice :input="lead.then.input" :output="lead.then.output" />.
      {{ lead.now.model }} now scores {{ score(lead.now.eci) }} for
      <TerminalPrice :input="lead.now.input" :output="lead.now.output" />.
    </p>
    <figcaption class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-toned">
      <span class="inline-flex items-center gap-1.5">
        <span class="text-primary" aria-hidden="true">
          <svg width="16" height="6" viewBox="0 0 16 6" class="block">
            <line x1="0" y1="3" x2="16" y2="3" stroke="currentColor" stroke-width="2" />
          </svg>
        </span>
        Best score at or under a price, models listed today
      </span>
      <span v-if="thenFront.length" class="inline-flex items-center gap-1.5">
        <span class="text-highlighted" aria-hidden="true">
          <svg width="16" height="6" viewBox="0 0 16 6" class="block">
            <line x1="0" y1="3" x2="16" y2="3" stroke="currentColor" stroke-width="2" />
          </svg>
        </span>
        The same, models released by {{ stamps.day(fronts.cutoff) }}
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="text-dimmed" aria-hidden="true">
          <svg width="8" height="8" viewBox="0 0 8 8" class="block">
            <circle cx="4" cy="4" r="3" fill="currentColor" />
          </svg>
        </span>
        A model
      </span>
      <span v-if="points.some((p) => p.delisted)" class="inline-flex items-center gap-1.5">
        <span class="text-dimmed" aria-hidden="true">
          <svg width="8" height="8" viewBox="0 0 8 8" class="block">
            <circle cx="4" cy="4" r="2.5" fill="none" stroke="currentColor" stroke-width="1.5" />
          </svg>
        </span>
        No longer listed
      </span>
    </figcaption>

    <div ref="box" class="relative">
      <svg
        ref="svg"
        :viewBox="`0 0 ${W} ${H}`"
        :height="H"
        preserveAspectRatio="xMinYMid meet"
        class="block w-full"
        role="img"
        :aria-label="title"
        @pointermove="onMove"
        @pointerleave="hover = null"
      >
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
            {{ count(t) }}
          </text>
          <text v-for="t in xTicks" :key="t" :x="xAt(t)" :y="H - 8" text-anchor="middle">
            {{ dollars(t) }}
          </text>
        </g>

        <g class="text-dimmed">
          <template v-for="d in dots" :key="d.model">
            <circle
              v-if="d.delisted"
              :cx="d.x"
              :cy="d.y"
              r="2.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
            />
            <circle v-else :cx="d.x" :cy="d.y" r="3" fill="currentColor" />
          </template>
        </g>

        <!-- The year before first, so today's line draws over the one it is read against. -->
        <g v-for="l in lines" :key="l.id" :class="l.ink" fill="none" stroke="currentColor">
          <path :d="l.path" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          <template v-for="d in l.dots" :key="d.key">
            <circle :cx="d.x" :cy="d.y" r="5" class="fill-(--ui-bg)" stroke="none" />
            <circle :cx="d.x" :cy="d.y" r="3" fill="currentColor" stroke="none" />
          </template>
        </g>

        <g
          class="fill-(--ui-text-highlighted) stroke-(--ui-bg)"
          font-size="12"
          stroke-width="4"
          stroke-linejoin="round"
          paint-order="stroke"
        >
          <text v-for="n in named" :key="n.model" :x="n.x" :y="n.y" :text-anchor="n.anchor">
            {{ n.model }}
          </text>
        </g>

        <g v-if="readout" class="text-highlighted">
          <circle :cx="readout.x" :cy="readout.y" r="7" class="fill-(--ui-bg)" />
          <circle :cx="readout.x" :cy="readout.y" r="5" fill="currentColor" />
        </g>
      </svg>

      <!-- Hover-only, like the line chart's: the table below is its twin. -->
      <div
        v-if="readout"
        aria-hidden="true"
        class="pointer-events-none absolute rounded border border-default bg-elevated px-3 py-2 text-xs shadow-sm"
        :class="[readout.flip ? '-translate-x-full' : '', readout.upper ? 'bottom-10' : 'top-2']"
        :style="{ left: readout.left, marginLeft: readout.flip ? '-12px' : '12px' }"
      >
        <p class="text-toned">{{ labName(readout.lab) }} · {{ stamps.day(readout.released) }}</p>
        <p class="text-highlighted">{{ readout.model }}</p>
        <p class="flex flex-wrap items-baseline gap-x-2">
          <span class="font-mono text-highlighted">{{ score(readout.eci) }}</span>
          <TerminalPrice :input="readout.input" :output="readout.output" />
        </p>
        <p v-if="readout.delisted" class="text-toned">No longer listed</p>
      </div>
    </div>
    <p class="text-xs text-muted">
      Score is the Epoch Capabilities Index. Price is 3 parts input to 1 part output, in dollars per
      million tokens, on a log scale. Each model is at today’s list price, or its last one where the
      lab has removed it.
    </p>

    <TerminalExpand
      :show="`Show the ${points.length} models with a price`"
      hide="Hide the models with a price"
    >
      <TerminalTable
        caption="Each Epoch-scored model with a list price, cheapest first: its score, its price in dollars per million tokens, and whether any model at or under its price scores higher today"
        :columns="columns"
        :rows="points"
        :row-key="(p) => p.model"
        row-header="model"
        :edge="false"
        stack
      >
        <template #cell-model="{ row: p }">
          <span class="flex flex-wrap items-baseline gap-x-2">
            <span class="text-muted">{{ labName(p.lab) }}</span>
            <span class="text-highlighted">{{ p.model }}</span>
          </span>
        </template>
        <template #cell-released="{ row: p }">
          <time :datetime="p.released">{{ stamps.day(p.released) }}</time>
        </template>
        <template #cell-eci="{ row: p }">
          <span class="text-highlighted">{{ score(p.eci) }}</span>
        </template>
        <template #cell-price="{ row: p }">
          <span class="flex flex-wrap items-baseline gap-x-2">
            <TerminalPrice :input="p.input" :output="p.output" />
            <TerminalProvenanceTag :source-url="p.source_url" :fetched-at="p.fetched_at" />
          </span>
        </template>
        <template #cell-blended="{ row: p }">{{ money(p.blended) }}</template>
        <template #cell-standing="{ row: p }">
          <span v-if="p.delisted" class="text-muted">No longer listed</span>
          <span v-else-if="onFront.has(p.model)" class="text-highlighted">Best at its price</span>
        </template>
      </TerminalTable>
    </TerminalExpand>
  </figure>
</template>
