<script setup lang="ts">
// ERCOT's own count of large loads: approved to energize and the sum of each
// approved load's monthly peak, per month from the newest report that states it,
// and the queue size where stated. Each row cites its report and sentence.

import { type ErcotLargeLoads } from '../../../shared/utils/grid-load'

const props = defineProps<{ ercot: ErcotLargeLoads; caveat: string }>()

const mw = (v: number) => `${count(Math.round(v))} MW`
const gw = (v: number) => `${trimmed(v / 1000, 1)} GW`

const x = computed(() => props.ercot.months.map((m) => `${m.period}-01`))
const series = computed(() => [
  { id: 'approved', label: 'Approved', values: props.ercot.months.map((m) => m.approved_mw) },
  { id: 'observed', label: 'Observed', values: props.ercot.months.map((m) => m.observed_peak_mw) },
])

const columns: TableColumn[] = [
  { key: 'month', label: 'Month' },
  { key: 'approved', label: 'Approved to energize', numeric: true, stack: 'labelled' },
  { key: 'observed', label: 'Sum of monthly peaks', numeric: true, stack: 'labelled' },
  { key: 'source', label: 'Report', stack: 'inline' },
]
const rows = computed(() =>
  props.ercot.months.toReversed().map((m) => ({
    key: m.period,
    month: monthYear(m.period),
    approved: computeMeasured(ercotFigureGap(m, 'approved_mw'), () => mw(m.approved_mw!)),
    observed: computeMeasured(ercotFigureGap(m, 'observed_peak_mw'), () => mw(m.observed_peak_mw!)),
    quote: m.quote,
    source_url: m.source_url,
    fetched_at: m.fetched_at,
  })),
)

// The newest month with both figures: the reading /compute leads with.
const ratio = computed(() => {
  const m = props.ercot.months.findLast((m) => m.approved_mw && m.observed_peak_mw !== null)
  return m ? { m, share: m.observed_peak_mw! / m.approved_mw! } : null
})

const stated = computed(() =>
  [
    ...props.ercot.queue.map((f) => ({
      key: `q|${f.source_url}`,
      what: `Queue: ${f.qualifier ? `${f.qualifier} ` : ''}${gw(f.value_mw)}${f.horizon ? ` by ${f.horizon}` : ''}`,
      ...f,
    })),
    ...props.ercot.energized.map((f) => ({
      key: `e|${f.source_url}`,
      what: `Observed energized: ${gw(f.value_mw)}`,
      ...f,
    })),
  ].sort((a, b) => b.posted.localeCompare(a.posted)),
)
// The reports restate the queue as it grows; the newest of each figure leads, the rest fold.
const newest = computed(() => {
  const seen = new Set<string>()
  return stated.value.filter((s) => {
    const kind = s.key.slice(0, 1)
    if (seen.has(kind)) return false
    seen.add(kind)
    return true
  })
})
const older = computed(() => stated.value.filter((s) => !newest.value.includes(s)))
</script>

<template>
  <div class="space-y-4">
    <TerminalGap
      v-if="!ercot.months.length"
      title="No ERCOT report read yet."
      reason="The first read of ERCOT’s monthly reports has not run."
    />
    <template v-else>
      <p v-if="ratio" class="text-sm text-muted">
        <span class="font-mono text-lg text-highlighted">{{ sharePct(ratio.share) }}</span>
        of approved large load showed up in {{ monthYear(ratio.m.period) }}:
        {{ mw(ratio.m.observed_peak_mw!) }} of {{ mw(ratio.m.approved_mw!) }}.
      </p>
      <TerminalLineChart
        v-if="ercot.months.length > 1"
        :x="x"
        :series="series"
        :format="mw"
        :x-label="monthYear"
        title="Large load ERCOT has approved to energize, and the sum of each approved load’s own monthly peak, by month"
      />
      <!-- The chart is the reading. Its months open on request: the table grows a row a month. -->
      <TerminalExpand
        :show="`The ${rows.length} months behind the chart, with each report`"
        hide="Hide the months"
      >
        <TerminalTable
          caption="Large load ERCOT has approved to energize and the sum of each approved load’s own monthly peak, from the newest report that states the month"
          :columns="columns"
          :rows="rows"
          :row-key="(r) => r.key"
          nested
          stack
        >
          <template #cell-approved="{ row }"><TerminalMeasured :of="row.approved" /></template>
          <template #cell-observed="{ row }"><TerminalMeasured :of="row.observed" /></template>
          <template #cell-source="{ row }">
            <TerminalProvenanceTag :source-url="row.source_url" :fetched-at="row.fetched_at" />
          </template>
        </TerminalTable>
      </TerminalExpand>
    </template>
    <ul v-if="newest.length" class="space-y-2 text-sm">
      <li v-for="s in newest" :key="s.key">
        <p class="font-mono text-highlighted">{{ s.what }}</p>
        <p class="text-muted">“{{ s.quote }}”</p>
        <TerminalProvenanceTag :source-url="s.source_url" :fetched-at="s.fetched_at" />
      </li>
    </ul>
    <TerminalExpand
      v-if="older.length"
      :show="`${older.length} earlier ${older.length === 1 ? 'statement' : 'statements'} of the queue`"
      hide="Hide the earlier statements"
    >
      <ul class="space-y-2 text-sm">
        <li v-for="s in older" :key="s.key">
          <p class="font-mono text-highlighted">{{ s.what }}</p>
          <p class="text-muted">“{{ s.quote }}”</p>
          <TerminalProvenanceTag :source-url="s.source_url" :fetched-at="s.fetched_at" />
        </li>
      </ul>
    </TerminalExpand>
    <TerminalSources :caveats="[{ text: caveat, label: 'how to read this' }]">
      <span>Source: ERCOT</span>
    </TerminalSources>
  </div>
</template>
