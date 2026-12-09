<script setup lang="ts">
// The forward calls' scoreboard, above the calls themselves: per kind of
// method, how many calls that ran it have settled, how far it landed from the
// filed figure, and how often it came closer than the baseline (the company's
// own past figures, held flat or grown at their own rate). A kind with too few
// settled calls states what it needs, never a number.

import type { ForwardScoreboard, ForwardScoreRow } from '../../../shared/utils/forward-scoreboard'

const props = defineProps<{ scoreboard: ForwardScoreboard }>()

const columns: TableColumn[] = [
  { key: 'label', label: 'Method rests on' },
  { key: 'settled', label: 'Settled', hint: 'calls', numeric: true, stack: 'labelled' },
  { key: 'open', label: 'Open', hint: 'calls', numeric: true, stack: 'labelled' },
  {
    key: 'error',
    label: 'Median error',
    hint: 'off the filed figure',
    numeric: true,
    stack: 'labelled',
  },
  { key: 'closer', label: 'Beat the baseline', hint: 'calls', numeric: true, stack: 'labelled' },
]

const needs = computed(() => `needs ${props.scoreboard.min_calls} settled`)

const error = (r: ForwardScoreRow) =>
  r.median_abs_error_pct === null ? needs.value : `${trimmed(r.median_abs_error_pct, 1)}%`

const closer = (r: ForwardScoreRow) => {
  if (r.family === 'own_history') return ''
  const c = r.closer_than_own_history
  return c ? `${grouped(c.wins)} of ${grouped(c.calls)}` : needs.value
}

const summary = computed(() => {
  const s = props.scoreboard
  if (!s.settled) return ''
  return `${grouped(s.in_range)} of ${grouped(s.settled)} settled calls landed inside the call’s range.`
})
</script>

<template>
  <div class="space-y-2 border-b border-default pb-4">
    <TerminalGap
      v-if="!scoreboard.settled"
      title="No call has settled yet."
      reason="Each is scored when the filing for its period prints."
    />
    <p v-else class="text-xs text-muted">{{ summary }}</p>
    <TerminalTable
      caption="Each kind of method over the settled calls"
      :columns="columns"
      :rows="scoreboard.rows"
      :row-key="(r) => r.family"
      nested
      stack
    >
      <template #cell-settled="{ row }">
        <span class="font-mono">{{ grouped(row.settled) }}</span>
      </template>
      <template #cell-open="{ row }">
        <span class="font-mono">{{ grouped(row.open) }}</span>
      </template>
      <template #cell-error="{ row }">
        <span :class="row.median_abs_error_pct === null ? 'text-xs text-muted' : 'font-mono'">{{
          error(row)
        }}</span>
      </template>
      <template #cell-closer="{ row }">
        <span :class="row.closer_than_own_history ? 'font-mono' : 'text-xs text-muted'">{{
          closer(row)
        }}</span>
      </template>
    </TerminalTable>
  </div>
</template>
