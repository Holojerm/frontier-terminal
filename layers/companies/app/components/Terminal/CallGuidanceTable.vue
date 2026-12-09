<script setup lang="ts">
// One table of call statements: what was guided, the quote, the figure filed and the result.

defineProps<{ rows: CallStatement[]; caption: string }>()

const clock = (ms: number) => {
  const t = Math.round(ms / 1000)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

// On a phone a row is three short lines: the company, then the call, measure and figure,
// then the filed figure and result. The quote folds behind a disclosure at the end, and the
// call's quarter and the filing's form wait for sm (both links still open the documents).
const columns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'call', label: 'Call', class: 'whitespace-nowrap', stack: 'inline' },
  { key: 'what', label: 'Guided', stack: 'inline' },
  { key: 'guided', label: 'Figure', numeric: true, stack: 'inline' },
  {
    key: 'quote',
    label: 'What was said',
    class: 'min-w-64 max-sm:min-w-0 max-sm:order-last',
    stack: 'inline',
  },
  { key: 'actual', label: 'Filed', numeric: true, stack: 'inline' },
  { key: 'result', label: 'Result', stack: 'inline' },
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
      <TerminalSourceLink
        v-if="row.sources[0]"
        :url="row.sources[0].page_url ?? row.sources[0].url"
        class="underline underline-offset-2 hover:text-primary"
      >
        <time :datetime="row.call_date">{{ stamps.day(row.call_date) }}</time> call
      </TerminalSourceLink>
      <time v-else :datetime="row.call_date">{{ stamps.day(row.call_date) }}</time>
      <span class="block text-xs text-muted max-sm:hidden">{{ row.call_period }}</span>
    </template>
    <template #cell-what="{ row }">
      {{ callWhat(row) }}
      <span class="block text-xs text-muted max-sm:inline">{{ row.period }}</span>
    </template>
    <template #cell-guided="{ row }">{{ callGuided(row) }}</template>
    <template #cell-quote="{ row }">
      <!-- The same quote twice: a closed disclosure on a phone, the full text from sm.
           Only one is displayed, so a screen reader and find-in-page meet it once. -->
      <component
        :is="phone ? 'details' : 'div'"
        v-for="phone in [true, false]"
        :key="String(phone)"
        :class="phone ? 'sm:hidden' : 'max-sm:hidden'"
      >
        <summary v-if="phone" class="cursor-pointer py-1 text-xs text-muted">What was said</summary>
        <span class="text-muted">“{{ row.quote }}”</span>
        <span class="block text-xs text-muted">
          <template v-if="row.speaker">{{ row.speaker }}, </template>
          <TerminalSourceLink
            v-for="(src, i) in row.sources"
            :key="src.url"
            :url="src.url"
            class="underline underline-offset-2 hover:text-primary"
            >{{ i ? ', ' : '' }}{{ CALL_SOURCE_LABEL[src.source]
            }}<template v-if="src.at_ms !== null"> at {{ clock(src.at_ms) }}</template
            ><template v-else-if="src.page !== null">
              p. {{ src.page }}</template
            ></TerminalSourceLink
          >
        </span>
      </component>
    </template>
    <template #cell-actual="{ row }">
      <template v-if="row.actual">
        <span class="font-sans text-muted sm:hidden">Filed </span>
        <TerminalSourceLink
          :url="row.actual.filing_url"
          class="underline underline-offset-2 hover:text-primary"
          >{{ callValue(row.actual.value, row.unit) }}</TerminalSourceLink
        >
        <span class="block font-sans text-xs text-muted max-sm:hidden"
          >{{ row.actual.form }}, {{ stamps.day(row.actual.filed) }}</span
        >
      </template>
      <!-- On a phone the result beside it already says nothing is filed. -->
      <span v-else class="text-muted max-sm:hidden">—</span>
    </template>
    <template #cell-result="{ row }">
      {{ callResult(row) }}
      <span v-if="row.reason" class="block text-xs text-muted">{{ row.reason }}</span>
    </template>
  </TerminalTable>
</template>
