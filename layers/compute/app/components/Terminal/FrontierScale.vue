<script setup lang="ts">
// Frontier-scale capacity against one GPU on demand, all per H100-equivalent hour:
// disclosed contracts row by row, CoreWeave's realized revenue as a line under them.

import type {
  Bounds,
  FrontierContractRow,
  UtilizationData,
} from '../../../shared/utils/compute-views'

const props = defineProps<{ frontier: NonNullable<UtilizationData['frontier_scale']> }>()

const times = (b: Bounds) => {
  const f = (n: number) => `${trimmed(n, 2)}×`
  return f(b.low) === f(b.high) ? f(b.low) : `${f(b.low)}–${f(b.high)}`
}
const usdRange = (b: Bounds) =>
  gpuHour(b.low) === gpuHour(b.high) ? gpuHour(b.low) : `${gpuHour(b.low)}–${gpuHour(b.high)}`

const value = (c: FrontierContractRow) => {
  const usd = compactUsd(c.value_usd)
  if (c.value_kind === 'up_to') return `up to ${usd}`
  if (c.value_kind === 'at_least') return `over ${usd}`
  if (c.value_kind === 'per_month') return `${usd}/month`
  return usd
}
const term = (c: FrontierContractRow) =>
  `${trimmed(c.term_years!)}${c.term_years_max ? `–${trimmed(c.term_years_max)}` : ''} yr`
const capacity = (c: FrontierContractRow) =>
  [c.capacity_mw ? `${count(c.capacity_mw)} MW` : null, c.gpus ? `${count(c.gpus)} GPUs` : null]
    .filter(Boolean)
    .join(', ')

const columns: TableColumn[] = [
  { key: 'parties', label: 'Contract' },
  { key: 'announced', label: 'Announced', stack: 'inline' },
  { key: 'value', label: 'Value', numeric: true, stack: 'labelled' },
  { key: 'capacity', label: 'Capacity', numeric: true, stack: 'labelled' },
  { key: 'chips', label: 'Chips', stack: 'labelled' },
  { key: 'term', label: 'Term', numeric: true, stack: 'labelled' },
  { key: 'rate', label: 'Per H100e-hour', numeric: true, stack: 'labelled' },
  { key: 'against', label: 'Against on demand then', numeric: true, stack: 'labelled' },
  { key: 'source', label: 'Source', keep: true, stack: 'inline' },
]

const rows = computed(() =>
  props.frontier.contracts.map((c) => ({
    ...c,
    key: c.id,
    parties: `${c.buyer} from ${c.seller}`,
    announced: dayStamp(c.announced),
    value: value(c),
    capacity: computeMeasured(contractGap(c, 'capacity'), () => capacity(c)),
    chips: computeMeasured(contractGap(c, 'chips'), () => c.gpu_model!),
    term: computeMeasured(contractGap(c, 'term'), () => term(c)),
    // A row with no rate states why in the table's gap cell, which spans this and the next.
    rate: c.usd_per_h100e_hour ? usdRange(c.usd_per_h100e_hour) : null,
    against: computeMeasured(contractGap(c, 'against'), () => times(c.against_on_demand!)),
    against_title: c.on_demand_then
      ? `On demand ${usdRange(c.on_demand_then.usd_per_h100e_hour)} per H100e-hour, week of ${dayStamp(c.on_demand_then.date)}${c.on_demand_then.basis === 'archived' ? ' (Internet Archive copies)' : ''}`
      : 'No on-demand price held for that week',
  })),
)

const newestCoreweave = computed(() => props.frontier.coreweave.at(-1) ?? null)
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm text-muted">
      One GPU on demand today:
      <template v-for="(o, i) in frontier.on_demand" :key="o.gpu">
        <template v-if="i">, </template>
        {{ o.gpu }}
        <span class="font-mono text-highlighted">{{ gpuHour(o.usd_per_gpu_hour) }}</span>
        {{ o.h100e === 1 ? 'an hour' : `an hour (${gpuHour(o.usd_per_h100e_hour)} per H100e-hour)`
        }}{{ i === frontier.on_demand.length - 1 ? '.' : '' }}
      </template>
      <template v-if="newestCoreweave">
        CoreWeave earned
        <span class="font-mono text-highlighted">{{
          gpuHour(newestCoreweave.usd_per_h100e_hour)
        }}</span>
        per H100e-hour of its active power in {{ newestCoreweave.quarter }}.
      </template>
    </p>

    <TerminalGap
      v-if="!rows.length"
      title="No contract to show yet."
      reason="We list a contract once its parties publish its value, its capacity and its term."
    />
    <TerminalTable
      v-else
      caption="Disclosed compute contracts, their value spread over their term per H100-equivalent hour, against the on-demand price the week each was announced"
      :columns="columns"
      :rows="rows"
      :row-key="(r) => r.key"
      :gap="(r) => r.usd_per_h100e_hour === null"
      :gap-columns="['rate', 'against']"
      nested
      stack
    >
      <template #cell-rate="{ row: r }">
        <span class="font-mono text-highlighted">{{ r.rate }}</span>
      </template>
      <template #cell-capacity="{ row: r }"><TerminalMeasured :of="r.capacity" /></template>
      <template #cell-chips="{ row: r }"><TerminalMeasured :of="r.chips" /></template>
      <template #cell-term="{ row: r }"><TerminalMeasured :of="r.term" /></template>
      <template #cell-against="{ row: r }">
        <TerminalMeasured v-slot="{ value }" :of="r.against">
          <span :title="r.against_title">{{ value }}</span>
        </TerminalMeasured>
      </template>
      <template #cell-source="{ row: r }">
        <TerminalProvenanceTag :source-url="r.source_url" :fetched-at="r.fetched_at" />
        <TerminalProvenanceTag
          v-for="url in r.other_source_urls"
          :key="url"
          :source-url="url"
          :fetched-at="r.fetched_at"
        />
      </template>
      <template #gap="{ row: r }">
        <span class="text-muted">{{ r.missing }}</span>
      </template>
    </TerminalTable>

    <TerminalSources
      :sources="frontier.sources"
      :caveats="[
        { text: frontier.method, label: 'how it’s computed' },
        { text: frontier.caveat, label: 'how to read it' },
      ]"
    />
  </div>
</template>
