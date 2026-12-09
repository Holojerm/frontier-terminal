<script setup lang="ts">
// The sheet's one line for everything it leaves out (tear-sheet-fold.ts), grouped by the four
// gap labels: "Not covered for Mistral: latency probes; None filed: SEC revenue". An item whose
// gap rested on a read keeps that footnote, so every source in the list is still cited.

const props = defineProps<{ entity: string; items: readonly SheetFolded[] }>()

const groups = computed(() => foldedGroups(props.items))
</script>

<template>
  <p v-if="items.length" class="text-xs text-muted">
    <template v-for="(g, gi) in groups" :key="g.title"
      ><template v-if="gi > 0">; </template>{{ g.title }}{{ gi === 0 ? ` for ${entity}` : '' }}:
      <template v-for="(item, i) in g.items" :key="item.label"
        ><template v-if="i > 0">, </template><span class="text-default">{{ item.label }}</span
        ><TearSheetRef :n="item.refs" /></template></template
    >.
  </p>
</template>
