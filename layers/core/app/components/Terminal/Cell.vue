<script setup lang="ts" generic="T">
// A table cell's figure (DESIGN.md › Empty states and gaps): a `Measured`, drawn as its value
// or its stated gap, or null for a cell left out on purpose because no figure applies there
// (an embedding model's cached price, a week before a series began). The empty cell is
// marked, so a stacked row drops its label on a phone. There is no third state to print.

import type { Measured } from '../../../shared/utils/empty-states'

defineProps<{ of: Measured<T> | null }>()
defineSlots<{ default?: (props: { value: T }) => unknown }>()
</script>

<template>
  <TerminalMeasured v-if="of" :of="of">
    <template #default="{ value }">
      <slot :value="value">{{ value }}</slot>
    </template>
  </TerminalMeasured>
  <span v-else data-empty></span>
</template>
