<script setup lang="ts">
// Demand for the lab's models: its OpenRouter share and implied spend, Ramp adoption, its
// coding agent's public pull requests, package downloads, and the token volumes it states.

const props = defineProps<{ data: LabData; compact?: boolean }>()

const sheet = computed(() => props.data.sheet.value)
const display = props.data.display
const lab = props.data.lab
const rankings = computed(() => props.data.rankings.data.value)
const adoption = computed(() => props.data.adoption.data.value)
const topModels = computed(() => rankings.value?.top_models ?? [])
const spend = computed(() => props.data.spend.data.value)
const labTokens = computed(() => props.data.tokens.data.value?.rows ?? [])
const rampHasLab = computed(() => adoption.value?.ramp?.series.some((s) => s.lab === lab) ?? false)

const headline = computed(() => [
  sheet.value.demand,
  sheet.value.spend,
  ...sheet.value.adoption,
  sheet.value.tokens,
])
const fold = computed(() => props.data.fold.value)
const notCovered = computed(() => notCoveredOf([[sheet.value.spend, 'implied spend']]))
</script>

<template>
  <template v-if="compact">
    <LabBlock v-if="fold.show.demand" id="demand" title="Demand" compact wide>
      <LabFigures :figures="headline" :sources="sheet.sources" compact wide />
    </LabBlock>
    <LabBlock
      v-if="fold.show.downloads"
      id="downloads"
      title="Package downloads"
      note="Last 28 days on record, against the 28 before"
      compact
      wide
    >
      <TerminalTable
        :caption="`${display} SDK and coding-agent package downloads, last 28 days`"
        :columns="[
          { key: 'package', label: 'Package', class: 'font-mono' },
          { key: 'registry', label: 'Registry', stack: 'inline' },
          { key: 'kind', label: 'Kind', stack: 'inline' },
          {
            key: 'last',
            label: 'Last 28 days',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
          {
            key: 'change',
            label: 'vs prior 28',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
          {
            key: 'through',
            label: 'Through',
            class: 'whitespace-nowrap font-mono',
            stack: 'labelled',
          },
        ]"
        :rows="sheet.downloads.rows"
        :row-key="(r) => r.key"
        :gap="(r) => r.gap !== null"
        :gap-columns="['last', 'change']"
        nested
        flow
        stack
      >
        <template #cell-package="{ row }">{{ row.package }}<TearSheetRef :n="row.ref" /></template>
        <template #gap="{ row }">
          <TearSheetGap :title="row.gap!.title" :reason="row.gap!.reason" />
        </template>
      </TerminalTable>
    </LabBlock>
  </template>

  <div v-else id="demand" class="grid gap-6">
    <TerminalNotCovered :entity="display" :items="notCovered" />
    <LabFigures :figures="headline" :sources="sheet.sources" />
    <div class="grid gap-6 lg:grid-cols-2">
      <TerminalPanel
        v-if="rankings?.status === 'ok' && topModels.length"
        id="top-models"
        title="Top models on OpenRouter"
        note="Most-routed models, last 7 days, as a share of this lab’s OpenRouter tokens."
        :more="{ label: 'Every lab, and the 30-day series', to: '/rankings' }"
      >
        <TerminalRankingsTopModels :providers="topModels" :spend="spend" />
      </TerminalPanel>

      <TerminalPanel
        v-if="rampHasLab"
        id="enterprise"
        title="Enterprise adoption"
        note="Share of US businesses on Ramp paying this lab, monthly, beside any AI vendor."
        :more="{ label: 'Every vendor', to: '/rankings#enterprise' }"
      >
        <div class="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>Chart shows</span>
          <TerminalRangePicker />
        </div>
        <TerminalAdoptionRamp
          :ramp="adoption!.ramp!"
          :caveat="adoption!.caveats.ramp"
          :labs="[lab]"
        />
      </TerminalPanel>

      <TerminalPanel
        v-if="adoption?.downloads.length"
        id="downloads"
        title="Downloads"
        note="This lab’s SDKs and coding agent on npm and PyPI, the newest 28 days against the 28 before."
        :more="{ label: 'Every lab’s packages', to: '/rankings#developers' }"
      >
        <TerminalDownloadsTable
          :downloads="adoption.downloads"
          :caveat="adoption.caveats.downloads"
        />
      </TerminalPanel>

      <TerminalPanel
        v-if="labTokens.length"
        id="stated"
        title="Stated token volumes"
        note="What this lab’s company says it processes, on its earnings calls and its own site."
        :more="{ label: 'Every company’s figures', to: '/rankings#stated' }"
        flush
        class="lg:col-span-2"
      >
        <TerminalTokenClaimsTable
          :rows="labTokens"
          :caption="`Token volumes ${display}’s company stated, newest first`"
          flow
          scoped
        />
      </TerminalPanel>
    </div>
  </div>
</template>
