<script setup lang="ts">
// The listed-companies table on /dependencies. With `lab` (a lab page) the payload is the
// companies tied to that lab (/api/listed?lab=); with two labs (a compare page), the
// companies tied to both.

import { type ListedData } from '../../../shared/utils/listed'
import type { LabId } from '../../../../core/shared/types/common'

const props = defineProps<{ data: ListedData; lab?: LabId | readonly [LabId, LabId] }>()

// The boards of the lab's ties (/api/hiring/listed?lab=). A pair's rows are tied to both
// labs, so the first lab's boards cover them.
const hiringLab = typeof props.lab === 'string' ? props.lab : props.lab?.[0]
const { data: hiring } = await useFetch<ListedHiringData>('/api/hiring/listed', {
  key: `listed-hiring:${hiringLab ?? 'all'}`,
  query: hiringLab ? { lab: hiringLab } : {},
})

// On a phone each company stacks under its ticker: every cell reads without a label.
const columns: TableColumn[] = [
  { key: 'ticker', label: 'Ticker' },
  { key: 'company', label: 'Company', stack: 'inline' },
  { key: 'group', label: 'What it is', stack: 'inline', class: 'max-sm:text-muted' },
  {
    key: 'says',
    label: 'What ties it to a lab',
    class: 'w-1/2 min-w-72 max-sm:min-w-0',
    stack: 'inline',
  },
  { key: 'evidence', label: 'Where the figures are', stack: 'inline' },
]

const rows = computed(() =>
  props.data.companies.map((c) => ({
    ticker: c.ticker,
    company: c.company,
    group: listedGroup(c),
    says: c.ties.map((t) => listedTieText(t, c)),
    evidence: [
      ...c.ties.map((t) => listedEvidence(t)),
      ...listedHiringEvidence(hiring.value, c.ticker),
    ],
  })),
)

const note = computed(() => {
  const n = props.data.counts
  const lab = props.lab
  const tied = !lab
    ? ''
    : typeof lab === 'string'
      ? ` tied to ${LAB_DISPLAY[lab]}`
      : ` tied to both ${LAB_DISPLAY[lab[0]]} and ${LAB_DISPLAY[lab[1]]}`
  return `${n.companies} listed ${n.companies === 1 ? 'company' : 'companies'}${tied}: ${n.graph} on the graph, ${n.suppliers} in the suppliers table and ${n.power} in the power table on the Power page. Not investment advice.`
})
</script>

<template>
  <TerminalPanel
    id="listed"
    title="Listed companies"
    :note="note"
    :more="lab ? { label: 'Every listed company, and the graph', to: '/dependencies' } : undefined"
  >
    <div class="space-y-4">
      <TerminalTable
        caption="Every listed company the graph, the suppliers table and the power table name, with what each source says ties it to a lab and where its figures are"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.ticker"
        align="top"
        nested
        stack
      >
        <template #cell-ticker="{ row }">
          <span class="font-mono text-highlighted">{{ row.ticker }}</span>
        </template>
        <template #cell-says="{ row }">
          <p v-for="s in row.says" :key="s" class="text-default">{{ s }}</p>
        </template>
        <template #cell-evidence="{ row }">
          <NuxtLink
            v-for="e in row.evidence"
            :key="e.to + e.text"
            :to="e.to"
            class="block underline underline-offset-2 hover:text-default"
            >{{ e.text }}</NuxtLink
          >
        </template>
      </TerminalTable>
      <p class="text-xs text-muted">{{ data.rule }}</p>
    </div>
  </TerminalPanel>
</template>
