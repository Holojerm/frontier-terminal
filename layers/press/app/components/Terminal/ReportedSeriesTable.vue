<script setup lang="ts">
// One table of reported-figure series: per lab and figure, the median of the
// reports in the 30 days up to the newest one, and the newest report.
// ReportedPanel draws it twice, for current figures and the older fold.

import type { ReportedSeries } from '../../../shared/types/reported'

defineProps<{ series: readonly ReportedSeries[]; caption: string }>()

const figures = useFigures()

const money = (amount: number, currency: 'USD' | 'EUR') =>
  currency === 'EUR' ? figures.usd(amount).replace('$', '€') : figures.usd(amount)

const KIND_LABEL: Record<RevenuePeriodKind, string> = {
  month: 'month',
  quarter: 'quarter',
  half: 'half-year',
  'nine-month': 'nine months',
  annual: 'year',
  'run-rate': 'run rate',
}

const seriesFigure = (s: ReportedSeries) =>
  s.metric === 'revenue'
    ? `Revenue, ${s.period_kind ? KIND_LABEL[s.period_kind] : 'period not stated'}`
    : REPORTED_METRIC_LABEL[s.metric]

// On a phone the table stacks, so the amounts sit under the lab.
const columns: TableColumn[] = [
  { key: 'lab', label: 'Lab' },
  { key: 'figure', label: 'Figure', stack: 'inline' },
  { key: 'median', label: 'Median', numeric: true, hint: '30 days to the latest' },
  { key: 'reports', label: 'Reports', numeric: true, hint: 'in those 30 days' },
  { key: 'latest', label: 'Latest report', numeric: true },
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap' },
]

const seriesKey = (s: ReportedSeries) => `${s.lab}|${s.metric}|${s.currency}|${s.period_kind}`

const rangeText = (s: ReportedSeries) =>
  s.recent && s.recent.low !== s.recent.high
    ? `${money(s.recent.low, s.currency)} to ${money(s.recent.high, s.currency)}`
    : ''
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="inLabOrder([...series], (s) => s.lab)"
    :row-key="seriesKey"
    nested
    stack
  >
    <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
    <template #cell-figure="{ row }">{{ seriesFigure(row) }}</template>
    <template #cell-median="{ row }">
      <template v-if="row.recent">
        {{ money(row.recent.median, row.currency) }}
        <span v-if="rangeText(row)" class="block text-xs text-muted">{{ rangeText(row) }}</span>
      </template>
      <span v-else class="text-muted">—</span>
    </template>
    <template #cell-reports="{ row }">
      <template v-if="row.recent">{{ row.recent.reports }}</template>
      <span v-else class="text-muted">—</span>
    </template>
    <template #cell-latest="{ row }">{{ money(row.latest.amount, row.currency) }}</template>
    <template #cell-when="{ row }">
      <TerminalPressReportCell :report="row.latest" stamp />
    </template>
  </TerminalTable>
</template>
