<script setup lang="ts">
// The buildout signal: open roles in the physical-infrastructure department cluster
// (sources.yaml `department_clusters`) per lab, now against the comparison instant, with
// the board's own department labels listed under the number so the sum is checkable. The
// line chart (full page) draws the cluster per day across the boards.

import type { HiringHistoryData } from '../../../shared/types/hiring'

const stamps = useStamps()

const watchlist = useWatchlist()

const props = defineProps<{
  history: HiringHistoryData
  /** The cluster id to show; the first registered one by default. */
  clusterId?: string
}>()

const clusterOf = (p: HiringHistoryData['providers'][number]): ClusterSeries | null =>
  p.clusters.find((c) => c.id === (props.clusterId ?? p.clusters[0]?.id)) ?? null

const label = computed(
  () =>
    props.history.providers.map(clusterOf).find((c) => c !== null)?.label ??
    'Physical infrastructure',
)

const boards = computed(() =>
  props.history.providers.filter((p) => p.feed === 'ok' && p.dates.length > 0),
)

// A lab that changed boards (xAI) runs from the board it left (hiring-joined.ts).
const chart = computed(() => {
  const live = boards.value
    .map((p) => ({ p, s: liveHiringSeries(p, clusterOf(p)?.id) }))
    // A board with no matching department has no count to draw, not a flat zero.
    .filter(({ s }) => s.cluster.some((v) => v !== null))
  const dates = [...new Set(live.flatMap(({ s }) => s.dates))].sort()
  return {
    x: dates,
    series: live.map(({ p, s }) => {
      const at = new Map(s.dates.map((d, i) => [d, s.cluster[i]!]))
      return { id: p.provider, label: p.display, values: dates.map((d) => at.get(d) ?? null) }
    }),
  }
})

// A lab with no public board gets one line under the cards, not a card of its
// own: an empty tile the size of a full one reads as a missing reading.
const providers = computed(() => watchlist.first(props.history.providers, (p) => p.provider))
const fed = computed(() => providers.value.filter((p) => !feedGap('hiring', p)))
const unfed = computed(() => providers.value.filter((p) => feedGap('hiring', p)))

const shareOfBoard = (p: HiringHistoryData['providers'][number], n: number) => {
  const total = p.total.at(-1)
  return total ? `${Math.round((n / total) * 100)}% of the board` : null
}
</script>

<template>
  <div class="@container space-y-3">
    <TerminalLineChart
      v-if="chart.series.length && chart.x.length > 1"
      :x="chart.x"
      :series="chart.series"
      :format="count"
      :x-label="dayLabel"
      :point-label="stamps.day"
      :title="`Open ${label} roles per day at ${chart.series.map((s) => s.label).join(', ')} from ${stamps.day(chart.x[0]!)} to ${stamps.day(chart.x.at(-1)!)}`"
    />

    <div class="grid gap-3 @2xl:grid-cols-2 @6xl:grid-cols-4">
      <TerminalCard
        v-for="p in fed"
        :id="`buildout-${p.provider}`"
        :key="p.provider"
        :title="p.display"
        :sources="p.sources"
      >
        <template #meta>
          <TerminalCaveatMark v-if="p.caveat" label="blended board" :text="p.caveat" />
          <TerminalGap
            v-if="p.feed === 'ok' && clusterOf(p) && !clusterLabeled(clusterOf(p)!)"
            inline
            v-bind="CLUSTER_UNLABELED_GAP"
            :name="`Why ${p.display} has no ${label.toLowerCase()} count`"
          />
          <span v-else-if="p.feed === 'ok' && clusterOf(p)">
            <span class="font-mono text-highlighted">{{ count(clusterOf(p)!.now) }}</span>
            open
            <template v-if="clusterOf(p)!.then !== null">
              ·
              <span class="font-mono">{{ signed(clusterOf(p)!.now - clusterOf(p)!.then!) }}</span>
              since {{ stamps.day(clusterOf(p)!.then_at!) }}
            </template>
          </span>
        </template>

        <TerminalGap
          v-if="!clusterOf(p)"
          inline
          :title="EMPTY.notReadable"
          reason="No roles read yet. We count them once we’ve read the board’s current listing."
        />
        <!-- An unlabeled board states its gap in the card's meta, where the count would be. -->
        <template v-else-if="clusterLabeled(clusterOf(p)!)">
          <p v-if="shareOfBoard(p, clusterOf(p)!.now)" class="text-xs text-muted">
            {{ shareOfBoard(p, clusterOf(p)!.now) }}
          </p>
          <TerminalTable
            :caption="`${p.display} ${label} roles by the board’s own department label`"
            :columns="[
              { key: 'department', label: 'Department', class: 'max-w-48 truncate text-default' },
              { key: 'now', label: 'Open', numeric: true },
              { key: 'delta', label: 'Δ', numeric: true, class: 'text-muted' },
            ]"
            :rows="
              clusterOf(p)!.departments.map((d) => ({
                ...d,
                delta:
                  clusterOf(p)!.then !== null && d.now !== d.then ? signed(d.now - d.then) : '',
              }))
            "
            :row-key="(d) => d.department"
            nested
          >
            <template #cell-department="{ row: d }">
              <span :title="d.department">{{ boardLabel(d.department) }}</span>
            </template>
            <!-- No change, or no earlier read to change from: the cell stays empty. -->
            <template #cell-delta="{ row: d }">
              <template v-if="d.delta">{{ d.delta }}</template>
              <span v-else data-empty />
            </template>
          </TerminalTable>
        </template>
      </TerminalCard>
    </div>

    <p v-if="unfed.length" class="flex flex-wrap gap-x-6 gap-y-1 text-xs">
      <span v-for="p in unfed" :id="`buildout-${p.provider}`" :key="p.provider">
        <span class="mr-1 text-default">{{ p.display }}</span>
        <TerminalGap inline v-bind="feedGap('hiring', p)!" />
      </span>
    </p>

    <p class="text-xs text-muted">
      Departments labeled Data Center, Infrastructure, Facilities, Energy, Construction, Compute,
      Hardware, Supercompute, or Physical Infra, without “Software”.
    </p>
  </div>
</template>
