<script setup lang="ts">
// The listed-companies table on /dependencies, with type and lab filters and the
// filtered rows as a CSV. With `lab` (a lab page) the payload is the companies tied to
// that lab (/api/listed?lab=); with two labs (a compare page), the companies tied to both.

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

// On a phone a company is two short lines, so the graph under 54 of them stays near: the
// ticker, name and kind, then the labs it's tied to (opening to what ties it) and its
// evidence links. Every cell reads without a label.
const columns: TableColumn[] = [
  { key: 'ticker', label: 'Ticker', stack: 'inline' },
  { key: 'company', label: 'Company', stack: 'inline' },
  { key: 'group', label: 'What it is', stack: 'inline', class: 'max-sm:text-muted' },
  {
    key: 'says',
    label: 'What ties it to a lab',
    class: 'w-1/2 min-w-72 max-sm:w-auto max-sm:min-w-0',
    stack: 'inline',
  },
  { key: 'evidence', label: 'Where the figures are', stack: 'inline' },
]

const ALL_TYPES = 'Every kind'
const ALL_LABS = 'Every lab'
const type = ref(ALL_TYPES)
const labFilter = ref(ALL_LABS)

const typeItems = computed(() => [
  ALL_TYPES,
  ...[...new Set(props.data.companies.flatMap(listedTypes))].sort(),
])
const labItems = computed(() => {
  const tied = new Set(props.data.companies.flatMap(listedLabs))
  return [
    { label: ALL_LABS, value: ALL_LABS },
    ...LABS.filter((l) => tied.has(l)).map((l) => ({ label: LAB_DISPLAY[l], value: l as string })),
  ]
})

const shown = computed(() =>
  props.data.companies.filter(
    (c) =>
      (type.value === ALL_TYPES || listedTypes(c).includes(type.value)) &&
      (labFilter.value === ALL_LABS || listedLabs(c).includes(labFilter.value)),
  ),
)

const rows = computed(() =>
  shown.value.map((c) => ({
    ticker: c.ticker,
    company: c.company,
    group: listedGroup(c),
    says: c.ties.map((t) => listedTieText(t, c)),
    labs: listedLabs(c).map(labName).join(', '),
    evidence: [
      ...c.ties.map((t) => listedEvidence(t)),
      ...listedHiringEvidence(hiring.value, c.ticker),
    ],
  })),
)

const note = computed(() => {
  const n = props.data.counts
  const lab = props.lab
  // The front page's "Who's tied to whom" card quotes this count.
  if (!lab) {
    return `${count(n.companies)} listed companies. A filing or a cited page ties ${count(n.lab_tied)} of them to a lab, and each row says what.`
  }
  const tied =
    typeof lab === 'string'
      ? ` tied to ${LAB_DISPLAY[lab]}`
      : ` tied to both ${LAB_DISPLAY[lab[0]]} and ${LAB_DISPLAY[lab[1]]}`
  return `${n.companies} listed ${n.companies === 1 ? 'company' : 'companies'}${tied}, each with what a filing or cited page says ties it to a lab.`
})

const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)
const csv = computed(() => {
  const lines = [
    ['ticker', 'company', 'kind', 'labs', 'ties'].join(','),
    ...shown.value.map((c) =>
      [
        c.ticker,
        c.company,
        listedGroup(c),
        listedLabs(c).map(labName).join('; '),
        c.ties.map((t) => listedTieText(t, c)).join(' '),
      ]
        .map(cell)
        .join(','),
    ),
  ]
  return `data:text/csv;charset=utf-8,${encodeURIComponent(lines.join('\n'))}`
})
</script>

<template>
  <TerminalPanel
    id="listed"
    title="Listed companies"
    :note="note"
    :more="lab ? { label: 'Every listed company, and the graph', to: '/dependencies' } : undefined"
  >
    <div class="space-y-3">
      <div v-if="!lab" class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <UFormField label="Kind" class="flex items-center gap-2" :ui="{ label: 'text-sm' }">
          <USelect v-model="type" :items="typeItems" size="sm" class="w-48" />
        </UFormField>
        <UFormField label="Lab" class="flex items-center gap-2" :ui="{ label: 'text-sm' }">
          <USelect v-model="labFilter" :items="labItems" size="sm" class="w-40" />
        </UFormField>
        <span class="text-xs text-muted">{{ shown.length }} shown</span>
        <a
          :href="csv"
          download="frontier-terminal-listed-companies.csv"
          class="inline-flex min-h-6 items-center gap-1 text-sm text-primary underline underline-offset-2"
        >
          <UIcon name="i-lucide-download" class="size-3.5" aria-hidden="true" />
          CSV
        </a>
      </div>
      <TerminalTable
        caption="Every listed company the graph, the suppliers table and the power table name, with what each source says ties it to a lab and where its figures are"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.ticker"
        align="top"
        nested
        :flow="!lab"
        stack
      >
        <template #cell-ticker="{ row }">
          <span class="font-mono text-highlighted">{{ row.ticker }}</span>
        </template>
        <template #cell-says="{ row }">
          <!-- Twice: closed behind the labs on a phone, open from sm. Only one is displayed. -->
          <component
            :is="phone ? 'details' : 'div'"
            v-for="phone in [true, false]"
            :key="String(phone)"
            :class="phone ? 'sm:hidden' : 'max-sm:hidden'"
          >
            <summary v-if="phone" class="cursor-pointer py-1 text-xs text-muted">
              {{ row.labs ? `Tied to ${row.labs}` : 'What ties it' }}
            </summary>
            <p v-for="s in row.says" :key="s" class="text-default">{{ s }}</p>
          </component>
        </template>
        <template #cell-evidence="{ row }">
          <!-- One line on a phone, one link a line from sm. -->
          <span class="flex flex-col items-start max-sm:flex-row max-sm:flex-wrap max-sm:gap-x-3">
            <NuxtLink
              v-for="e in row.evidence"
              :key="e.to + e.text"
              :to="e.to"
              class="underline underline-offset-2 hover:text-default"
              >{{ e.text }}</NuxtLink
            >
          </span>
        </template>
      </TerminalTable>
    </div>
  </TerminalPanel>
</template>
