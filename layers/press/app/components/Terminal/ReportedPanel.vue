<script setup lang="ts">
// Reported figures on /revenue: what press headlines say each private lab
// earns, is worth and has raised. Kept apart from the filed figures above it:
// for figures given as fact, the median of the last 30 days of reports and the
// newest report, revenue split by the period it covers (ReportedSeriesTable);
// the funding rounds those reports add up to, checked against a filed sale where one exists (ReportedRoundsTable);
// then every recent headline, talks and forecasts included.

import type { ReportedData } from '../../../shared/types/reported'

const props = defineProps<{ reported: ReportedData }>()

const stamps = useStamps()

const BASIS_LABEL: Record<ReportedBasis, string> = {
  reported: 'Reported',
  sought: 'In talks',
  projected: 'Forecast',
}

const figureLabel = (h: Pick<ReportedHeadline, 'metric' | 'period'>) =>
  h.period ? `${REPORTED_METRIC_LABEL[h.metric]}, ${h.period}` : REPORTED_METRIC_LABEL[h.metric]

const recentColumns: TableColumn[] = [
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap', stack: 'inline' },
  { key: 'lab', label: 'Lab', stack: 'inline' },
  { key: 'figure', label: 'Figure', stack: 'inline' },
  { key: 'basis', label: 'Basis', stack: 'inline' },
  { key: 'amount', label: 'Amount', numeric: true },
  { key: 'title', label: 'Headline' },
]

const headlineKey = (h: ReportedHeadline) => `${h.url}|${h.metric}|${h.basis}|${h.amount_text}`

// Leads with figures reported in the last six months; older ones fold below.
const summary = computed(() =>
  splitReportedByAge(props.reported.series, props.reported.as_of ?? props.reported.computed_at),
)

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
      <p class="text-xs text-muted">
        Figures reported since {{ stamps.day(summary.cutoff) }}.
        <template v-if="summary.older.length">
          {{ summary.older.length }} last reported before then
          {{ summary.older.length === 1 ? 'is' : 'are' }} folded below.
        </template>
      </p>
      <TerminalReportedSeriesTable
        v-if="summary.current.length"
        :series="summary.current"
        caption="Each lab’s reported figures: the median of the reports in the 30 days up to the newest one, and the newest report"
      />
      <TerminalExpand
        v-if="summary.older.length"
        :show="`Older figures (${summary.older.length})`"
        hide="Hide older figures"
      >
        <TerminalReportedSeriesTable
          :series="summary.older"
          :caption="`Reported figures whose newest report is before ${stamps.day(summary.cutoff)}`"
        />
      </TerminalExpand>
    </template>
    <p v-else class="text-sm text-default">No headline has been read as a reported figure yet.</p>

    <TerminalExpand
      v-if="reported.rounds.length"
      :show="`Funding rounds the press reported, ${count(reported.rounds.length)} rounds`"
      hide="Hide the reported rounds"
    >
      <p class="text-xs text-muted">
        Reported by the press. A round is confirmed only when the lab’s own registration filing
        states a sale of the same size, and the private labs file none. Each round is two or more
        headlines that put a round of about the same size within weeks of each other.
      </p>
      <TerminalReportedRoundsTable
        :rounds="reported.rounds"
        caption="Each lab’s funding rounds as the press reported them, newest first, with the filed sale that checks each"
      />
    </TerminalExpand>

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
