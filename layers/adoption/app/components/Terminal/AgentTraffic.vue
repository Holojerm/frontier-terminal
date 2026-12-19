<script setup lang="ts">
// Cloudflare Radar's weekly share of AI-assistant requests for the tracked labs' bots. The
// chart draws the three largest agents (three series at most, DESIGN.md › charts); the
// table carries every lab bot and the remainder.

import type { AdoptionData } from '../../../shared/utils/adoption-views'

const props = defineProps<{
  traffic: NonNullable<AdoptionData['agent_traffic']>
  caveat: string
}>()

const stamps = useStamps()
const weekLabel = (d: string) => `Week of ${stamps.day(d)}`

const chartSeries = computed(() =>
  props.traffic.series
    .filter((s) => s.role === 'agent')
    .slice(0, 3)
    .map((s) => ({ id: s.key, label: s.label, values: s.values })),
)

const ROLE = { agent: 'Agent', fetcher: 'Page fetcher' } as const

const columns: TableColumn[] = [
  { key: 'label', label: 'Bot' },
  { key: 'lab', label: 'Lab' },
  { key: 'role', label: 'Kind' },
  { key: 'now', label: 'Newest week', numeric: true },
  { key: 'before', label: '12 weeks earlier', numeric: true },
  { key: 'change', label: 'Change', numeric: true, hint: 'points' },
]
const FIGURES = ['now', 'before', 'change'] as const
const TEXT = ['lab', 'role'] as const
const rows = computed(() =>
  props.traffic.series.map((s) => ({
    ...agentTrafficRow(props.traffic.weeks, s),
    lab: s.lab ? LAB_DISPLAY[s.lab] : null,
    role: s.role ? ROLE[s.role] : null,
  })),
)
</script>

<template>
  <div class="@container space-y-3">
    <div class="grid gap-4 @4xl:grid-cols-2 @4xl:items-start">
      <TerminalLineChart
        v-if="traffic.weeks.length > 1 && chartSeries.length"
        :x="traffic.weeks"
        :series="chartSeries"
        :format="trafficPct"
        :x-label="monthTick"
        :point-label="weekLabel"
        credit="Cloudflare Radar (radar.cloudflare.com), CC BY-NC 4.0"
        :title="`Share of AI-assistant requests on Cloudflare’s network from ${chartSeries.map((s) => s.label).join(', ')}, weekly, week of ${stamps.day(traffic.weeks[0]!)} to week of ${stamps.day(traffic.weeks.at(-1)!)}`"
      />
      <TerminalTable
        :caption="`Share of AI-assistant requests on Cloudflare’s network per bot, week of ${stamps.day(traffic.weeks.at(-1)!)}`"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.key"
        nested
      >
        <!-- The remainder row belongs to no lab and has no kind. -->
        <template v-for="key in TEXT" :key="key" #[`cell-${key}`]="{ row }">
          <template v-if="row[key]">{{ row[key] }}</template>
          <span v-else data-empty />
        </template>
        <template v-for="key in FIGURES" :key="key" #[`cell-${key}`]="{ row }">
          <TerminalMeasured :of="row[key]" />
        </template>
      </TerminalTable>
    </div>
    <TerminalSources
      :sources="[traffic.source]"
      :caveats="[{ text: caveat, label: 'requests, not users' }]"
    />
  </div>
</template>
