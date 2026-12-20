<script setup lang="ts">
// The agent products a status page names as a component, one row each: the
// incidents filed under it in the newest window against the prior one, the time
// one was open, and what is open now. A count is "incidents that name this
// component", and most name others too. A window that opens before the lab's
// incidents first carried components is marked partial, not low.

import type { IncidentProductView, IncidentsData } from '../../../shared/types/incidents'

const props = defineProps<{ incidents: Omit<IncidentsData, 'incidents'> }>()

const stamps = useStamps()

/** True when the product's history starts after the window that opens `windows` lengths back. */
const partial = (p: IncidentProductView, windows: 1 | 2) =>
  p.coverage_from !== null &&
  p.coverage_from >
    new Date(
      Date.parse(p.window_to ?? props.incidents.window_to) -
        windows * props.incidents.window_days * DAY_MS,
    ).toISOString()

const partialText = (p: IncidentProductView) =>
  `${labName(p.provider)}’s incidents carry components since ${stamps.absolute(p.coverage_from!)}. The window is partial until our checks cover all of it.`

/** "42m", "3h 5m": the incident list's duration form; whole hours from ten hours up. */
const minutes = (m: number) =>
  m < 60 ? `${m}m` : m >= 600 ? `${Math.round(m / 60)}h` : `${Math.floor(m / 60)}h ${m % 60}m`

const columns = computed<TableColumn[]>(() => [
  { key: 'display', label: 'Product', class: 'whitespace-nowrap' },
  { key: 'last', label: `Last ${props.incidents.window_days}d`, numeric: true, stack: 'inline' },
  { key: 'prior', label: `Prior ${props.incidents.window_days}d`, numeric: true, stack: 'inline' },
  {
    key: 'hours',
    label: 'Time open',
    hint: `last ${props.incidents.window_days}d`,
    numeric: true,
    stack: 'inline',
  },
  { key: 'open', label: 'Open', numeric: true, stack: 'inline' },
  { key: 'source', label: 'Source', keep: true, stack: 'inline' },
])
</script>

<template>
  <TerminalTable
    caption="Status-page incidents filed under each agent product’s component: newest window, prior window, time open, and open now"
    :columns="columns"
    :rows="incidents.products"
    :row-key="(p) => p.key"
    :gap="(p) => p.coverage_from === null"
    stack
  >
    <template #cell-display="{ row: p }">
      {{ p.display }}
      <span class="block text-xs text-muted">{{ labName(p.provider) }}</span>
    </template>
    <template #cell-last="{ row: p }">
      <span class="text-xs text-muted sm:hidden">Last {{ incidents.window_days }}d </span>
      <span class="text-highlighted">{{ p.last_window }}</span>
      <TerminalCaveatMark
        v-if="partial(p, 1)"
        :name="`Why ${p.display}’s newest window is partial`"
        :text="partialText(p)"
      />
    </template>
    <template #cell-prior="{ row: p }">
      <span class="text-xs text-muted sm:hidden">prior </span>{{ p.prior_window }}
      <TerminalCaveatMark
        v-if="partial(p, 2)"
        :name="`Why ${p.display}’s prior window is partial`"
        :text="partialText(p)"
      />
    </template>
    <template #cell-hours="{ row: p }">
      <span class="text-xs text-muted sm:hidden">open for </span
      >{{ minutes(p.minutes_open_last_window) }}
    </template>
    <template #cell-open="{ row: p }">
      <span class="text-xs text-muted sm:hidden">open now </span>
      <span :class="p.open.length ? 'text-warning' : undefined">{{ p.open.length }}</span>
    </template>
    <template #cell-source="{ row: p }">
      <TerminalSources :sources="p.sources.slice(0, 1)" />
    </template>
    <template #gap="{ row: p }">
      <TerminalGap
        inline
        :title="EMPTY.notReadable"
        :reason="`No incident we hold from ${labName(p.provider)}’s status feed names a component yet.`"
        :name="`Why ${p.display} has no incident count`"
      />
    </template>
  </TerminalTable>
</template>
