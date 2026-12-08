<script setup lang="ts">
// The top of /compute: each public reading of how busy the capacity looks, one
// figure apiece with what it measures, linked to the panel (or the /power
// chart) that has it in full. Each measures something different, so none is
// summed or called a utilization figure.

import type { UtilizationData } from '../../../shared/utils/compute-views'
import type { ErcotMonth } from '../../../shared/utils/grid-load'

const props = defineProps<{
  utilization: UtilizationData | null
  /** ERCOT's newest month with both an approved and an observed figure, from /api/grid-load. */
  ercot: ErcotMonth | null
}>()

const stamps = useStamps()

const span = (low: number, high: number) =>
  Math.abs(low - high) < 0.0005 ? sharePct(low) : `${sharePct(low)}–${sharePct(high)}`

const readings = computed(() => {
  const u = props.utilization
  const out: { label: string; value: string; sub: string; to: string }[] = []
  const floor = u?.coreweave?.floor
  if (floor) {
    out.push({
      label: 'CoreWeave revenue against its power billed at list prices',
      value: span(floor.share.low, floor.share.high),
      sub: `${floor.quarter}. A floor.`,
      to: '#revenue-per-mw',
    })
  }
  const spot = u?.spot.providers ?? []
  if (spot.length) {
    out.push({
      label: 'Spot price as a share of on-demand',
      value: span(
        Math.min(...spot.map((p) => p.ratio.low)),
        Math.max(...spot.map((p) => p.ratio.high)),
      ),
      sub: `Across ${spot.length} provider ${spot.length === 1 ? 'listing' : 'listings'}`,
      to: '#spot',
    })
  }
  const shape = u?.demand_shape
  if (shape) {
    out.push({
      label: 'OpenRouter’s average day against its busiest',
      value: sharePct(shape.ratio),
      sub: `${shape.days} days to ${stamps.day(shape.window.to)}`,
      to: '#implied-load',
    })
  }
  const e = props.ercot
  if (e && e.approved_mw && e.observed_peak_mw !== null) {
    out.push({
      label: 'ERCOT large loads: summed monthly peaks against approved',
      value: sharePct(e.observed_peak_mw / e.approved_mw),
      sub: `${monthYear(e.period)}: ${count(e.observed_peak_mw)} of ${count(e.approved_mw)} MW`,
      to: '/power#ercot-large-loads',
    })
  }
  return out
})
</script>

<template>
  <TerminalPanel
    v-if="readings.length"
    id="readings"
    title="How busy the capacity looks"
    note="Public readings, each of something different. None measures how busy a data center is."
  >
    <dl class="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
      <TerminalFigure
        v-for="r in readings"
        :key="r.label"
        :label="r.label"
        :value="r.value"
        :sub="r.sub"
        :to="r.to"
      />
    </dl>
  </TerminalPanel>
</template>
