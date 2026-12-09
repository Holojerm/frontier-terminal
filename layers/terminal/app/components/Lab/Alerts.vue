<script setup lang="ts">
// The notable and critical alerts that cite the lab, newest first, and its minor changes as
// one line.

const props = defineProps<{ data: LabData; compact?: boolean }>()

const sheet = computed(() => props.data.sheet.value)
const display = props.data.display
const lab = props.data.lab
const alerts = computed(() => props.data.alerts.data.value)
const rows = computed(() => alerts.value?.rows ?? [])
// The lab's alerts past the newest few the panel lists; none when the payload didn't load.
const more = computed(() => {
  const a = alerts.value
  return a && a.total > a.rows.length
    ? { label: `All ${a.total} on the alerts page`, to: `/alerts?lab=${lab}` }
    : undefined
})
const minor = computed(() => props.data.minor.data.value)
const appUrl = props.data.siteUrl
</script>

<template>
  <LabBlock
    v-if="compact"
    id="alerts"
    title="Newest alerts"
    note="Notable and critical, newest first"
    compact
    wide
  >
    <TerminalTable
      v-if="sheet.alerts.length"
      :caption="`The newest notable or critical alerts that cite ${display}`"
      :columns="[
        { key: 'date', label: 'Date', class: 'whitespace-nowrap font-mono', stack: 'inline' },
        { key: 'severity', label: 'Severity', class: 'capitalize', stack: 'inline' },
        { key: 'headline', label: 'Alert' },
      ]"
      :rows="sheet.alerts"
      :row-key="(r) => r.id"
      row-header="headline"
      nested
      flow
      stack
    >
      <template #cell-headline="{ row }">
        <NuxtLink :to="alertPath(row.id)" class="text-highlighted underline underline-offset-2">{{
          readableEdgarNames(row.headline)
        }}</NuxtLink
        ><TearSheetRef :n="row.ref" /><span class="hidden text-muted print:inline">{{
          ` ${shortUrl(appUrl)}${alertPath(row.id).slice(0, 16)}…`
        }}</span>
      </template>
    </TerminalTable>
    <p v-else class="text-xs text-muted">No notable or critical alert cites {{ display }}.</p>
  </LabBlock>

  <TerminalPanel
    v-else
    id="alerts"
    title="Alerts"
    :note="`Notable and critical alerts that cite ${display}, newest first.`"
    :more="more"
    :flush="rows.length > 0"
  >
    <TerminalSignalTable v-if="rows.length" :alerts="rows" flow scoped />
    <TerminalGap v-else-if="alerts" title="No alert cites this lab yet." />
    <TerminalGap v-else title="Didn’t load." />
    <div v-if="minor?.total" :class="rows.length ? 'border-t border-default p-3' : undefined">
      <TerminalMinorLine
        :count="minor.total"
        :to="`/alerts?lab=${lab}#minor-changes`"
        :newest="minor.newest"
      />
    </div>
  </TerminalPanel>
</template>
