<script setup lang="ts">
// Each release's score on Epoch's Capabilities Index and where it sat against the
// closed frontier that day, newest first. The gap is read from the newest file
// (layers/models/server/utils/terminal-capability.ts); a model's own interval
// decides ahead, at or behind.

import type { CapabilityRow } from '../../../shared/types/capability'

defineProps<{
  rows: CapabilityRow[]
  caption: string
  /** The page's primary table: it runs with the page instead of its own scroll box. */
  flow?: boolean
  /** Leave out the lab name, on a page that is already one lab's. */
  scoped?: boolean
}>()

const columns: TableColumn[] = [
  {
    key: 'released',
    label: 'Released',
    class: 'whitespace-nowrap font-mono text-xs text-muted',
    stack: 'inline',
  },
  { key: 'model', label: 'Model' },
  { key: 'eci', label: 'ECI', hint: 'interval', numeric: true, stack: 'inline' },
  { key: 'frontier', label: 'Closed frontier then', stack: 'hide' },
  { key: 'gap', label: 'Against it' },
]

const stamps = useStamps()
const score = (n: number) => grouped(n, 1)

/** Under 45 days in days, then whole months. */
function lag(days: number): string {
  if (days < 45) return `${days} day${days === 1 ? '' : 's'}`
  const months = Math.round(days / 30.44)
  return `${months} month${months === 1 ? '' : 's'}`
}

const POSITION: Record<FrontierPosition, string> = {
  ahead: 'Ahead',
  at: 'At the frontier',
  behind: 'Behind',
  first: 'No earlier closed model',
}

function matchedLine(r: CapabilityRow): string | null {
  if (!r.matched_by || r.lag_days === null) return null
  const when = r.lag_days === 0 ? 'the same day' : `${lag(r.lag_days)} earlier`
  return `${r.lag_is_floor ? 'Closed had this score at least ' : 'Closed reached this score '}${when}`
}
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="rows"
    :row-key="(r) => r.model"
    row-header="model"
    :flow="flow"
    stack
  >
    <template #cell-released="{ row: r }">
      <time :datetime="r.released">{{ stamps.date(r.released) }}</time>
    </template>
    <template #cell-model="{ row: r }">
      <span class="flex flex-wrap items-baseline gap-x-2">
        <span v-if="!scoped" class="text-muted">{{ labName(r.lab) }}</span>
        <span class="text-highlighted">{{ r.model }}</span>
      </span>
      <span class="block text-xs text-muted">{{ r.accessibility }}</span>
    </template>
    <template #cell-eci="{ row: r }">
      <span class="text-highlighted">{{ score(r.eci) }}</span>
      <span v-if="r.ci_low !== null && r.ci_high !== null" class="block text-xs text-muted">
        {{ score(r.ci_low) }}–{{ score(r.ci_high) }}
      </span>
      <span v-else class="block text-xs text-muted">fixed anchor</span>
    </template>
    <template #cell-frontier="{ row: r }">
      <template v-if="r.frontier">
        <span>{{ r.frontier.model }}</span>
        <span class="block font-mono text-xs text-muted">{{ score(r.frontier.eci) }}</span>
      </template>
      <span v-else class="text-muted">None earlier</span>
    </template>
    <template #cell-gap="{ row: r }">
      <span :class="r.position === 'behind' ? 'text-default' : 'text-highlighted'">{{
        POSITION[r.position]
      }}</span>
      <span v-if="matchedLine(r)" class="block text-xs text-muted">{{ matchedLine(r) }}</span>
    </template>
  </TerminalTable>
</template>
