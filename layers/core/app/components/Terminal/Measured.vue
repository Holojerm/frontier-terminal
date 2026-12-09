<script setup lang="ts" generic="T">
// The one place a figure that may be absent is drawn (DESIGN.md › Empty states and gaps).
// It takes a `Measured`: with a value it renders the slot, with a gap it states the label
// and puts the reason behind the info control. A caller never sees a missing value, so it
// has nothing to format as 0 or a dash.

import type { Measured } from '../../../shared/utils/empty-states'

defineProps<{ of: Measured<T> }>()
defineSlots<{ default?: (props: { value: T }) => unknown }>()
</script>

<template>
  <TerminalGap
    v-if="of.gap"
    inline
    :title="of.gap.title"
    :reason="of.gap.reason"
    :name="of.gap.name"
  />
  <slot v-else :value="of.value">{{ of.value }}</slot>
</template>
