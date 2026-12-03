<script setup lang="ts">
// One wave of the alpha program: every cell it registered before it ran,
// against its own family's bar and the all-tests bar side by side, so a cell
// that clears only the smaller family reads as that and no more.

import type { SignalFamilyCell, SignalFamilyView, SignalsData } from '../../../shared/utils/signals'

const props = defineProps<{ data: SignalsData; family: SignalFamilyView }>()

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
  if (!c.cell || c.cell.out.status !== 'ok') return 'Waiting'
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
    hint: 'in sample below, then the placebo',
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

const replacement = computed(() =>
  props.data.families.find((f) => f.id === props.family.superseded_by),
)

const bar = (p: number | null, n: number) =>
  p === null ? 'no tests yet' : `0.05 / ${n} = ${p.toPrecision(2)}`

const note = computed(
  () =>
    `Registered ${props.family.registered}. Wave bar ${bar(props.family.bonferroni_p, props.family.tests)}; all-tests bar ${bar(props.data.bonferroni_p, props.data.tests)}. ${props.family.holds} of ${props.family.cells.length} cells hold at the wave bar, ${props.family.holds_all} at both.`,
)
</script>

<template>
  <div>
    <p class="border-b border-default p-3 text-sm text-default">
      <template v-if="replacement">
        Replaced by
        <a :href="`#${replacement.id}`" class="text-highlighted underline underline-offset-2">{{
          replacement.label
        }}</a
        >, and kept as registered.
      </template>
      {{ family.note }}
    </p>
    <p class="border-b border-default p-3 text-xs text-muted">{{ note }}</p>
    <TerminalTable
      :caption="`${family.label}: every registered cell`"
      :columns="columns"
      :rows="family.cells"
      :row-key="(c) => `${c.series}|${c.ticker}|${c.horizon}`"
      align="top"
      flow
      stack
    >
      <template #cell-series="{ row }">
        <a :href="`#${row.series}`" class="text-highlighted">{{
          byId.get(row.series)?.label ?? row.series
        }}</a>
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
  </div>
</template>
