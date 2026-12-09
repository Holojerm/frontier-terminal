<script setup lang="ts">
// One table of call statements: what was guided, the quote, the figure filed and the result.

defineProps<{ rows: CallStatement[]; caption: string }>()

const clock = (ms: number) => {
  const t = Math.round(ms / 1000)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

// On a phone the table stacks; a quote runs unlabelled under the row.
const columns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'call', label: 'Call', class: 'whitespace-nowrap' },
  { key: 'what', label: 'Guided' },
  { key: 'guided', label: 'Figure', numeric: true },
  { key: 'quote', label: 'What was said', class: 'min-w-64 max-sm:min-w-0', stack: 'inline' },
  { key: 'actual', label: 'Filed', numeric: true },
  { key: 'result', label: 'Result' },
]

const rowKey = (s: CallStatement) => s.id
const stamps = useStamps()
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="rows"
    :row-key="rowKey"
    align="top"
    nested
    stack
  >
    <template #cell-company="{ row }">{{ row.company }}</template>
    <template #cell-call="{ row }">
      <a
        :href="row.sources[0]?.page_url ?? row.sources[0]?.url"
        target="_blank"
        rel="noopener noreferrer"
        class="underline underline-offset-2 hover:text-primary"
      >
        <time :datetime="row.call_date">{{ stamps.day(row.call_date) }}</time>
      </a>
      <span class="block text-xs text-muted">{{ row.call_period }}</span>
    </template>
    <template #cell-what="{ row }">
      {{ callWhat(row) }}
      <span class="block text-xs text-muted">{{ row.period }}</span>
    </template>
    <template #cell-guided="{ row }">{{ callGuided(row) }}</template>
    <template #cell-quote="{ row }">
      <span class="text-muted">“{{ row.quote }}”</span>
      <span class="block text-xs text-muted">
        <template v-if="row.speaker">{{ row.speaker }}, </template>
        <a
          v-for="(src, i) in row.sources"
          :key="src.url"
          :href="src.url"
          target="_blank"
          rel="noopener noreferrer"
          class="underline underline-offset-2 hover:text-primary"
          >{{ i ? ', ' : '' }}{{ CALL_SOURCE_LABEL[src.source]
          }}<template v-if="src.at_ms !== null"> at {{ clock(src.at_ms) }}</template
          ><template v-else-if="src.page !== null"> p. {{ src.page }}</template></a
        >
      </span>
    </template>
    <template #cell-actual="{ row }">
      <template v-if="row.actual">
        <a
          :href="row.actual.filing_url"
          target="_blank"
          rel="noopener noreferrer"
          class="underline underline-offset-2 hover:text-primary"
          >{{ callValue(row.actual.value, row.unit) }}</a
        >
        <span class="block font-sans text-xs text-muted"
          >{{ row.actual.form }}, {{ stamps.day(row.actual.filed) }}</span
        >
      </template>
      <span v-else class="text-muted">—</span>
    </template>
    <template #cell-result="{ row }">
      {{ callResult(row) }}
      <span v-if="row.reason" class="block text-xs text-muted">{{ row.reason }}</span>
    </template>
  </TerminalTable>
</template>
