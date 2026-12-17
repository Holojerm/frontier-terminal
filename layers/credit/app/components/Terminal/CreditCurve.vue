<script setup lang="ts">
// One company's spread by maturity, a line per deal: its newest deals with two or more
// dollar maturities, on the day each priced. A widening shows across the whole curve here,
// where the table above reads it at 5 and 10 years. Inline SVG at the box's own width, in
// the line chart's three inks (DESIGN.md › Charts). Every point is a tranche in the deal
// table below, which is the chart's keyboard-reachable twin.

import type { CreditIssuerView } from '../../../shared/types/credit'
import { curveAxisMax, issuerCurves } from '../../../shared/utils/credit-curve'

const props = defineProps<{
  issuers: CreditIssuerView[]
  /** The company the chart opens on, where it has curves to draw. */
  lead?: string | null
}>()

const stamps = useStamps()

const drawable = computed(() =>
  props.issuers.flatMap((i) => {
    const curves = issuerCurves(i)
    return curves.length ? [{ ticker: i.ticker, name: i.name, curves }] : []
  }),
)
const items = computed(() => drawable.value.map((d) => ({ label: d.name, value: d.ticker })))

const ticker = ref(
  drawable.value.find((d) => d.ticker === props.lead)?.ticker ?? drawable.value[0]?.ticker,
)
const shown = computed(
  () => drawable.value.find((d) => d.ticker === ticker.value) ?? drawable.value[0] ?? null,
)
const curves = computed(() => shown.value?.curves ?? [])

const bp = (v: number) => `${count(v)}bp`

const INK = ['text-primary', 'text-highlighted', 'text-muted'] as const

const W = useChartWidth('box')
const H = 220
const xMax = computed(() =>
  curveAxisMax(Math.max(0, ...curves.value.flatMap((c) => c.points.map((p) => p.tenor)))),
)
const yMax = computed(() =>
  chartCeil(Math.max(0, ...curves.value.flatMap((c) => c.points.map((p) => p.spread)))),
)
const yTicks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax.value))
const PAD = computed(() => ({ l: yGutter(yTicks.value.map(bp)), r: 20, t: 12, b: 28 }))
const xAt = (tenor: number) =>
  PAD.value.l + (tenor / xMax.value) * (W.value - PAD.value.l - PAD.value.r)
const yAt = (spread: number) =>
  PAD.value.t + (1 - spread / yMax.value) * (H - PAD.value.t - PAD.value.b)
// The maturities deals are sold at, leaving out one whose label would crowd the one before.
const xTicks = computed(() => {
  const out: number[] = []
  for (const t of [5, 10, 20, 30, 40, 50, 100]) {
    if (t > xMax.value) break
    const before = out.at(-1)
    if (before === undefined || xAt(t) - xAt(before) >= 36) out.push(t)
  }
  return out
})

const drawn = computed(() =>
  curves.value.map((c, k) => ({
    ...c,
    ink: INK[k] ?? INK[2],
    path: c.points.map((p, i) => `${i ? 'L' : 'M'}${xAt(p.tenor)},${yAt(p.spread)}`).join(''),
    dots: c.points.map((p) => ({ ...p, x: xAt(p.tenor), y: yAt(p.spread) })),
  })),
)

const title = computed(() =>
  shown.value
    ? `${shown.value.name}’s spread over Treasuries by years to maturity, its last ${curves.value.length} US dollar deals: priced ${curves.value.map((c) => stamps.day(c.trade_date)).join(', ')}`
    : '',
)

// ---- hover readout: the nearest tranche --------------------------------------

const svg = ref<SVGSVGElement | null>(null)
const hover = ref<{ k: number; i: number } | null>(null)
watch(ticker, () => (hover.value = null))

function onMove(e: PointerEvent) {
  const el = svg.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const px = ((e.clientX - rect.left) / rect.width) * W.value
  const py = e.clientY - rect.top
  let best: { k: number; i: number } | null = null
  let dist = Infinity
  drawn.value.forEach((c, k) =>
    c.dots.forEach((d, i) => {
      const at = (d.x - px) ** 2 + (d.y - py) ** 2
      if (at < dist) {
        dist = at
        best = { k, i }
      }
    }),
  )
  hover.value = best
}

const readout = computed(() => {
  const h = hover.value
  const c = h ? drawn.value[h.k] : undefined
  const d = c?.dots[h!.i]
  if (!c || !d) return null
  return {
    x: d.x,
    y: d.y,
    ink: c.ink,
    left: `${Math.round((d.x / W.value) * 1000) / 10}%`,
    flip: d.x / W.value > 0.6,
    label: d.label,
    date: stamps.day(c.trade_date),
    value: `${d.derived ? '≈' : ''}${bp(d.spread)}`,
  }
})
</script>

<template>
  <figure v-if="shown" id="curve" class="space-y-2">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p class="text-sm font-medium text-highlighted">
        Spread by maturity, last {{ curves.length }} deals
      </p>
      <UFormField label="Company" class="flex items-center gap-2" :ui="{ label: 'text-sm' }">
        <USelect v-model="ticker" :items="items" size="sm" class="w-40" />
      </UFormField>
    </div>
    <figcaption class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-toned">
      <span v-for="c in drawn" :key="c.offering_id" class="inline-flex items-center gap-1.5">
        <span :class="c.ink" aria-hidden="true">
          <svg width="16" height="6" viewBox="0 0 16 6" class="block">
            <line x1="0" y1="3" x2="16" y2="3" stroke="currentColor" stroke-width="2" />
          </svg>
        </span>
        Priced {{ stamps.day(c.trade_date) }}
        <TerminalProvenanceTag :source-url="c.source_url" :fetched-at="c.fetched_at" compact />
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
            {{ bp(t) }}
          </text>
          <text v-for="t in xTicks" :key="t" :x="xAt(t)" :y="H - 8" text-anchor="middle">
            {{ t }}y
          </text>
        </g>

        <!-- Oldest first, so the newest deal draws over the ones it is read against. -->
        <g
          v-for="c in [...drawn].reverse()"
          :key="c.offering_id"
          :class="c.ink"
          fill="none"
          stroke="currentColor"
        >
          <path :d="c.path" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          <template v-for="d in c.dots" :key="d.tenor">
            <circle :cx="d.x" :cy="d.y" r="5" class="fill-(--ui-bg)" stroke="none" />
            <circle :cx="d.x" :cy="d.y" r="3" fill="currentColor" stroke="none" />
          </template>
        </g>

        <g v-if="readout" :class="readout.ink">
          <circle :cx="readout.x" :cy="readout.y" r="7" class="fill-(--ui-bg)" />
          <circle :cx="readout.x" :cy="readout.y" r="5" fill="currentColor" />
        </g>
      </svg>

      <!-- Hover-only, like the line chart's: the deal table below is its twin. -->
      <div
        v-if="readout"
        aria-hidden="true"
        class="pointer-events-none absolute top-2 rounded border border-default bg-elevated px-3 py-2 text-xs shadow-sm"
        :class="readout.flip ? '-translate-x-full' : ''"
        :style="{ left: readout.left, marginLeft: readout.flip ? '-12px' : '12px' }"
      >
        <p class="text-toned">Priced {{ readout.date }}</p>
        <p class="flex items-center gap-2">
          <span :class="readout.ink" aria-hidden="true">
            <svg width="12" height="4" viewBox="0 0 12 4" class="block">
              <line x1="0" y1="2" x2="12" y2="2" stroke="currentColor" stroke-width="2" />
            </svg>
          </span>
          <span class="font-mono text-highlighted">{{ readout.value }}</span>
          <span class="text-toned">{{ readout.label }}</span>
        </p>
      </div>
    </div>
    <p class="text-xs text-muted">
      US dollar notes, by years to maturity. Each line is one deal on the day it priced.
      <a href="#deals" class="underline underline-offset-2 hover:text-highlighted"
        >Every tranche is in the deal table</a
      >.
    </p>
  </figure>
</template>
