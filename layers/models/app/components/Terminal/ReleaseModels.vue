<script setup lang="ts">
// /releases, one row per model (shared/utils/release-models.ts groups the
// price-list entries): the day it was first seen, its price then, its Epoch
// score and where that sat against the closed frontier, and the page it was
// read from. Every other tier opens under the model.

import type { ReleaseModel } from '../../../shared/utils/release-models'

defineProps<{ models: ReleaseModel[]; caption: string; flow?: boolean }>()

const stamps = useStamps()

const POSITION: Record<FrontierPosition, string> = {
  ahead: 'Ahead',
  at: 'At the frontier',
  behind: 'Behind',
  first: 'No earlier closed model',
}

const columns: TableColumn[] = [
  {
    key: 'seen',
    label: 'First seen',
    class: 'whitespace-nowrap font-mono text-xs text-muted',
    stack: 'inline',
  },
  { key: 'model', label: 'Model' },
  { key: 'price', label: '$/Mtok', hint: 'when first seen', numeric: true },
  { key: 'eci', label: 'ECI', hint: 'at release', numeric: true, stack: 'inline' },
  { key: 'frontier', label: 'Against the closed frontier', stack: 'inline' },
  { key: 'source', label: 'Source', stack: 'inline' },
]

const priced = (r: ReleaseModel['lead']) => r.input_per_mtok !== null || r.output_per_mtok !== null
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="models"
    :row-key="(m) => m.key"
    row-header="model"
    align="top"
    :flow="flow"
    stack
  >
    <template #cell-seen="{ row: m }">
      <TerminalStamp :at="m.first_seen_at" format="day" />
    </template>
    <template #cell-model="{ row: m }">
      <span class="flex flex-wrap items-baseline gap-x-2">
        <span class="text-muted">{{ labName(m.provider) }}</span>
        <span
          ><NuxtLink
            :to="`/prices/${m.lead.entity_key}`"
            class="font-mono text-highlighted underline underline-offset-2"
            >{{ m.model }}</NuxtLink
          ><TerminalCaveatMark
            v-if="m.lead.notes"
            :name="`Notes for ${m.model}`"
            :text="m.lead.notes"
            class="ml-1 align-middle"
        /></span>
      </span>
      <TerminalExpand
        v-if="m.tiers.length"
        :show="`${m.tiers.length} more price ${m.tiers.length === 1 ? 'tier' : 'tiers'}`"
        hide="Hide the tiers"
      >
        <ul class="space-y-1 text-xs">
          <li v-for="t in m.tiers" :key="t.row.change_id" class="flex flex-wrap gap-x-2">
            <span class="text-muted">{{ t.label }}</span>
            <TerminalPrice
              v-if="priced(t.row)"
              :input="t.row.input_per_mtok"
              :output="t.row.output_per_mtok"
            />
            <TerminalGap
              v-else
              inline
              v-bind="skuPriceGap(m.provider)"
              :name="`Why ${m.model} ${t.label} has no price`"
            />
          </li>
        </ul>
      </TerminalExpand>
    </template>
    <template #cell-price="{ row: m }">
      <TerminalPrice
        v-if="m.standard && priced(m.lead)"
        :input="m.lead.input_per_mtok"
        :output="m.lead.output_per_mtok"
      />
      <TerminalGap
        v-else-if="m.standard"
        inline
        v-bind="skuPriceGap(m.provider)"
        :name="`Why ${m.model} has no price`"
      />
      <TerminalGap
        v-else
        inline
        :title="EMPTY.notDisclosed"
        reason="The lab’s page lists no standard tier for this model."
        :name="`Why ${m.model} has no standard price`"
      />
      <span v-if="m.lead_label" class="block font-sans text-xs text-muted">{{ m.lead_label }}</span>
    </template>
    <template #cell-eci="{ row: m }">
      <span v-if="m.capability" class="text-highlighted">{{ grouped(m.capability.eci, 1) }}</span>
      <TerminalGap
        v-else
        inline
        :title="EMPTY.notDisclosed"
        reason="Epoch AI’s Capabilities Index scores no release of this model."
        :name="`Why ${m.model} has no score`"
      />
    </template>
    <template #cell-frontier="{ row: m }">
      <template v-if="m.capability">
        <span :class="m.capability.position === 'behind' ? 'text-default' : 'text-highlighted'">{{
          POSITION[m.capability.position]
        }}</span>
        <span v-if="m.capability.frontier" class="block text-xs text-muted">
          {{ m.capability.frontier.model }} {{ grouped(m.capability.frontier.eci, 1) }}, released
          {{ stamps.day(m.capability.frontier.released) }}
        </span>
      </template>
      <!-- No score, no position: the ECI cell states the gap. -->
      <span v-else class="text-muted">—</span>
    </template>
    <template #cell-source="{ row: m }">
      <TerminalProvenanceTag :source-url="m.lead.source_url" :fetched-at="m.lead.fetched_at" />
    </template>
  </TerminalTable>
</template>
