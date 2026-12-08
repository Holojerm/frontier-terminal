<script setup lang="ts">
// Reported figures on /revenue: what press headlines say each private lab
// earns, is worth and has raised. Kept apart from the filed figures above it:
// for figures given as fact, the median of the last 30 days of reports and the
// newest report, revenue split by the period it covers; then every recent
// headline, talks and forecasts included.

import type { ReportedData } from '../../../shared/types/reported'

const figures = useFigures()

const props = defineProps<{ reported: ReportedData }>()

const stamps = useStamps()

const METRIC_LABEL: Record<ReportedMetric, string> = {
  revenue_run_rate: 'Run-rate revenue',
  revenue: 'Revenue',
  valuation: 'Valuation',
  funding: 'Round size',
  funding_total: 'Total raised',
}

const BASIS_LABEL: Record<ReportedBasis, string> = {
  reported: 'Reported',
  sought: 'In talks',
  projected: 'Forecast',
}

const money = (amount: number, currency: 'USD' | 'EUR') =>
  currency === 'EUR' ? figures.usd(amount).replace('$', '€') : figures.usd(amount)

const figureLabel = (h: Pick<ReportedHeadline, 'metric' | 'period'>) =>
  h.period ? `${METRIC_LABEL[h.metric]}, ${h.period}` : METRIC_LABEL[h.metric]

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
    : METRIC_LABEL[s.metric]

// On a phone both tables stack, so the amounts sit under the lab or headline.
const seriesColumns: TableColumn[] = [
  { key: 'lab', label: 'Lab' },
  { key: 'figure', label: 'Figure', stack: 'inline' },
  { key: 'median', label: 'Median', numeric: true, hint: '30 days to the latest' },
  { key: 'reports', label: 'Reports', numeric: true, hint: 'in those 30 days' },
  { key: 'latest', label: 'Latest report', numeric: true },
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap' },
]

const recentColumns: TableColumn[] = [
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap', stack: 'inline' },
  { key: 'lab', label: 'Lab', stack: 'inline' },
  { key: 'figure', label: 'Figure', stack: 'inline' },
  { key: 'basis', label: 'Basis', stack: 'inline' },
  { key: 'amount', label: 'Amount', numeric: true },
  { key: 'title', label: 'Headline' },
]

const seriesKey = (s: ReportedSeries) => `${s.lab}|${s.metric}|${s.currency}|${s.period_kind}`
const headlineKey = (h: ReportedHeadline) => `${h.url}|${h.metric}|${h.basis}|${h.amount_text}`

const rangeText = (s: ReportedSeries) =>
  s.recent && s.recent.low !== s.recent.high
    ? `${money(s.recent.low, s.currency)} to ${money(s.recent.high, s.currency)}`
    : ''

const status = computed(() => {
  const c = props.reported.coverage
  const files = c.files_read + c.files_waiting
  return [
    `We’ve read ${count(c.files_read)} of ${count(files)} GDELT files since ${stamps.day(c.from)} for these headlines.`,
    c.unread
      ? `${c.unread} ${c.unread === 1 ? 'headline waits' : 'headlines wait'} to be read.`
      : '',
  ]
    .filter(Boolean)
    .join(' ')
})

const caveats = [
  {
    label: 'what the press sees',
    text: 'GDELT doesn’t crawl Bloomberg, Reuters, the Wall Street Journal or the Financial Times, so a figure they break shows up here when another outlet repeats it. We read headlines only, never the article.',
  },
  {
    label: 'how a figure is read',
    text: 'Our judge model labels each amount in a headline with its lab, what it measures and how firm it is. We keep a label only when the amount and the lab’s name are in the headline as written.',
  },
]
</script>

<template>
  <div class="space-y-3">
    <p class="text-xs text-toned">{{ status }}</p>

    <template v-if="reported.series.length">
      <TerminalTable
        caption="Each lab’s reported figures: the median of the reports in the 30 days up to the newest one, and the newest report"
        :columns="seriesColumns"
        :rows="inLabOrder(reported.series, (s) => s.lab)"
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
    <p v-else class="text-sm text-default">No headline has been read as a reported figure yet.</p>

    <TerminalTable
      v-if="reported.recent.length"
      caption="Recent headlines that state a lab’s revenue, valuation or funding, newest first"
      :columns="recentColumns"
      :rows="reported.recent"
      :row-key="headlineKey"
      row-header="title"
      align="top"
      nested
      stack
    >
      <template #cell-when="{ row }">
        <TerminalStamp :at="row.published_at" />
      </template>
      <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
      <template #cell-figure="{ row }">{{ figureLabel(row) }}</template>
      <template #cell-basis="{ row }">{{ BASIS_LABEL[row.basis] }}</template>
      <template #cell-amount="{ row }">{{ row.amount_text }}</template>
      <template #cell-title="{ row }">
        <TerminalPressReportCell :report="row" />
      </template>
    </TerminalTable>

    <TerminalSources :caveats="caveats" />
  </div>
</template>
