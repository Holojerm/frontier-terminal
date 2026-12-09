<script setup lang="ts">
// Where every claim stands, first on the thesis page: its status and its newest reading
// against the level it dies at, each row a link to the claim's own card below. A judged
// claim has no reading, so it prints how many events were rated.

import type { ClaimView } from '../../../shared/utils/thesis-types'

defineProps<{ claims: ClaimView[] }>()

const stamps = useStamps()

const format = (claim: ClaimView, value: number) =>
  formatValue(valueKind(claim.latest?.detail, claim.format), value)

// On a phone the status and the reading share the line under the claim.
const columns: TableColumn[] = [
  { key: 'claim', label: 'Claim' },
  { key: 'status', label: 'Status', class: 'whitespace-nowrap', stack: 'inline' },
  { key: 'reading', label: 'Newest reading', numeric: true, stack: 'inline' },
  // Printed beside the reading on a phone, and only where the claim has one.
  { key: 'kill', label: 'Kill line', numeric: true, stack: 'hide' },
]
</script>

<template>
  <TerminalTable
    caption="Each claim’s status and newest reading"
    :columns="columns"
    :rows="claims"
    :row-key="(c) => c.id"
    align="top"
    nested
    stack
  >
    <template #cell-claim="{ row: c }">
      <a :href="`#claim-${c.n}`" class="text-highlighted underline underline-offset-2">
        <span class="text-muted">{{ c.n }}.</span> {{ c.text }}
      </a>
    </template>
    <template #cell-status="{ row: c }">
      <ThesisStatusBadge :status="c.status" size="sm" />
    </template>
    <template #cell-reading="{ row: c }">
      <template v-if="c.latest">
        <span class="text-highlighted">{{ format(c, c.latest.value) }}</span>
        <span class="ml-2 font-sans text-xs text-muted">{{ stamps.day(c.latest.date) }}</span>
        <span
          v-if="typeof c.kill_line === 'number'"
          class="ml-2 font-sans text-xs text-muted sm:hidden"
          >kill line <span class="font-mono">{{ format(c, c.kill_line) }}</span></span
        >
      </template>
      <span v-else-if="c.signal_kind === 'judged'" class="font-sans text-xs text-muted">
        {{ c.verdicts.length }} rated {{ c.verdicts.length === 1 ? 'event' : 'events' }}
      </span>
      <span v-else class="font-sans text-xs text-muted">No reading yet</span>
    </template>
    <template #cell-kill="{ row: c }">
      <template v-if="typeof c.kill_line === 'number'">{{ format(c, c.kill_line) }}</template>
      <!-- A judged claim has no kill line: no figure applies. -->
      <span v-else data-empty></span>
    </template>
  </TerminalTable>
</template>
