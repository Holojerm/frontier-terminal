<script setup lang="ts">
// One run of scorecard rows: a series by name (its recipe id stays in the CSV),
// what it measures, the tickers it is tested against, its history, and its held-out result at the ticker and
// horizon the scorecard picked, with the full grid of every ticker and horizon
// behind a toggle. A waiting run states what each series still needs in place
// of a result, never a number.

import type { SignalScorecardRow, SignalsData } from '../../../shared/utils/signals'

const props = defineProps<{
  data: SignalsData
  rows: SignalScorecardRow[]
  caption: string
  /** Series without a held-out result yet. */
  waiting?: boolean
  /** Retired series, which keep running and counting but no longer group by verdict. */
  retired?: boolean
}>()

const stamps = useStamps()

// A long basket folds to its count, so one series isn't a screen of tickers.
const TICKERS_SHOWN = 8

const fmtEstimate = (s: SignalSeriesView, stat: SignalStat) => {
  if (stat.estimate === null) return ''
  if (s.test === 'lead_lag') return `r ${grouped(stat.estimate, 2)}`
  return signedPercent(stat.estimate * 100)
}

const fmtP = (p: number | null) =>
  p === null ? '' : p < 0.001 ? 'p < 0.001' : `p ${grouped(p, 3)}`

const holds = (cell: SignalCell) => signalCellHolds(cell, props.data.bonferroni_p)

const columns = computed<TableColumn[]>(() => [
  { key: 'label', label: 'Series' },
  { key: 'entity', label: 'Measures', stack: 'inline' },
  { key: 'tickers', label: 'Tested against', class: 'min-w-40' },
  // On a phone the count and its span, and the result and its p, each run on one line.
  {
    key: 'history',
    label: 'History',
    hint: 'periods or event days',
    class: 'sm:whitespace-nowrap',
    stack: 'labelled',
  },
  props.waiting
    ? { key: 'needs', label: 'Needs', hint: 'held out', stack: 'labelled' }
    : {
        key: 'best',
        label: 'Best held out',
        hint: 'smallest p of its tests',
        class: 'sm:whitespace-nowrap',
        stack: 'labelled',
      },
])

const GROUP: Record<SignalScorecardRow['verdict'], string> = {
  clears: 'Clear the all-tests bar held out',
  wave: 'Hold at their wave’s bar held out',
  tested: 'Tested, clear neither bar',
  waiting: 'Waiting on history',
}

const needs = (s: SignalSeriesView) =>
  s.pooled
    ? `${props.data.min_sample.pooled.out} quarters with an event`
    : s.test === 'event'
      ? `${props.data.min_sample.event.out} event days`
      : `${props.data.min_sample.lead_lag.out} periods`

/** A pooled series has one row, over every company at once. */
const tickerLabel = (ticker: string) => (ticker === POOLED_TICKER ? 'All, pooled' : ticker)

const gridColumns = computed<TableColumn[]>(() => [
  { key: 'ticker', label: 'Ticker' },
  ...props.data.horizons.map((h) => ({
    key: `h${h}`,
    label: `${h} day${h === 1 ? '' : 's'}`,
    hint: 'held out (in sample)',
    numeric: true,
  })),
])

const statText = (s: SignalSeriesView, stat: SignalStat) =>
  stat.status === 'ok' ? `${fmtEstimate(s, stat)}, ${fmtP(stat.p_value)}` : `too few (n ${stat.n})`

/** One row per ticker, each horizon's held-out and in-sample text ready to print. */
const gridRows = (s: SignalSeriesView) =>
  (s.pooled ? [POOLED_TICKER] : s.tickers).map((ticker) => ({
    ticker,
    cells: Object.fromEntries(
      props.data.horizons.map((h) => {
        const c = s.cells.find((x) => x.ticker === ticker && x.horizon === h)
        return [
          `h${h}`,
          c
            ? { out: statText(s, c.out), in: statText(s, c.in), holds: holds(c) }
            : { out: '', in: '', holds: false },
        ]
      }),
    ) as Record<string, { out: string; in: string; holds: boolean }>,
  }))
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="rows"
    :row-key="(r) => r.id"
    :row-id="(r) => r.id"
    :group="waiting || retired ? undefined : (r) => GROUP[r.verdict]"
    align="top"
    flow
    stack
  >
    <template #cell-label="{ row }">
      <span class="block text-highlighted">{{ row.label }}</span>
      <span v-if="row.retired" class="block text-xs text-muted"
        >Retired {{ stamps.day(row.retired.date) }}. {{ row.retired.reason }}</span
      >
      <TerminalExpand v-if="row.observations > 0" show="All tests" hide="Hide tests">
        <TerminalTable
          :caption="`${row.label}: every ticker and horizon`"
          :columns="gridColumns"
          :rows="gridRows(row)"
          :row-key="(g) => g.ticker"
          nested
        >
          <template #cell-ticker="{ row: g }">{{ tickerLabel(g.ticker) }}</template>
          <template v-for="h in data.horizons" :key="h" #[`cell-h${h}`]="{ row: g }">
            <span :class="g.cells[`h${h}`]?.holds ? 'text-primary' : ''">{{
              g.cells[`h${h}`]?.out
            }}</span>
            <span class="block text-muted">({{ g.cells[`h${h}`]?.in }})</span>
          </template>
        </TerminalTable>
      </TerminalExpand>
    </template>
    <template #cell-entity="{ row }">
      {{ row.entity.label }}
      <!-- The page that shows the data the series reads. -->
      <NuxtLink
        v-if="row.page"
        :to="row.page.path"
        class="block text-xs text-muted underline underline-offset-2 hover:text-default max-sm:ml-1.5 max-sm:inline"
        >{{ row.page.title }}</NuxtLink
      >
    </template>
    <template #cell-tickers="{ row }">
      <span v-if="row.tickers.length <= TICKERS_SHOWN" class="font-mono">{{
        row.tickers.join(' ')
      }}</span>
      <details v-else class="text-xs">
        <summary class="cursor-pointer text-muted">
          {{ grouped(row.tickers.length) }} companies
        </summary>
        <span class="font-mono">{{ row.tickers.join(' ') }}</span>
      </details>
    </template>
    <template #cell-history="{ row }">
      <template v-if="row.error">
        <TerminalGap inline :title="EMPTY.notReadable" :reason="row.error" />
      </template>
      <template v-else>
        <span class="font-mono">{{ row.observations }}</span>
        <span v-if="row.from && row.to" class="text-xs text-muted max-sm:ml-2 sm:block">
          {{ stamps.day(row.from) }} to {{ stamps.day(row.to) }}
        </span>
      </template>
    </template>
    <template #cell-best="{ row }">
      <template v-if="row.best">
        <span class="font-mono" :class="holds(row.best) ? 'text-primary' : ''">
          {{ tickerLabel(row.best.ticker) }} {{ row.best.horizon }}d
          {{ fmtEstimate(row, row.best.out) }}
        </span>
        <span class="font-mono text-xs text-muted max-sm:ml-2 sm:block">
          {{ fmtP(row.best.out.p_value) }}, n {{ row.best.out.n }}
        </span>
      </template>
      <span v-else class="text-xs text-muted">No held-out result</span>
    </template>
    <template #cell-needs="{ row }">
      <span class="text-xs text-muted">{{ needs(row) }}</span>
    </template>
  </TerminalTable>
</template>
