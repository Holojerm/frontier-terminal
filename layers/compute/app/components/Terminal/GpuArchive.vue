<script setup lang="ts">
// What stands behind the archived GPU prices: each provider's reach and every copy
// read. The weekly median itself is drawn on GpuHistory's price chart, ahead of the
// live line. The method is on /data; the panel only credits the Archive, which its
// terms ask for.

import type { GpuArchiveView } from '../../../shared/types/gpu-prices'

const props = defineProps<{ archived: GpuArchiveView }>()

const stamps = useStamps()

const reachColumns: TableColumn[] = [
  { key: 'provider', label: 'Provider' },
  { key: 'span', label: 'Copies from' },
  { key: 'read', label: 'Copies', numeric: true },
  { key: 'h100', label: 'H100, first → last' },
  { key: 'gaps', label: 'Gaps', class: 'text-muted' },
]
const ends = (points: ArchivedGpuPoint[]) => {
  const values = points.map((p) => p.h100).filter((v): v is number => v !== null)
  return `${gpuHour(values[0]!)} → ${gpuHour(values.at(-1)!)}`
}
const reachRows = computed(() =>
  props.archived.providers.map((p) => ({
    ...p,
    ends: computeMeasured(archivedReachGap(p.points, p.provider_name), () => ends(p.points)),
    gaps: props.archived.gaps.filter((g) => g.provider === p.provider),
  })),
)
const price = (a: ArchivedGpuPoint, gpu: 'h100' | 'b200') =>
  computeMeasured(archivedPriceGap(a, gpu), () => gpuHour(a[gpu]!))

const copyColumns: TableColumn[] = [
  { key: 'at', label: 'Copy of', class: 'font-mono whitespace-nowrap' },
  { key: 'provider_name', label: 'Provider', stack: 'inline' },
  { key: 'h100', label: 'H100 $/GPU-hr', numeric: true },
  { key: 'b200', label: 'B200 $/GPU-hr', numeric: true },
  { key: 'source', label: 'Source', keep: true, stack: 'inline' },
]
const copies = computed(() =>
  props.archived.providers
    .flatMap((p) => p.points.map((pt) => ({ ...pt, provider_name: p.provider_name })))
    .sort((a, b) => (a.at < b.at ? 1 : -1)),
)
</script>

<template>
  <div class="space-y-3">
    <TerminalTable
      caption="How far back each provider’s archived GPU prices reach"
      :columns="reachColumns"
      :rows="reachRows"
      :row-key="(r) => r.provider"
      align="top"
      flow
      stack
    >
      <template #cell-provider="{ row: r }">{{ r.provider_name }}</template>
      <template #cell-span="{ row: r }">
        <span v-if="r.points.length" class="font-mono"
          >{{ stamps.day(r.points[0]!.at) }} – {{ stamps.day(r.points.at(-1)!.at) }}</span
        >
        <span v-else class="text-muted">none read</span>
      </template>
      <template #cell-read="{ row: r }">{{ count(r.points.length) }}</template>
      <template #cell-h100="{ row: r }"><TerminalMeasured :of="r.ends" /></template>
      <!-- No gap in a provider's copies is a real none: the count, not a missing figure. -->
      <template #cell-gaps="{ row: r }">
        <ul v-if="r.gaps.length" class="space-y-1">
          <li v-for="g in r.gaps" :key="g.from" class="font-mono">
            {{ stamps.day(g.from) }} – {{ stamps.day(g.until) }}
          </li>
        </ul>
        <span v-else>none</span>
      </template>
    </TerminalTable>

    <TerminalExpand show="Every copy, as a table" hide="Hide the copies">
      <TerminalTable
        caption="Each archived copy of a provider’s price page, newest first"
        :columns="copyColumns"
        :rows="copies"
        :row-key="(a) => `${a.source_id}:${a.at}`"
        nested
        stack
      >
        <template #cell-at="{ row: a }">{{ stamps.day(a.at) }}</template>
        <template #cell-h100="{ row: a }"><TerminalMeasured :of="price(a, 'h100')" /></template>
        <template #cell-b200="{ row: a }"><TerminalMeasured :of="price(a, 'b200')" /></template>
        <template #cell-source="{ row: a }">
          <TerminalProvenanceTag
            :source-url="a.source_url"
            :fetched-at="a.fetched_at"
            label="Internet Archive"
          />
        </template>
      </TerminalTable>
    </TerminalExpand>

    <p class="text-xs text-toned">
      Source: copies of each provider’s price page in the
      <a
        href="https://web.archive.org/"
        target="_blank"
        rel="noopener noreferrer"
        class="py-1.5 underline underline-offset-2 hover:text-default"
        >Internet Archive</a
      >.
    </p>
  </div>
</template>
