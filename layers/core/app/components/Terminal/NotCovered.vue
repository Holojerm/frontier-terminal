<script setup lang="ts">
// The one line a tab or page gives every axis it has no source for, in place
// of a panel per gap (layers/core/shared/utils/empty-states.ts). Each axis
// keeps its reason behind an info control. Renders nothing when all are covered.

defineProps<{ entity: string; items: readonly NotCoveredItem[] }>()
</script>

<template>
  <p v-if="items.length" class="font-sans text-xs text-muted">
    {{ EMPTY.notCovered }} for {{ entity }}:
    <template v-for="(item, i) in items" :key="item.label"
      ><template v-if="i > 0">, </template><span class="text-default">{{ item.label }}</span
      ><TerminalCaveatMark
        v-if="item.reason"
        :name="`Why ${entity} has no ${item.label}`"
        :text="item.reason"
        class="ml-1 align-middle" /></template
    >.
  </p>
</template>
