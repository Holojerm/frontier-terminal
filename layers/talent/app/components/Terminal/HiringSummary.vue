<script setup lang="ts">
// Hiring as one row per lab: open roles, the change over the comparison window, the
// physical-infrastructure cluster and its change, and the department that moved most.
// Department mix and the daily series are on /hiring. A board with no public feed is a row
// that says so; the xAI entity blend is a visible mark on its row, as the source audit
// requires.

import { count } from '#layers/core/shared/utils/terminal-format'
import type { HiringHistoryData } from '../../../shared/types/hiring'

const watchlist = useWatchlist()

const props = defineProps<{ history: HiringHistoryData }>()

const cluster = (p: HiringHistoryProvider): ClusterSeries | null => p.clusters[0] ?? null

/** The department whose count moved most since the comparison instant, if any moved. */
const topMover = (p: HiringHistoryProvider) => {
  let best: { department: string; d: number } | null = null
  for (const r of p.compare?.departments ?? []) {
    const d = r.now - r.then
    if (d !== 0 && (best === null || Math.abs(d) > Math.abs(best.d)))
      best = { department: r.department, d }
  }
  return best
}

// The cluster's full name ("Physical infrastructure") is the widest header
// in the table and pushed it past a half-width panel; the panel note names
// it, so the header takes the short form.
const clusterLabel = computed(() =>
  props.history.providers.some((p) => cluster(p) !== null) ? 'Infra' : 'Infrastructure',
)
const change = (p: HiringHistoryProvider) => hiringChange(p.compare, props.history.window_days)

const columns = computed<TableColumn[]>(() => [
  // No nowrap: Google's "blended board" mark rode on its name's line and set
  // the column at 158px, which pushed Source past the home page's half-width panel.
  { key: 'display', label: 'Lab' },
  { key: 'open', label: 'Open roles', numeric: true },
  { key: 'delta', label: `Δ ${props.history.window_days}d`, numeric: true },
  { key: 'cluster', label: clusterLabel.value, numeric: true },
  { key: 'cluster_delta', label: 'Δ', numeric: true },
  { key: 'mover', label: 'Moved most', class: 'text-xs' },
  { key: 'source', label: 'Source', keep: true },
])

const hasRows = (p: HiringHistoryProvider) => p.feed === 'ok' && p.total.length > 0

// Boards with the same gap share one line after the figures, each lab's own
// reason beside its name.
const gapOf = (p: HiringHistoryProvider): GapRef =>
  feedGap('hiring', p) ?? {
    title: EMPTY.notReadable,
    reason: 'No roles read yet. We count them once we’ve read the board’s current listing.',
  }
</script>

<template>
  <TerminalTable
    caption="Open roles per lab, the change over the comparison window, infrastructure roles, and the department that moved most"
    :columns="columns"
    :rows="watchlist.first(history.providers, (p) => p.provider)"
    :row-key="(p) => p.provider"
    :gap="(p) => !hasRows(p)"
    :fold-gaps="(p) => gapOf(p).title"
    stack
  >
    <template #cell-display="{ row: p }">
      <NuxtLink :to="`/hiring#${p.provider}`" class="hover:underline hover:underline-offset-2">
        {{ p.display }}
      </NuxtLink>
      <TerminalCaveatMark v-if="p.caveat" label="blended board" :text="p.caveat" class="ml-2" />
    </template>
    <template #cell-open="{ row: p }">
      <span class="text-highlighted">{{ count(p.total.at(-1)!) }}</span>
    </template>
    <template #cell-delta="{ row: p }">
      {{ change(p) ? hiringChangeLabel(change(p)!, 'cell') : '—' }}
    </template>
    <template #cell-cluster="{ row: p }">
      <TerminalGap
        v-if="cluster(p) && !clusterLabeled(cluster(p)!)"
        inline
        v-bind="CLUSTER_UNLABELED_GAP"
        :name="`Why ${p.display} has no infrastructure count`"
      />
      <span v-else-if="cluster(p)">{{ clusterCount(cluster(p)!) }}</span>
      <template v-else>—</template>
    </template>
    <template #cell-cluster_delta="{ row: p }">
      {{
        cluster(p)?.departments.length && cluster(p)!.then !== null && change(p)
          ? hiringChangeLabel({ ...change(p)!, delta: cluster(p)!.now - cluster(p)!.then! }, 'cell')
          : '—'
      }}
    </template>
    <template #cell-mover="{ row: p }">
      <template v-if="topMover(p)">
        <span :title="topMover(p)!.department">{{ boardLabel(topMover(p)!.department) }}</span>
        <span class="ml-1 font-mono text-muted">{{ signed(topMover(p)!.d) }}</span>
      </template>
      <span v-else class="text-muted">none</span>
    </template>
    <template #cell-source="{ row: p }">
      <TerminalSources :sources="p.sources.slice(0, 1)" />
    </template>
    <template #gap="{ row: p, rows }">
      <TerminalGap v-if="rows" inline :title="gapOf(p).title" />
      <TerminalGap v-else inline v-bind="gapOf(p)" />
    </template>
    <template #fold-name="{ row: p }">
      {{ p.display
      }}<TerminalCaveatMark
        v-if="gapOf(p).reason"
        :name="gapOf(p).name ?? `Why: ${p.display}`"
        :text="gapOf(p).reason!"
        class="-mr-1.5 align-middle"
      />
    </template>
  </TerminalTable>
</template>
