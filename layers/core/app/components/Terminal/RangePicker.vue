<script setup lang="ts">
// The one date range a page's time-series charts share. Each chart cuts to it; the tables
// and the figures above them never do.

const chart = useChartRange()
</script>

<template>
  <div role="group" aria-label="Chart date range" class="inline-flex items-center gap-1">
    <UButton
      v-for="r in CHART_RANGES"
      :key="r.value"
      size="xs"
      :variant="chart.range.value === r.value ? 'soft' : 'ghost'"
      :color="chart.range.value === r.value ? 'primary' : 'neutral'"
      :aria-pressed="chart.range.value === r.value"
      :aria-label="r.name"
      class="font-mono"
      @click="chart.set(r.value)"
    >
      {{ r.label }}
    </UButton>
  </div>
</template>
