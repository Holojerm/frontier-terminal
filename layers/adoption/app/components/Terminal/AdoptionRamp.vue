<script setup lang="ts">
// Ramp's monthly enterprise adoption: the share of US businesses on Ramp paying each
// vendor. The chart draws any-AI, Anthropic and OpenAI (three series at most, DESIGN.md ›
// charts); the table carries every vendor. `labs` narrows both to one lab beside any-AI.

import type { AdoptionData } from '../../../shared/utils/adoption-views'
import type { LabId } from '#layers/core/shared/types/common'

const props = defineProps<{
  ramp: NonNullable<AdoptionData['ramp']>
  caveat: string
  labs?: LabId[]
}>()

const pct = (v: number) => `${grouped(v, 1)}%`

// Any AI first, then the labs in the site's order under the site's names, then other vendors.
const shown = computed(() =>
  inLabOrder(
    props.ramp.series.filter(
      (s) => s.key === 'overall' || !props.labs || (s.lab !== null && props.labs.includes(s.lab)),
    ),
    (s) => (s.key === 'overall' ? '' : (s.lab ?? s.key)),
  )
    .sort((a, b) => Number(b.key === 'overall') - Number(a.key === 'overall'))
    .map((s) => ({ ...s, label: s.lab ? LAB_DISPLAY[s.lab] : s.label })),
)
const chartSeries = computed(() =>
  (props.labs
    ? shown.value
    : shown.value.filter((s) => ['overall', 'anthropic', 'openai'].includes(s.key))
  ).map((s) => ({ id: s.key, label: s.label, values: s.values })),
)

const n = computed(() => props.ramp.months.length)
const columns: TableColumn[] = [
  { key: 'label', label: 'Vendor' },
  { key: 'now', label: 'Newest month', numeric: true },
  { key: 'year', label: 'A year earlier', numeric: true },
  { key: 'change', label: 'Change', numeric: true, hint: 'points' },
]
const rows = computed(() =>
  shown.value.map((s) => {
    const now = s.values[n.value - 1] ?? null
    const year = n.value > 12 ? (s.values[n.value - 13] ?? null) : null
    return {
      key: s.key,
      label: s.label,
      now: now === null ? '—' : pct(now),
      year: year === null ? '—' : pct(year),
      change:
        now === null || year === null
          ? '—'
          : `${now - year >= 0 ? '+' : '−'}${grouped(Math.abs(now - year), 1)}`,
    }
  }),
)
</script>

<template>
  <!-- Chart and table side by side once the panel is wide enough for both,
       so a full-width panel is not a short chart over a long empty row. -->
  <div class="@container space-y-3">
    <div class="grid gap-4 @4xl:grid-cols-3 @4xl:items-start">
      <TerminalLineChart
        v-if="ramp.months.length > 1"
        class="@4xl:col-span-2"
        :x="ramp.months"
        :series="chartSeries"
        :format="pct"
        :x-label="monthYear"
        credit="Ramp AI Index (ramp.com/data/ai-index)"
        :title="`Share of US businesses on Ramp paying ${chartSeries.map((s) => s.label).join(', ')}, monthly, ${monthYear(ramp.months[0]!)} to ${monthYear(ramp.months.at(-1)!)}`"
      />
      <TerminalTable
        :caption="`Share of US businesses on Ramp paying each vendor, ${monthYear(ramp.months.at(-1)!)}`"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.key"
        nested
      />
    </div>
    <TerminalSources
      :sources="[ramp.source]"
      :caveats="[{ text: caveat, label: 'adoption, not spend' }]"
    >
      <span>Release first seen {{ ramp.release_seen }}</span>
    </TerminalSources>
  </div>
</template>
