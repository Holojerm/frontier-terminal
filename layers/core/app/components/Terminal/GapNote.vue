<script setup lang="ts">
// The line under a chart, or a grid of charts, whose series have a gap: a reader who sees a
// break should not read it as a fall to zero.

const props = defineProps<{ series: readonly { values: readonly (number | null)[] }[] }>()

const shown = computed(() => props.series.some((s) => hasInteriorGap(s.values)))
</script>

<template>
  <p v-if="shown" class="text-xs text-muted">{{ GAP_NOTE }}</p>
</template>
