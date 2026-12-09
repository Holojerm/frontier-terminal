<script setup lang="ts">
// One wave of the alpha program: every cell it registered before it ran,
// against its own family's bar and the all-tests bar side by side, so a cell
// that clears only the smaller family reads as that and no more.

import type { SignalFamilyCell, SignalFamilyView, SignalsData } from '../../../shared/utils/signals'

const props = defineProps<{ data: SignalsData; family: SignalFamilyView }>()

const stamps = useStamps()

const byId = computed(() => new Map(props.data.series.map((s) => [s.id, s])))

/** A correlation for a series of figures, a mean abnormal return for a series of events. */
const fmtStat = (series: string, stat: SignalStat | undefined) => {
  if (!stat || stat.status !== 'ok' || stat.estimate === null) return 'not enough history'
  const p =
    stat.p_value === null
      ? ''
      : stat.p_value < 0.001
        ? ', p < 0.001'
        : `, p ${grouped(stat.p_value, 3)}`
  const estimate =
    byId.value.get(series)?.test === 'event'
      ? signedPercent(stat.estimate * 100)
      : `r ${grouped(stat.estimate, 2)}`
  return `${estimate}${p}`
}

const verdict = (c: SignalFamilyCell) => {
  if (!c.cell || c.cell.out.status !== 'ok') return c.retired ? 'Retired' : 'Waiting'
  if (signalFamilyCellHolds(c, props.data.bonferroni_p)) return 'Holds, both bars'
  if (signalFamilyCellHolds(c, props.family.bonferroni_p)) return 'Holds, wave bar only'
  return 'Doesn’t hold'
}

const PREDICTED: Record<SignalFamilyCell['direction'], string> = {
  up: 'Rises with it',
  down: 'Falls as it rises',
  either: 'Moves with it, either way',
}

const columns: TableColumn[] = [
  { key: 'series', label: 'Series' },
  { key: 'ticker', label: 'Ticker', stack: 'inline' },
  { key: 'horizon', label: 'Horizon', stack: 'inline' },
  { key: 'direction', label: 'Predicted', stack: 'inline' },
  {
    key: 'out',
    label: 'Held out',
    hint: 'in sample and placebo below',
    class: 'sm:whitespace-nowrap',
  },
  { key: 'verdict', label: 'Result' },
]

/** The share of sign shuffles that did as well as the real result, for a pooled cell that has one. */
const shuffled = (c: SignalFamilyCell) => {
  const run = byId.value.get(c.series)?.permutation
  const p = run?.cells.find((x) => x.horizon === c.horizon)?.out ?? null
  if (!run || p === null) return ''
  const least = 1 / (run.draws + 1)
  return `signs shuffled: ${p <= least * 1.0001 ? `p < ${trimmed(least, 4)}` : `p ${grouped(p, 3)}`}`
}

const bar = (p: number | null) => (p === null ? 'no tests yet' : `p < ${p.toPrecision(2)}`)

const note = computed(
  () =>
    `Wave bar ${bar(props.family.bonferroni_p)} over its ${props.family.tests} cells, all-tests bar ${bar(props.data.bonferroni_p)}. ${props.family.holds} hold at the wave bar, ${props.family.holds_all} at both.`,
)

const REPO = 'https://github.com/Holojerm/frontier-terminal'
// Where a reader can check the cells against the commit that registered them.
const registeredIn = computed(() => {
  const { commit, pr } = props.family
  if (commit)
    return { label: `Registered in ${commit.slice(0, 7)}`, to: `${REPO}/commit/${commit}` }
  if (pr) return { label: `Registered in #${pr}`, to: `${REPO}/pull/${pr}` }
  return null
})

const retiredNote = (c: SignalFamilyCell) =>
  c.retired ? `series retired ${stamps.day(c.retired)}, still counted` : ''

// Cells still short of history fold under one line, so a wave opens on its results.
const isWaiting = (c: SignalFamilyCell) => !c.cell || c.cell.out.status !== 'ok'
const tested = computed(() => props.family.cells.filter((c) => !isWaiting(c)))
const waiting = computed(() => props.family.cells.filter(isWaiting))
const cellKey = (c: SignalFamilyCell) => `${c.series}|${c.ticker}|${c.horizon}`
</script>

<template>
  <div>
    <p class="border-b border-default p-3 text-xs text-muted">
      {{ note }}
      <a
        v-if="registeredIn"
        :href="registeredIn.to"
        class="underline underline-offset-2 hover:text-highlighted"
        >{{ registeredIn.label }}</a
      >
    </p>
    <TerminalTable
      v-if="tested.length"
      :caption="`${family.label}: every cell with a held-out result`"
      :columns="columns"
      :rows="tested"
      :row-key="cellKey"
      align="top"
      stack
    >
      <template #cell-series="{ row }">
        <a :href="`#${row.series}`" class="text-highlighted">{{
          byId.get(row.series)?.label ?? row.series
        }}</a>
        <span v-if="row.retired" class="block text-xs text-muted">{{ retiredNote(row) }}</span>
      </template>
      <template #cell-ticker="{ row }">
        <span class="font-mono">{{
          row.ticker === POOLED_TICKER ? 'All, pooled' : row.ticker
        }}</span>
      </template>
      <template #cell-horizon="{ row }">
        <span class="font-mono">{{ row.horizon }}d</span>
      </template>
      <template #cell-direction="{ row }">{{ PREDICTED[row.direction] }}</template>
      <template #cell-out="{ row }">
        <span class="font-mono">{{ fmtStat(row.series, row.cell?.out) }}</span>
        <span class="block font-mono text-xs text-muted"
          >({{ fmtStat(row.series, row.cell?.in) }})</span
        >
        <span v-if="shuffled(row)" class="block font-mono text-xs text-muted">{{
          shuffled(row)
        }}</span>
      </template>
      <template #cell-verdict="{ row }">
        <span :class="verdict(row).startsWith('Holds') ? 'text-primary' : 'text-muted'">{{
          verdict(row)
        }}</span>
      </template>
    </TerminalTable>
    <TerminalExpand
      v-if="waiting.length"
      :show="`+${grouped(waiting.length)} waiting on history`"
      hide="Hide the cells waiting on history"
      class="px-3 py-1"
    >
      <TerminalTable
        :caption="`${family.label}: cells waiting on history`"
        :columns="columns"
        :rows="waiting"
        :row-key="cellKey"
        align="top"
        stack
      >
        <template #cell-series="{ row }">
          <a :href="`#${row.series}`" class="text-highlighted">{{
            byId.get(row.series)?.label ?? row.series
          }}</a>
          <span v-if="row.retired" class="block text-xs text-muted">{{ retiredNote(row) }}</span>
        </template>
        <template #cell-ticker="{ row }">
          <span class="font-mono">{{
            row.ticker === POOLED_TICKER ? 'All, pooled' : row.ticker
          }}</span>
        </template>
        <template #cell-horizon="{ row }">
          <span class="font-mono">{{ row.horizon }}d</span>
        </template>
        <template #cell-direction="{ row }">{{ PREDICTED[row.direction] }}</template>
        <template #cell-out="{ row }">
          <span class="font-mono">{{ fmtStat(row.series, row.cell?.out) }}</span>
          <span class="block font-mono text-xs text-muted"
            >({{ fmtStat(row.series, row.cell?.in) }})</span
          >
          <span v-if="shuffled(row)" class="block font-mono text-xs text-muted">{{
            shuffled(row)
          }}</span>
        </template>
        <template #cell-verdict="{ row }">
          <span :class="verdict(row).startsWith('Holds') ? 'text-primary' : 'text-muted'">{{
            verdict(row)
          }}</span>
        </template>
      </TerminalTable>
    </TerminalExpand>
  </div>
</template>
