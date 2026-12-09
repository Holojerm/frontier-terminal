<script setup lang="ts">
// One table of deal reports with their results: the scored ones, or (behind a
// toggle) the ones no filed figure settles, with the reason.

defineProps<{ rows: GroundTruthDeal[]; caption: string }>()

const stamps = useStamps()
// A filed period label (`at 2026-09-30`) is part of an alert's identity on the server, so it
// stays as stored there and reads here.
const readable = (label: string) => label.replace(/\d{4}-\d\d-\d\d/g, (d) => stamps.day(d))

const METRIC_LABEL: Record<DealMetric, string> = {
  commitment: 'Compute or cloud contract',
  investment: 'Investment in the lab',
  financing: 'Loan or credit line',
  commitment_total: 'All of the lab’s commitments',
}

const resultText = (d: GroundTruthDeal) => {
  switch (d.state) {
    case 'matched':
      return `Matched, ${signedPercent(d.error_pct!)}`
    case 'missed':
      return `Missed, ${signedPercent(d.error_pct!)}`
    case 'restated':
      return 'Already filed, not scored'
    case 'near':
      return `Matched by amount alone, ${signedPercent(d.error_pct!)}. Unscored.`
    case 'open':
      return EMPTY.noneFiled
    default:
      return 'No filed figure settles it'
  }
}

const filedText = (d: GroundTruthDeal) =>
  d.filed
    ? `${d.filed.label}, ${readable(d.filed.period)}: ${roundBillions(d.filed.value)}. ${d.filed.filer} ${d.filed.form}, filed ${stamps.day(d.filed.first_filed)}.`
    : ''

// The panel names the filers we read once; a row only says its filer isn't one.
const whyText = (d: GroundTruthDeal) => (d.reason === 'no-filer' ? 'Not a filer we read.' : d.why)

const columns: TableColumn[] = [
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap', stack: 'inline' },
  { key: 'lab', label: 'Lab', stack: 'inline' },
  { key: 'title', label: 'Headline', class: 'min-w-64 max-sm:min-w-0' },
  { key: 'amount', label: 'Amount', numeric: true },
  { key: 'with', label: 'With' },
  { key: 'result', label: 'Result', class: 'min-w-48 max-sm:min-w-0' },
]

const dealKey = (d: GroundTruthDeal) => `${d.url}|${d.metric}|${d.amount_text}|${d.counterparty}`
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="rows"
    :row-key="dealKey"
    row-header="title"
    align="top"
    nested
    stack
  >
    <template #cell-when="{ row }">
      <TerminalStamp :at="row.published_at" />
    </template>
    <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
    <template #cell-title="{ row }">
      <TerminalPressReportCell :report="row" />
    </template>
    <template #cell-amount="{ row }">{{ row.amount_text }}</template>
    <template #cell-with="{ row }">
      {{ row.counterparty ?? 'All suppliers' }}
      <span class="block text-xs text-muted">{{ METRIC_LABEL[row.metric] }}</span>
    </template>
    <template #cell-result="{ row }">
      {{ resultText(row) }}
      <span v-if="row.filed" class="block text-xs text-muted">
        {{ filedText(row) }}
        <TerminalSourceLink
          :url="row.filed.filing_url"
          class="underline underline-offset-2 hover:text-primary"
          >Filing</TerminalSourceLink
        >
      </span>
      <span v-else-if="whyText(row)" class="block text-xs text-muted">{{ whyText(row) }}</span>
    </template>
  </TerminalTable>
</template>
