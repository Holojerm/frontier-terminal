<script setup lang="ts">
// Revenue as filed with the SEC, and the press reports scored against it.

const props = defineProps<{ data: LabData; compact?: boolean }>()

const sheet = computed(() => props.data.sheet.value)
const summary = computed(() => props.data.summary.value)
const display = props.data.display
const lab = props.data.lab
const truth = computed(() => props.data.truth.data.value)
const fold = computed(() => props.data.fold.value)
const rounds = computed(() => props.data.reported.data.value?.rounds ?? [])

const headline = computed<SheetFigure[]>(() => {
  const r = sheet.value.revenue
  const newest = r.lines[0]
  return [
    newest
      ? {
          label: `Revenue, ${newest.period}`,
          value: newest.value,
          delta: null,
          lines: [r.scope ?? newest.label].filter(Boolean),
          gap: null,
          ref: newest.ref,
        }
      : gapFigure('SEC revenue', r.gap ?? revenueGap(null)!),
  ]
})
const notCovered = computed(() => notCoveredOf([[headline.value[0]!, 'SEC revenue filings']]))
const revenueOf = computed(() => {
  const d = props.data.revenue.data.value
  const view = summary.value.revenue.view
  return d && view && view.disclosure !== 'none' ? { ...d, providers: [view] } : null
})
</script>

<template>
  <template v-if="compact">
    <LabBlock
      v-if="fold.show.revenue"
      id="revenue"
      title="Disclosed revenue"
      :note="sheet.revenue.scope"
      compact
    >
      <TerminalTable
        :caption="`${display} revenue as filed with the SEC, newest period first`"
        :columns="[
          { key: 'period', label: 'Period' },
          { key: 'value', label: 'Revenue', numeric: true, class: 'font-mono', stack: 'inline' },
        ]"
        :rows="sheet.revenue.lines"
        :row-key="(r) => r.key"
        nested
        flow
      >
        <template #cell-value="{ row }">{{ row.value }}<TearSheetRef :n="row.ref" /></template>
      </TerminalTable>
    </LabBlock>
    <LabBlock
      v-if="fold.show.truth"
      id="truth"
      title="Press against filings"
      :note="sheet.truth.lines.length ? 'Each filed figure, and the reports before it' : null"
      compact
    >
      <p class="text-xs text-muted">{{ sheet.truth.summary.join(' ') }}</p>
      <TerminalTable
        v-if="sheet.truth.lines.length"
        :caption="`${display} revenue as filed, against the press reports published before the filing`"
        :columns="[
          { key: 'period', label: 'Period' },
          { key: 'filed', label: 'Filed', numeric: true, class: 'font-mono', stack: 'labelled' },
          {
            key: 'reports',
            label: 'Reports',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
          {
            key: 'median',
            label: 'Median report',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
          { key: 'error', label: 'Off by', numeric: true, class: 'font-mono', stack: 'labelled' },
        ]"
        :rows="sheet.truth.lines"
        :row-key="(r) => r.key"
        nested
        flow
        stack
      >
        <template #cell-filed="{ row }">{{ row.filed }}<TearSheetRef :n="row.ref" /></template>
      </TerminalTable>
    </LabBlock>
    <LabBlock
      v-if="fold.show.rounds"
      id="rounds"
      title="Funding rounds the press reported"
      note="Reported, unconfirmed: no filing we read confirms these"
      compact
    >
      <TerminalTable
        :caption="`${display} funding rounds as the press reported them, unconfirmed, newest first`"
        :columns="[
          { key: 'date', label: 'First reported' },
          { key: 'amount', label: 'Amount', numeric: true, class: 'font-mono', stack: 'inline' },
          {
            key: 'valuation',
            label: 'Valuation',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
          {
            key: 'reports',
            label: 'Reports',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
        ]"
        :rows="sheet.rounds"
        :row-key="(r) => r.key"
        nested
        flow
        stack
      >
        <template #cell-amount="{ row }">{{ row.amount }}<TearSheetRef :n="row.ref" /></template>
        <template #cell-valuation="{ row }">{{ row.valuation ?? EMPTY.notDisclosed }}</template>
      </TerminalTable>
    </LabBlock>
  </template>

  <div v-else id="revenue" class="grid gap-6">
    <TerminalNotCovered :entity="display" :items="notCovered" />
    <LabFigures :figures="headline" :sources="sheet.sources" />
    <TerminalPanel
      v-if="revenueOf"
      id="revenue-filed"
      title="Disclosed revenue"
      note="What the lab, or its public parent, has reported to the SEC."
      :more="{ label: 'Every lab’s revenue', to: '/revenue' }"
    >
      <TerminalRevenuePanel :revenue="revenueOf" />
    </TerminalPanel>
    <TerminalGroundTruth v-if="truth" :truth="truth" :lab="lab" />
    <TerminalPanel
      v-if="rounds.length"
      id="rounds"
      title="Funding rounds the press reported"
      note="Reported, unconfirmed. No filing we read confirms these. Each is two or more headlines that put a round of about the same size within weeks of each other."
      :more="{ label: 'Every lab’s reported figures', to: '/revenue' }"
    >
      <TerminalReportedRoundsTable
        :rounds="rounds"
        :caption="`${display} funding rounds as the press reported them, unconfirmed, newest first`"
      />
    </TerminalPanel>
  </div>
</template>
