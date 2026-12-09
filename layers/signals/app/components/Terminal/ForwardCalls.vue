<script setup lang="ts">
// The forward calls as one table, a row per call: the company and period, the
// spread of its methods' estimates, and the filed figure once it prints. Each
// row opens onto every method's estimate and the inputs as they stood.
// /signals#call-<id> lands on the row.

import type { ForwardCallView } from '../../../shared/utils/signals'

defineProps<{ calls: ForwardCallView[] }>()

const figures = useFigures()
const stamps = useStamps()

// On a phone the three figures share the lines under the call, each behind its label.
const columns: TableColumn[] = [
  { key: 'call', label: 'Call', class: 'min-w-48' },
  { key: 'period', label: 'Period ends', class: 'sm:whitespace-nowrap', stack: 'labelled' },
  {
    key: 'spread',
    label: 'Estimates',
    hint: 'lowest to highest',
    numeric: true,
    stack: 'labelled',
  },
  { key: 'actual', label: 'Filed', numeric: true, stack: 'labelled' },
]

/** A phone stacks each call to about 150px, so a page of 12 is about two screens there. */
const PAGE_SIZE = 12

const methodColumns: TableColumn[] = [
  { key: 'method', label: 'Method' },
  { key: 'value', label: 'Estimate', numeric: true },
  { key: 'error', label: 'Off the actual', numeric: true },
]

const RULE: Record<ForwardCallView['rule'], string> = {
  hand: 'Registered by hand',
  'guidance-bias': 'Recorded by the guidance rule',
  'prints-ratio': 'Recorded by the prints rule',
}

const estimate = (m: ForwardCallView['methods'][number]) =>
  m.low !== null && m.high !== null && m.low !== m.high
    ? `${figures.usd(m.low)}–${figures.usd(m.high)}`
    : figures.usd(m.value)

/** The lowest to the highest non-control estimate, the range a call is scored on. */
const spread = (c: ForwardCallView) => {
  const ms = c.methods.filter((m) => !m.control)
  if (!ms.length) return ''
  const lo = Math.min(...ms.map((m) => m.low ?? m.value))
  const hi = Math.max(...ms.map((m) => m.high ?? m.value))
  return lo === hi ? figures.usd(lo) : `${figures.usd(lo)}–${figures.usd(hi)}`
}

const pct = (n: number | null) => (n === null ? '' : signedPercent(n))

function inputValue(i: ForwardInput): string {
  if (i.value === null) return 'held'
  if (i.unit === 'USD') return figures.usd(i.value)
  if (i.unit === 'share') return signedPercent(i.value * 100)
  if (i.unit === 'ratio') return trimmed(i.value, 3)
  return `${i.unit} ${grouped(i.value)}`
}

const recorded = (c: ForwardCallView) =>
  c.recorded.length > 10 ? stamps.absolute(c.recorded) : stamps.day(c.recorded)
</script>

<template>
  <TerminalPager
    v-slot="{ rows }"
    :rows="calls"
    :size="PAGE_SIZE"
    param="calls"
    hash="#forward-calls"
    :row-id="(c) => `call-${c.id}`"
    label="Forward call pages"
  >
    <TerminalTable
      caption="Every forward call: the period, the spread of its estimates, and the filed figure once it prints"
      :columns="columns"
      :rows="rows"
      :row-key="(c) => c.id"
      :row-id="(c) => `call-${c.id}`"
      align="top"
      stack
    >
      <template #cell-call="{ row }">
        <span class="block text-highlighted">
          {{ callTitle(row) }} <span class="font-mono text-muted">{{ row.ticker }}</span>
        </span>
        <span class="block text-xs text-muted">{{ RULE[row.rule] }}, {{ recorded(row) }}</span>
        <TerminalExpand
          :show="`${row.methods.length} ${row.methods.length === 1 ? 'method' : 'methods'}`"
          hide="Hide the methods"
        >
          <div class="space-y-2">
            <TerminalTable
              :caption="`${callTitle(row)}: each method’s estimate`"
              :columns="methodColumns"
              :rows="row.methods"
              :row-key="(m) => m.method"
              nested
            >
              <template #cell-method="{ row: m }">
                {{ m.method }}
                <span v-if="m.control" class="ml-1 text-xs text-muted">(control)</span>
              </template>
              <template #cell-value="{ row: m }">{{ estimate(m) }}</template>
              <template #cell-error="{ row: m }">{{ pct(m.error_pct) }}</template>
            </TerminalTable>
            <p v-if="row.note" class="text-xs text-muted">{{ row.note }}</p>
            <ul v-if="row.inputs.length" class="space-y-1 text-xs text-muted">
              <li v-for="(i, n) in row.inputs" :key="n">
                {{ i.label }}:
                <TerminalSourceLink v-if="i.source_url" :url="i.source_url" class="underline">{{
                  inputValue(i)
                }}</TerminalSourceLink
                ><template v-else>{{ inputValue(i) }}</template>
                <template v-if="i.as_of">, {{ stamps.day(i.as_of.slice(0, 10)) }}</template>
              </li>
            </ul>
          </div>
        </TerminalExpand>
      </template>
      <template #cell-period="{ row }">{{ stamps.day(row.period.end) }}</template>
      <template #cell-spread="{ row }">
        <span class="font-mono">{{ spread(row) }}</span>
      </template>
      <template #cell-actual="{ row }">
        <template v-if="row.actual">
          <TerminalSourceLink :url="row.actual.filing_url" class="font-mono underline">{{
            figures.usd(row.actual.value)
          }}</TerminalSourceLink>
          <span class="block text-xs text-muted">
            {{ row.actual.in_range ? 'inside' : 'outside' }} the range, {{ row.actual.form }}
            {{ stamps.day(row.actual.filed) }}
          </span>
        </template>
        <span v-else class="text-xs text-muted">not filed yet</span>
      </template>
    </TerminalTable>
  </TerminalPager>
</template>
