<script setup lang="ts">
// Open roles on the lab's job board, the infrastructure roles among them, and posted pay.

const props = defineProps<{ data: LabData; compact?: boolean }>()

const sheet = computed(() => props.data.sheet.value)
const display = props.data.display
const lab = props.data.lab
const pay = computed(() => props.data.pay.data.value)
const fold = computed(() => props.data.fold.value)
const stamps = useStamps()

// The archived board history, as one link under the live figure.
const archivedFrom = computed(() => {
  const first = props.data.hiring.data.value?.providers[0]?.archived[0]
  return first ? stamps.day(first.at) : null
})
const notCovered = computed(() =>
  archivedFrom.value ? [] : notCoveredOf([[sheet.value.hiring, 'public job feed']]),
)
</script>

<template>
  <template v-if="compact">
    <LabBlock v-if="fold.show.hiring" id="hiring" title="Hiring" compact wide>
      <LabFigures :figures="[sheet.hiring]" :sources="sheet.sources" compact wide />
    </LabBlock>
    <LabBlock
      v-if="fold.show.pay"
      id="pay"
      title="Posted pay"
      note="Median midpoint of posted US salary bands"
      compact
      wide
    >
      <TerminalTable
        :caption="`${display}’s posted US salary bands, median midpoint per role family`"
        :columns="[
          { key: 'label', label: 'Roles' },
          {
            key: 'median',
            label: 'Median midpoint',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
          {
            key: 'range',
            label: 'Middle half',
            numeric: true,
            class: 'font-mono',
            stack: 'labelled',
          },
          { key: 'bands', label: 'Bands', numeric: true, class: 'font-mono', stack: 'labelled' },
          { key: 'change', label: 'Change', stack: 'labelled' },
        ]"
        :rows="sheet.pay.rows"
        :row-key="(r) => r.key"
        nested
        flow
        stack
      >
        <template #cell-median="{ row }">{{ row.median }}<TearSheetRef :n="row.ref" /></template>
      </TerminalTable>
    </LabBlock>
  </template>

  <div v-else id="hiring" class="grid gap-6">
    <TerminalNotCovered :entity="display" :items="notCovered" />
    <LabFigures :figures="[sheet.hiring]" :sources="sheet.sources" />
    <p class="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      <NuxtLink
        :to="`/hiring#${lab}`"
        class="py-1.5 text-default underline underline-offset-2 hover:text-highlighted"
        >Department mix and the daily series</NuxtLink
      >
      <NuxtLink
        v-if="archivedFrom"
        :to="`/hiring#archived-${lab}`"
        class="py-1.5 text-default underline underline-offset-2 hover:text-highlighted"
        >Archived board since {{ archivedFrom }}</NuxtLink
      >
    </p>
    <TerminalPanel
      v-if="pay?.boards.length"
      id="pay"
      title="Posted pay"
      note="Median midpoint of the US salary bands on this lab’s job board."
      :more="{ label: 'Every lab’s pay', to: '/hiring#pay' }"
    >
      <TerminalPayTable :pay="pay" />
    </TerminalPanel>
  </div>
</template>
