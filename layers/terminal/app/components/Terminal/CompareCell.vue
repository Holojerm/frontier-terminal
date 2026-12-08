<script setup lang="ts">
// One lab's figure in the compare table: the value (linked to the lab page section
// that carries it in full), the lead word where the row ranks the two, a sub-line,
// and the day it was read beside a link to its source. A gap states itself.

import type { CompareCell } from '../../utils/compare-table'

const props = defineProps<{ cell: CompareCell; lead?: string | null }>()

const stamps = useStamps()

const failing = computed(() =>
  props.cell.source?.failing_since
    ? failingSince(stamps.absolute(props.cell.source.failing_since))
    : null,
)
</script>

<template>
  <TerminalGap
    v-if="cell.gap"
    inline
    :title="cell.gap.title"
    :reason="cell.gap.reason"
    :name="cell.gap.name"
  />
  <span v-else class="block">
    <span class="flex flex-wrap items-baseline gap-x-2">
      <NuxtLink :to="cell.to" class="group whitespace-nowrap font-mono">
        <span class="text-highlighted group-hover:underline group-hover:underline-offset-2">{{
          cell.value
        }}</span>
        <span v-if="cell.delta" class="ml-1 text-xs text-muted">{{ cell.delta }}</span>
      </NuxtLink>
      <!-- The lead is a word, so it reads without color. -->
      <span
        v-if="lead"
        class="rounded-sm border border-accented px-1 font-sans text-xs text-highlighted"
        >{{ lead }}</span
      >
    </span>
    <span v-if="cell.sub" class="block font-sans text-xs text-muted">{{ cell.sub }}</span>
    <span class="block font-sans text-xs text-muted">
      <template v-if="cell.source">
        <a
          :href="cell.source.source_url"
          target="_blank"
          rel="noopener"
          :title="`Fetched ${stamps.absolute(cell.source.fetched_at)}`"
          class="underline underline-offset-2 hover:text-highlighted"
          >{{ hostOf(cell.source.source_url) }}</a
        ><template v-if="cell.asOf">, {{ stamps.day(cell.asOf) }}</template>
      </template>
      <template v-else-if="cell.asOf">As of {{ stamps.day(cell.asOf) }}</template>
    </span>
    <span v-if="failing" class="block font-sans text-xs text-warning">{{ failing }}</span>
  </span>
</template>
