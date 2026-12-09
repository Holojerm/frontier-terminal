<script setup lang="ts">
// Status-page incidents, newest first, each linked to the vendor's incident
// page and stamped with the fetch it was read from. `lab` is one lab's short
// list: no lab, impact, duration or component columns. Impact prints on one scale
// (impactLevel) so the column compares across vendors; the vendor's own word is
// its tooltip, and an unknown word prints as given.

import type { IncidentView } from '../../../shared/types/incidents'

const props = defineProps<{ caption: string; incidents: IncidentView[]; lab?: boolean }>()

const LEVEL_COLOR = { minor: 'neutral', major: 'warning', outage: 'error' } as const

/** Minutes between start and resolution, as printed by the feed; null while open. */
const durationText = (i: IncidentView): string | null => {
  if (i.resolved_at === null) return null
  const minutes = Math.round((Date.parse(i.resolved_at) - Date.parse(i.started_at)) / 60_000)
  if (!Number.isFinite(minutes) || minutes < 0) return null
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const started: TableColumn = {
  key: 'started',
  label: 'Started',
  class: 'whitespace-nowrap font-mono text-xs',
  stack: 'inline',
}
const title: TableColumn = { key: 'title', label: 'Incident' }
const source: TableColumn = { key: 'source', label: 'Read from', stack: 'inline' }
const columns = computed<TableColumn[]>(() =>
  props.lab
    ? [
        started,
        title,
        { key: 'status', label: 'Status', class: 'whitespace-nowrap font-mono text-xs text-muted' },
        source,
      ]
    : [
        started,
        { key: 'provider', label: 'Lab', class: 'whitespace-nowrap', stack: 'inline' },
        title,
        { key: 'impact', label: 'Impact', class: 'text-xs', stack: 'inline' },
        { key: 'status', label: 'Status', stack: 'inline' },
        { key: 'duration', label: 'Duration', numeric: true, class: 'text-xs', stack: 'labelled' },
        source,
      ],
)
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="incidents"
    :row-key="(i) => i.entity_key"
    row-header="title"
    :align="lab ? undefined : 'top'"
    :flow="!lab"
    :stack="!lab"
  >
    <template #cell-started="{ row: i }">
      <TerminalStamp :at="i.started_at" />
    </template>
    <template #cell-provider="{ row: i }">{{ labName(i.provider) }}</template>
    <template #cell-title="{ row: i }">
      <TerminalSourceLink
        :url="i.incident_url"
        class="text-highlighted underline underline-offset-2"
        >{{ i.title }}</TerminalSourceLink
      >
      <span v-if="!lab && i.components.length" class="block text-xs text-muted">
        {{ i.components.join(' · ') }}
      </span>
    </template>
    <template #cell-impact="{ row: i }">
      <TerminalGap
        v-if="i.impact === null"
        inline
        :title="EMPTY.notDisclosed"
        reason="The lab’s status feed states no impact for this incident."
      />
      <UBadge
        v-else-if="impactLevel(i.impact)"
        :color="LEVEL_COLOR[impactLevel(i.impact)!]"
        variant="subtle"
        size="sm"
        :title="`${labName(i.provider)}’s own word: ${i.impact}`"
        >{{ impactLevel(i.impact) }}</UBadge
      >
      <span v-else class="font-mono">{{ i.impact }}</span>
    </template>
    <template #cell-status="{ row: i }">
      <UBadge
        v-if="isIncidentOpen(i)"
        color="warning"
        variant="subtle"
        size="sm"
        icon="i-lucide-activity"
      >
        open · {{ i.status }}
      </UBadge>
      <template v-else-if="lab">{{ i.status }}</template>
      <span v-else class="font-mono text-xs text-muted">{{ i.status }}</span>
    </template>
    <template #cell-duration="{ row: i }">{{ durationText(i) ?? '—' }}</template>
    <template #cell-source="{ row: i }">
      <TerminalProvenanceTag :source-url="i.source_url" :fetched-at="i.fetched_at" />
    </template>
  </TerminalTable>
</template>
