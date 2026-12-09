<script setup lang="ts">
// The private labs' funding rounds as the press reported them (roundsOf in
// layers/press/server/utils/terminal-reported-rounds.ts), grouped by lab, newest first.
// Every one is unconfirmed: the caller says so beside the table. /revenue's reported
// panel and /credit's raises panel both draw it.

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
]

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
  </TerminalTable>
</template>
