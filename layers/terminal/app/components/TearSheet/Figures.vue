<script setup lang="ts">
// Single figures on the sheet, label left and value right, each with its change,
// footnote and the lines under it. A figure with no value isn't printed: the sheet's one
// "Not covered" line names it (tear-sheet-fold.ts).

const props = defineProps<{ figures: SheetFigure[]; wide?: boolean }>()

const shown = computed(() => props.figures.filter(sheetShows))
</script>

<template>
  <dl
    v-if="shown.length"
    :class="wide ? 'grid gap-x-6 gap-y-2 sm:grid-cols-2 print:grid-cols-2' : 'space-y-2'"
  >
    <div
      v-for="f in shown"
      :key="f.label"
      class="flex flex-wrap items-baseline justify-between gap-x-3"
    >
      <dt class="text-xs text-muted">{{ f.label }}</dt>
      <dd class="text-right">
        <span v-if="f.delta" class="mr-2 text-xs text-muted">{{ f.delta }}</span>
        <span class="font-mono text-highlighted">{{ f.value }}</span
        ><TearSheetRef :n="[f.ref, ...(f.refs ?? [])]" />
      </dd>
      <dd v-for="line in f.lines" :key="line" class="w-full text-xs text-muted">
        {{ line }}
      </dd>
    </div>
  </dl>
</template>
