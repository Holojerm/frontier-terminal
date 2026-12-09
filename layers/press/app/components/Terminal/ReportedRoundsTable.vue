<script setup lang="ts">
// The private labs' funding rounds as the press reported them (roundsOf in
// layers/press/server/utils/terminal-reported-rounds.ts), grouped by lab, newest first,
// each with the preferred-stock sale the lab's own filing states, where one does
// (scoreRounds). /revenue's reported panel, /credit's raises panel, the lab page and
// /ground-truth draw it.

import type { ReportedRound } from '../../../shared/types/reported'

const props = defineProps<{ rounds: readonly ReportedRound[]; caption: string }>()

const stamps = useStamps()
const figures = useFigures()

const money = (amount: number, currency: 'USD' | 'EUR') =>
  currency === 'EUR' ? figures.usd(amount).replace('$', '€') : figures.usd(amount)

// On a phone the table stacks, so the amounts sit under the date.
const columns: TableColumn[] = [
  { key: 'first', label: 'First reported', class: 'whitespace-nowrap' },
  { key: 'amount', label: 'Amount', numeric: true, hint: 'median of the reports' },
  { key: 'valuation', label: 'Valuation', numeric: true },
  { key: 'reports', label: 'Reports', numeric: true },
  { key: 'filing', label: 'Filing', class: 'min-w-48 max-sm:min-w-0' },
]

type Filed = NonNullable<ReportedRound['filed']>

const resultText = (f: Filed) => {
  switch (f.state) {
    case 'confirmed':
      return `Confirmed, ${signedPercent(f.error_pct)}`
    case 'differs':
      return `Differs, ${signedPercent(f.error_pct)}`
    default:
      return 'Already filed, not checked'
  }
}

const months = (f: Filed) =>
  monthYear(f.start) === monthYear(f.end)
    ? monthYear(f.start)
    : `${monthYear(f.start)} to ${monthYear(f.end)}`

const seriesText = (f: Filed) =>
  f.series.length === 1
    ? `Series ${f.series[0]}`
    : `Series ${f.series.slice(0, -1).join(', ')} and ${f.series.at(-1)}`

const filedText = (f: Filed) =>
  `${seriesText(f)}, ${months(f)}: ${f.approximate ? 'about ' : ''}${figures.usd(f.amount)}. ${f.form}, first filed ${stamps.day(f.first_filed)}.`

const rows = computed(() =>
  props.rounds.map((r) => ({
    key: `${r.lab}|${r.currency}|${r.first_reported}`,
    lab: labName(r.lab),
    r,
  })),
)
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="rows"
    :row-key="(row) => row.key"
    :group="(row) => row.lab"
    align="top"
    nested
  >
    <template #cell-first="{ row }">
      {{ stamps.day(row.r.first_reported) }}
      <span class="block text-xs text-muted">
        <TerminalSourceLink
          :url="row.r.first.url"
          class="text-primary underline underline-offset-2"
          >{{ row.r.first.outlet }}</TerminalSourceLink
        >
      </span>
      <span v-if="row.r.in_talks_from" class="block text-xs text-muted"
        >In talks from {{ stamps.day(row.r.in_talks_from) }}</span
      >
      <span class="block">
        <TerminalProvenanceTag
          :source-url="row.r.first.source_url"
          :fetched-at="row.r.first.fetched_at"
        />
      </span>
    </template>
    <template #cell-amount="{ row }">
      {{ money(row.r.amount, row.r.currency) }}
      <span v-if="row.r.low !== row.r.high" class="block text-xs text-muted"
        >{{ money(row.r.low, row.r.currency) }} to {{ money(row.r.high, row.r.currency) }}</span
      >
    </template>
    <template #cell-valuation="{ row }">
      <span v-if="row.r.valuation !== null">{{ money(row.r.valuation, row.r.currency) }}</span>
      <span v-else class="text-muted">{{ EMPTY.notDisclosed }}</span>
    </template>
    <template #cell-reports="{ row }">{{ grouped(row.r.reports) }}</template>
    <template #cell-filing="{ row }">
      <template v-if="row.r.filed">
        {{ resultText(row.r.filed) }}
        <span class="block text-xs text-muted">
          {{ filedText(row.r.filed) }}
          <TerminalSourceLink
            :url="row.r.filed.filing_url"
            class="underline underline-offset-2 hover:text-primary"
            >Filing</TerminalSourceLink
          >
        </span>
        <span class="block">
          <TerminalProvenanceTag
            :source-url="row.r.filed.source_url"
            :fetched-at="row.r.filed.fetched_at"
          />
        </span>
      </template>
      <span v-else class="text-muted">{{ EMPTY.noneFiled }}</span>
    </template>
  </TerminalTable>
</template>
