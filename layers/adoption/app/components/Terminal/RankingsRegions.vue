<script setup lang="ts">
// OpenRouter share by where each lab is based: the 7-day figure per region, then the weekly
// share of US, Chinese and EU labs on one chart (three lines, DESIGN.md's limit). Untracked
// labs stay `other` in the figures and the table.

import type { RankingsData } from '../../../shared/types/rankings'

const props = defineProps<{ rankings: RankingsData }>()

const stamps = useStamps()
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthLabel = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ’${d.slice(2, 4)}`
const weekLabel = (d: string) => `Week of ${stamps.date(d)}`
const tickPct = (v: number) => percent(v * 100)

const weeks = computed(() => props.rankings.weekly_regions)
const first = computed(() => weeks.value[0] ?? null)
const last = computed(() => weeks.value.at(-1) ?? null)
// Every Monday from the first stored week to the last: a week with no rows breaks the lines.
const x = computed(() =>
  weeks.value.length ? weekColumns(weeks.value[0]!.week, weeks.value.at(-1)!.week) : [],
)
const byWeek = computed(() => new Map(weeks.value.map((w) => [w.week, w])))
const LINES = ['us', 'china', 'eu'] as const
const series = computed(() =>
  LINES.map((r) => ({
    id: r,
    label: REGION_DISPLAY[r],
    values: x.value.map((c) => byWeek.value.get(c)?.share[r] ?? null),
  })),
)

const labsOf = (labs: readonly LabId[]) => labs.map((l) => LAB_DISPLAY[l]).join(', ')

const columns: TableColumn[] = [
  { key: 'week', label: 'Week of', class: 'font-mono' },
  { key: 'days', label: 'Days', numeric: true },
  ...SHARE_REGIONS.map((r) => ({ key: r, label: REGION_DISPLAY[r], numeric: true })),
]
const rows = computed(() =>
  [...weeks.value].reverse().map((w) => ({
    week: w.week,
    days: String(w.days),
    ...Object.fromEntries(SHARE_REGIONS.map((r) => [r, sharePct(w.share[r])])),
  })),
)
</script>

<template>
  <div class="space-y-4">
    <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div v-for="r in rankings.regions" :key="r.region" class="space-y-1">
        <dt class="text-sm text-default">{{ r.display }}</dt>
        <dd class="font-mono text-lg text-highlighted">{{ sharePct(r.share) }}</dd>
        <dd v-if="r.delta_pp !== null" class="font-mono text-xs text-muted">
          {{ r.delta_pp >= 0 ? '+' : '−' }}{{ percent(Math.abs(r.delta_pp)) }} pts on the week
          before
        </dd>
        <dd class="text-xs text-muted">
          {{ r.labs.length ? labsOf(r.labs) : 'Labs we don’t track' }}
        </dd>
      </div>
    </dl>

    <TerminalGap
      v-if="weeks.length < 2"
      title="One week on record so far."
      reason="A line needs two. The table has the first week."
    />
    <template v-else>
      <TerminalLineChart
        :x="x"
        :series="series"
        :format="sharePct"
        :tick-format="tickPct"
        :x-label="monthLabel"
        :point-label="weekLabel"
        :title="`Weekly share of OpenRouter tokens for US, Chinese and EU labs, ${stamps.date(first!.from)} to ${stamps.date(last!.to)}`"
        :credit="rankings.meta.citation"
      />
      <p v-if="last!.days < 7" class="text-xs text-muted">
        The newest week has {{ last!.days }} day{{ last!.days === 1 ? '' : 's' }} so far.
      </p>
    </template>

    <TerminalExpand show="Every week, as a table" hide="Hide the weekly table">
      <TerminalTable
        caption="OpenRouter token share per week by where each lab is based, newest first"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.week"
        nested
      />
    </TerminalExpand>
  </div>
</template>
