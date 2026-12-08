<script setup lang="ts">
// How the lab's service runs: status-page incidents, our hourly probes, the misalignment
// reports on its own index, and the rate limits its docs publish.

const props = defineProps<{ data: LabData; compact?: boolean }>()

const sheet = computed(() => props.data.sheet.value)
const display = props.data.display
const incidents = computed(() => props.data.incidents.data.value)
const limits = computed(() => props.data.limits.data.value)
// The lab's newest incidents, already cut on the server; `incident_count` counts them all.
const recent = computed(() => incidents.value?.incidents ?? [])
const total = computed(() => incidents.value?.incident_count ?? 0)

const headline = computed(() => [
  sheet.value.incidents,
  sheet.value.probes,
  sheet.value.disclosures,
])
const notCovered = computed(() =>
  notCoveredOf([
    [sheet.value.incidents, 'public status feed'],
    [sheet.value.probes, 'latency probes'],
    [sheet.value.disclosures, 'disclosure index'],
  ]),
)
const links = [
  { label: 'Every lab’s incidents', to: '/incidents' },
  { label: 'Every lab’s probes', to: '/incidents#probes' },
  { label: 'Every disclosure, in the lab’s words', to: '/disclosures' },
]
</script>

<template>
  <template v-if="compact">
    <LabBlock id="operations" title="Operations" compact wide>
      <LabFigures :figures="headline" :sources="sheet.sources" compact wide />
    </LabBlock>
    <LabBlock id="limits" title="Published rate limits" compact>
      <TerminalTable
        v-if="sheet.limits.rows.length"
        :caption="`${display}’s published rate-limit pages, and when a limit last changed`"
        :columns="[
          { key: 'covers', label: 'Covers' },
          { key: 'limits', label: 'Limits', numeric: true, class: 'font-mono' },
          { key: 'change', label: 'Last change' },
        ]"
        :rows="sheet.limits.rows"
        :row-key="(r) => r.key"
        align="top"
        nested
        flow
        stack
      >
        <template #cell-covers="{ row }">{{ row.covers }}<TearSheetRef :n="row.ref" /></template>
      </TerminalTable>
      <p v-else-if="sheet.limits.gap">
        <TearSheetGap :title="sheet.limits.gap.title" :reason="sheet.limits.gap.reason" />
      </p>
    </LabBlock>
  </template>

  <div v-else id="incidents" class="grid gap-6">
    <TerminalNotCovered :entity="display" :items="notCovered" />
    <LabFigures :figures="headline" :sources="sheet.sources" />
    <p class="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      <NuxtLink
        v-for="l in links"
        :key="l.to"
        :to="l.to"
        class="py-1.5 text-default underline underline-offset-2 hover:text-highlighted"
        >{{ l.label }}</NuxtLink
      >
    </p>

    <TerminalPanel
      v-if="recent.length"
      id="recent-incidents"
      title="Recent incidents"
      :note="`Newest ${recent.length} of ${total} in ${incidents?.history_days} days, as the vendor posted them.`"
      :more="
        total > recent.length ? { label: `All ${total} incidents`, to: '/incidents' } : undefined
      "
      flush
    >
      <TerminalIncidentTable
        :caption="`${display} status-page incidents, newest first`"
        :incidents="recent"
        lab
      />
    </TerminalPanel>

    <TerminalPanel
      v-if="limits?.pages.length"
      id="limits"
      title="Published rate limits"
      note="As the lab’s docs print them, per model and tier."
      :more="{ label: 'Every lab', to: '/incidents#limits' }"
    >
      <TerminalLimitsTable :pages="limits.pages" :caveat="limits.caveat" />
    </TerminalPanel>
  </div>
</template>
