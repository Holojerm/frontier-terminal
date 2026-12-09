<script setup lang="ts">
// GPU rental list prices: per GPU the median across providers, then each provider
// at the median of its counted rows. Two decimals so the column lines up; the exact
// printed value ($6.155) and the rows behind it are the tooltip. On a phone each
// provider is one line: its name, price, then source.

import type { GpuPricesData } from '../../../shared/types/gpu-prices'

defineProps<{ gpu: GpuPricesData }>()

const columns: TableColumn[] = [
  { key: 'provider_name', label: 'Provider', stack: 'inline' },
  { key: 'price', label: '$ per GPU-hour', numeric: true, stack: 'inline' },
  { key: 'source', label: 'Read from', keep: true, stack: 'inline' },
]
</script>

<template>
  <div class="space-y-3">
    <div class="grid gap-3 lg:grid-cols-2">
      <TerminalCard v-for="m in gpu.medians" :id="`gpu-${m.gpu}`" :key="m.gpu" :title="m.gpu">
        <template #meta>
          <span v-if="m.median !== null">
            median
            <span class="font-mono text-highlighted" :title="exactUsd(m.median)">{{
              gpuHour(m.median)
            }}</span>
            across
            {{ m.providers.length }} providers
          </span>
        </template>
        <TerminalTable
          :caption="`On-demand ${m.gpu} list price per GPU-hour, per provider`"
          :columns="columns"
          :rows="m.providers"
          :row-key="(p) => p.provider"
          nested
          stack
        >
          <template #cell-price="{ row: p }">
            <span
              class="font-mono"
              :title="`${exactUsd(p.usd_per_gpu_hour)}, the median of ${p.rows} ${p.rows === 1 ? 'row' : 'rows'} on its page`"
              >{{ gpuHour(p.usd_per_gpu_hour) }}</span
            >
          </template>
          <template #cell-source="{ row: p }">
            <TerminalProvenanceTag :source-url="p.source_url" :fetched-at="p.fetched_at" />
          </template>
        </TerminalTable>
      </TerminalCard>
    </div>
    <p v-for="f in gpu.failed" :key="f.provider" class="text-xs">
      <span class="mr-1 text-default">{{ f.provider_name }}</span>
      <TerminalGap
        inline
        :title="EMPTY.notReadable"
        :reason="`Left out of today’s medians. ${f.detail}`"
        :name="`Why ${f.provider_name} is left out`"
      />
    </p>
    <TerminalSources :caveats="[{ text: gpu.caveat, label: 'list prices' }]" />
  </div>
</template>
