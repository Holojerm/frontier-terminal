<script setup lang="ts">
// The sheet's one line for everything it leaves out (tear-sheet-fold.ts), worded as the lab
// page's TerminalNotCovered. An item whose gap rested on a read keeps that footnote, so every
// source in the list is still cited.

defineProps<{ entity: string; items: readonly SheetFolded[] }>()
</script>

<template>
  <p v-if="items.length" class="text-xs text-muted">
    {{ EMPTY.notCovered }} for {{ entity }}:
    <template v-for="(item, i) in items" :key="item.label"
      ><template v-if="i > 0">, </template><span class="text-default">{{ item.label }}</span
      ><TearSheetRef :n="item.refs" /></template
    >.
  </p>
</template>
