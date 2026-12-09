<script setup lang="ts">
// The top of /compute: each public reading of how busy the capacity looks, one
// figure apiece with what it measures, linked to the panel (or the /power
// chart) that has it in full. Each measures something different, so none is
// summed or called a utilization figure. OpenRouter's demand shape lives only
// here, so its licence citation is printed under the strip.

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

interface Reading {
  label: string
  value: string
  sub: string
  to?: string
  source?: { source_url: string; fetched_at: string } | null
}

const readings = computed(() => {
  const u = props.utilization
  const out: Reading[] = []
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
      sub: `${shape.days} days to ${stamps.day(shape.window.to)}. Busiest ${stamps.day(shape.peak_date)}, ${compactTokens(shape.peak_tokens)} tokens.`,
      source: shape.source,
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

// OpenRouter's citation is its license's own wording: only the instant in it
// is read as a stamp, the rest prints as given.
const citation = computed(() => {
  const c = props.utilization?.demand_shape?.citation
  return c ? splitInstants(c) : []
})
</script>

<template>
  <TerminalPanel
    v-if="readings.length"
    id="readings"
    title="Capacity readings"
    note="Public readings, each of something different. None measures how busy a data center is."
    :more="{ label: 'How each is computed', to: '/data#method-compute' }"
  >
    <dl class="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
      <TerminalFigure
        v-for="r in readings"
        :key="r.label"
        :label="r.label"
        :value="r.value"
        :sub="r.sub"
        :to="r.to"
        :source="r.source"
      />
    </dl>
    <p v-if="citation.length" class="mt-3 text-xs text-toned">
      <template v-for="(part, i) in citation" :key="i"
        ><time v-if="'iso' in part" :datetime="part.iso" :title="part.iso">{{
          stamps.absolute(part.iso)
        }}</time
        ><template v-else>{{ part.text }}</template></template
      >
    </p>
  </TerminalPanel>
</template>
