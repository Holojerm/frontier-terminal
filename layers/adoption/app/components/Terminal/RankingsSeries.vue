<script setup lang="ts">
// The 30-day series as stacked columns, one per UTC day, segments per lab with "other" on
// top. Inline SVG from DESIGN.md tokens (currentColor, one accent in opacity steps, 2px
// gaps), with a legend and a table of the same numbers.

import type { ProviderId } from '#layers/core/shared/types/common'
import type { RankingDay } from '../../../shared/types/rankings'

const stamps = useStamps()

const figures = useFigures()

const props = defineProps<{ series: RankingDay[] }>()

const STACK: { id: ProviderId; label: string; cls: string; opacity: number; swatch: string }[] = [
  { id: 'openai', label: 'OpenAI', cls: 'text-primary', opacity: 1, swatch: 'bg-primary' },
  {
    id: 'anthropic',
    label: 'Anthropic',
    cls: 'text-primary',
    opacity: 0.85,
    swatch: 'bg-primary opacity-85',
  },
  {
    id: 'google',
    label: 'Google',
    cls: 'text-primary',
    opacity: 0.7,
    swatch: 'bg-primary opacity-70',
  },
  { id: 'xai', label: 'xAI', cls: 'text-primary', opacity: 0.6, swatch: 'bg-primary opacity-60' },
  {
    id: 'meta',
    label: 'Meta',
    cls: 'text-primary',
    opacity: 0.5,
    swatch: 'bg-primary opacity-50',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    cls: 'text-primary',
    opacity: 0.4,
    swatch: 'bg-primary opacity-40',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    cls: 'text-primary',
    opacity: 0.3,
    swatch: 'bg-primary opacity-30',
  },
  {
    id: 'alibaba',
    label: 'Alibaba',
    cls: 'text-primary',
    opacity: 0.22,
    swatch: 'bg-primary opacity-22',
  },
  {
    id: 'moonshot',
    label: 'Moonshot AI',
    cls: 'text-primary',
    opacity: 0.15,
    swatch: 'bg-primary opacity-15',
  },
  { id: 'other', label: 'Other', cls: 'text-dimmed', opacity: 0.6, swatch: 'bg-accented' },
]

// Drawn at the box's own width (useChartWidth), so the bars fill the panel.
const W = useChartWidth('box', 720)
const H = 240
const PAD = { top: 8, right: 8, bottom: 24, left: 50 }
const plotW = computed(() => W.value - PAD.left - PAD.right)
const plotH = H - PAD.top - PAD.bottom
const GAP = 2

/** Axis ceiling on a 1 / 2 / 2.5 / 5 step so ticks land on clean numbers. */
function niceCeil(max: number): number {
  if (max <= 0) return 1
  const exp = 10 ** Math.floor(Math.log10(max))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= max) return m * exp
  return 10 * exp
}

// Every UTC day from the first to the last: a day the feed has no rows for keeps its slot,
// drawn as an empty outline, so the axis never closes up over it.
const days = computed(() => {
  const first = props.series[0]?.date
  const last = props.series.at(-1)?.date
  if (!first || !last) return []
  const at = new Map(props.series.map((d) => [d.date, d]))
  const out: { date: string; day: RankingDay | null }[] = []
  for (
    let t = Date.parse(`${first}T00:00:00Z`);
    t <= Date.parse(`${last}T00:00:00Z`);
    t += DAY_MS
  ) {
    const date = new Date(t).toISOString().slice(0, 10)
    out.push({ date, day: at.get(date) ?? null })
  }
  return out
})
const missing = computed(() => days.value.filter((d) => d.day === null).length)

const yMax = computed(() => niceCeil(Math.max(0, ...props.series.map((d) => d.total))))
const ticks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax.value))
const y = (v: number) => PAD.top + plotH - (v / yMax.value) * plotH

const slot = computed(() => (days.value.length ? plotW.value / days.value.length : plotW.value))
const barW = computed(() => Math.min(24, Math.max(4, slot.value - 4)))
const x = (i: number) => PAD.left + i * slot.value + (slot.value - barW.value) / 2

interface Segment {
  id: ProviderId
  cls: string
  opacity: number
  x: number
  y: number
  h: number
}

const columns = computed(() =>
  days.value.map(({ date, day }, i) => {
    let acc = 0
    const segments: Segment[] = []
    if (!day) return { date, day, x: x(i), segments }
    for (const s of STACK) {
      const v = day.tokens[s.id]
      if (v <= 0) continue
      const top = y(acc + v)
      const bottom = y(acc)
      acc += v
      // The 2px gap is taken from the segment's own top so the stack still
      // ends exactly at the day's total.
      const h = Math.max(0, bottom - top - (segments.length ? GAP : 0))
      segments.push({ id: s.id, cls: s.cls, opacity: s.opacity, x: x(i), y: bottom - h, h })
    }
    return { date, day, x: x(i), segments }
  }),
)

const labelEvery = computed(() => (days.value.length > 12 ? 5 : days.value.length > 6 ? 2 : 1))
const xLabels = computed(() =>
  days.value
    .map((d, i) => ({ text: d.date.slice(5), x: x(i) + barW.value / 2, i }))
    .filter(({ i }) => i % labelEvery.value === 0 || i === days.value.length - 1),
)

const describe = (day: RankingDay) =>
  `${stamps.day(day.date)}: ${STACK.map((s) => `${s.label} ${figures.tokens(day.tokens[s.id])}`).join(', ')}. Total ${figures.tokens(day.total)}`

const uid = useId()

const tableColumns: TableColumn[] = [
  { key: 'date', label: 'Date', class: 'font-mono' },
  ...STACK.map((x) => ({ key: x.id, label: x.label, numeric: true })),
  { key: 'total', label: 'Total', numeric: true },
]
</script>

<template>
  <div ref="box" class="space-y-3">
    <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
      <li v-for="s in STACK" :key="s.id" class="flex items-center gap-1.5">
        <span class="inline-block size-3 rounded-sm" :class="s.swatch" aria-hidden="true" />
        {{ s.label }}
      </li>
    </ul>

    <svg
      :viewBox="`0 0 ${W} ${H}`"
      :height="H"
      preserveAspectRatio="xMinYMid meet"
      class="block w-full"
      role="img"
      :aria-labelledby="`${uid}-title`"
      :aria-describedby="`${uid}-desc`"
    >
      <title :id="`${uid}-title`">Tokens routed per UTC day, stacked by lab</title>
      <desc :id="`${uid}-desc`">
        {{ series.length }} days{{ missing ? `, ${missing} with no data` : '' }}. Every value is in
        the table below.
      </desc>

      <!-- gridlines: hairline, recessive -->
      <g class="stroke-current text-muted" stroke-width="1" stroke-opacity="0.35">
        <line
          v-for="t in ticks"
          :key="t"
          :x1="PAD.left"
          :x2="W - PAD.right"
          :y1="y(t)"
          :y2="y(t)"
        />
      </g>
      <g class="fill-current text-muted" font-size="12" text-anchor="end">
        <text v-for="t in ticks" :key="t" :x="PAD.left - 6" :y="y(t) + 4">
          {{ compactTokens(t) }}
        </text>
      </g>

      <g v-for="col in columns" :key="col.date">
        <title>{{ col.day ? describe(col.day) : `${stamps.day(col.date)}: no data` }}</title>
        <rect
          v-if="!col.day"
          :x="col.x"
          :y="PAD.top"
          :width="barW"
          :height="plotH"
          fill="none"
          stroke-dasharray="2 3"
          stroke-opacity="0.5"
          class="stroke-current text-muted"
        />
        <rect
          v-for="seg in col.segments"
          :key="seg.id"
          :x="seg.x"
          :y="seg.y"
          :width="barW"
          :height="seg.h"
          :fill-opacity="seg.opacity"
          class="fill-current"
          :class="seg.cls"
        />
      </g>

      <g class="fill-current text-muted" font-size="12" text-anchor="middle">
        <text v-for="l in xLabels" :key="l.i" :x="l.x" :y="H - 8">{{ l.text }}</text>
      </g>
    </svg>

    <p v-if="missing" class="text-xs text-muted">
      An outlined day is missing data, not zero: {{ missing }} of {{ days.length }} days.
    </p>

    <TerminalExpand show="Show the daily table" hide="Hide the daily table">
      <TerminalTable
        caption="Tokens routed per UTC day by lab"
        :columns="tableColumns"
        :rows="series"
        :row-key="(d) => d.date"
        nested
      >
        <template v-for="s in STACK" :key="s.id" #[`cell-${s.id}`]="{ row: d }">
          {{ figures.tokens(d.tokens[s.id]) }}
        </template>
        <template #cell-date="{ row: d }">{{ stamps.day(d.date) }}</template>
        <template #cell-total="{ row: d }">{{ figures.tokens(d.total) }}</template>
      </TerminalTable>
    </TerminalExpand>
  </div>
</template>
