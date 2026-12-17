<script setup lang="ts">
// Every held-out p-value in 20 equal ranges. If no series led anything the bars would be
// level, at the dashed line. A real effect piles tests into the first bar. Inline SVG at
// the box's own width, with the counts as a table behind it.

import type { SignalsData } from '../../../shared/utils/signals'
import { P_VALUE_MIN_TESTS, heldOutPValues, pValueBins } from '../../../shared/utils/signal-pvalues'

const props = defineProps<{ data: SignalsData }>()

const bins = computed(() => pValueBins(heldOutPValues(props.data.series)))
const edge = (v: number) => grouped(v, 2)
const expected = computed(() => grouped(Math.round(bins.value.expected)))

const W = useChartWidth('box')
const H = 140
const yMax = computed(() => chartCeil(Math.max(bins.value.expected, ...bins.value.counts)))
const yTicks = computed(() => [0, 0.5, 1].map((f) => f * yMax.value))
const PAD = computed(() => ({
  l: yGutter(yTicks.value.map((t) => grouped(t))),
  r: 12,
  t: 8,
  b: 28,
}))
const plotW = computed(() => W.value - PAD.value.l - PAD.value.r)
const xAt = (p: number) => PAD.value.l + p * plotW.value
const yAt = (v: number) => PAD.value.t + (1 - v / yMax.value) * (H - PAD.value.t - PAD.value.b)

const bars = computed(() =>
  bins.value.ranges.map((r, i) => ({
    ...r,
    x: xAt(r.from) + 1,
    y: yAt(r.count),
    w: Math.max(1, plotW.value / bins.value.ranges.length - 2),
    h: yAt(0) - yAt(r.count),
    first: i === 0,
    range: `${edge(r.from)} to ${edge(r.to)}`,
  })),
)

const columns: TableColumn[] = [
  { key: 'range', label: 'p-value', class: 'font-mono' },
  { key: 'count', label: 'Tests', numeric: true },
]
</script>

<template>
  <figure v-if="bins.n >= P_VALUE_MIN_TESTS" id="p-values" class="space-y-2">
    <h3 class="text-xs text-muted">Held-out p-values, {{ grouped(bins.n) }} tests</h3>
    <p class="text-sm text-default">
      <span class="font-mono text-highlighted">{{ grouped(bins.under) }}</span> have p under
      {{ edge(bins.ranges[0]!.to) }}. Chance alone gives about {{ expected }}.
    </p>
    <figcaption class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      <span class="inline-flex items-center gap-1.5">
        <span class="inline-block size-3 rounded-sm bg-primary" aria-hidden="true" />
        p under {{ edge(bins.ranges[0]!.to) }}
      </span>
      <span class="inline-flex items-center gap-1.5">
        <span class="text-highlighted" aria-hidden="true">
          <svg width="16" height="6" viewBox="0 0 16 6" class="block">
            <line
              x1="0"
              y1="3"
              x2="16"
              y2="3"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-dasharray="4 3"
            />
          </svg>
        </span>
        {{ expected }} a bar, if no series led anything
      </span>
    </figcaption>
    <div ref="box">
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        :height="H"
        preserveAspectRatio="xMinYMid meet"
        class="block w-full"
        role="img"
        :aria-label="`Held-out p-values of ${grouped(bins.n)} tests in ${bins.ranges.length} equal ranges: ${grouped(bins.under)} under ${edge(bins.ranges[0]!.to)}, against about ${expected} in each range by chance`"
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
            {{ grouped(t) }}
          </text>
          <text
            v-for="t in [0, 0.25, 0.5, 0.75, 1]"
            :key="t"
            :x="xAt(t)"
            :y="H - 8"
            :text-anchor="t === 0 ? 'start' : t === 1 ? 'end' : 'middle'"
          >
            {{ edge(t) }}
          </text>
        </g>
        <rect
          v-for="b in bars"
          :key="b.from"
          :x="b.x"
          :y="b.y"
          :width="b.w"
          :height="b.h"
          class="fill-current"
          :class="b.first ? 'text-primary' : 'text-dimmed'"
        >
          <title>p {{ b.range }}: {{ grouped(b.count) }} tests</title>
        </rect>
        <line
          :x1="PAD.l"
          :x2="W - PAD.r"
          :y1="yAt(bins.expected)"
          :y2="yAt(bins.expected)"
          class="stroke-(--ui-text-highlighted)"
          stroke-width="1.5"
          stroke-dasharray="4 3"
        />
      </svg>
    </div>
    <TerminalExpand show="Show the counts" hide="Hide the counts">
      <TerminalTable
        caption="Held-out tests by p-value, in 20 equal ranges"
        :columns="columns"
        :rows="bars"
        :row-key="(b) => b.range"
        nested
      />
    </TerminalExpand>
  </figure>
</template>
