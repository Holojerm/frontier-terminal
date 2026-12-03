<script setup lang="ts">
// The waves at a glance, above their own panels: each prediction written down
// before it ran, how many of its cells have a held-out result yet, and how
// many hold at the wave's bar. A wave's name links to its panel.

import type { SignalFamilyView } from '../../../shared/utils/signals'

const props = defineProps<{ families: SignalFamilyView[] }>()

const labelOf = (id: string | null) => props.families.find((f) => f.id === id)?.label ?? null

const stamps = useStamps()

const columns: TableColumn[] = [
  { key: 'label', label: 'Wave' },
  { key: 'registered', label: 'Registered', stack: 'inline', class: 'sm:whitespace-nowrap' },
  { key: 'cells', label: 'Cells', numeric: true },
  { key: 'tests', label: 'With a result', hint: 'held out', numeric: true },
  { key: 'holds', label: 'Hold', hint: 'at the wave’s bar', numeric: true },
]
</script>

<template>
  <TerminalTable
    caption="Every registered wave and how many of its cells hold"
    :columns="columns"
    :rows="families"
    :row-key="(f) => f.id"
    stack
  >
    <template #cell-label="{ row }">
      <a :href="`#${row.id}`" class="text-highlighted underline underline-offset-2">{{
        row.label
      }}</a>
      <span v-if="labelOf(row.superseded_by)" class="block text-xs text-muted">
        Replaced by {{ labelOf(row.superseded_by) }}
      </span>
    </template>
    <template #cell-registered="{ row }">{{ stamps.date(row.registered) }}</template>
    <template #cell-cells="{ row }">
      <span class="font-mono">{{ grouped(row.cells.length) }}</span>
    </template>
    <template #cell-tests="{ row }">
      <span class="font-mono">{{ grouped(row.tests) }}</span>
    </template>
    <template #cell-holds="{ row }">
      <span class="font-mono" :class="row.holds ? 'text-primary' : ''">{{
        grouped(row.holds)
      }}</span>
    </template>
  </TerminalTable>
</template>
