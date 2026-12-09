<script setup lang="ts">
// How far each lab's history reaches on one axis: the Internet Archive backfill
// (captures read and skipped, gaps), then the first live fetch. A lab with no
// archived history says why instead of showing an empty span.

import type { ArchiveReach } from '../../../shared/types/common'

const watchlist = useWatchlist()

withDefaults(
  defineProps<{
    reach: ArchiveReach[]
    caption?: string
    /** Runs with the page: nine labs and their gap lists outgrow a 70svh box. */
    flow?: boolean
  }>(),
  { caption: 'How far back each lab’s price history reaches' },
)

const COLUMNS: TableColumn[] = [
  { key: 'provider', label: 'Lab' },
  { key: 'from', label: 'History from', class: 'whitespace-nowrap' },
  { key: 'archived', label: 'Internet Archive', hint: 'copies read · skipped' },
  { key: 'live', label: 'We check it since', class: 'whitespace-nowrap' },
  { key: 'gaps', label: 'Gaps before that', class: 'text-muted' },
]

const stamps = useStamps()
const from = (r: ArchiveReach) => r.archived_from ?? r.live_from
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="COLUMNS"
    :rows="watchlist.first(reach, (r) => r.provider)"
    :row-key="(r) => r.provider"
    align="top"
    :flow="flow"
    stack
  >
    <template #cell-provider="{ row: r }">{{ labName(r.provider) }}</template>
    <template #cell-from="{ row: r }">
      <time v-if="from(r)" class="font-mono" :datetime="from(r)!">{{ stamps.day(from(r)!) }}</time>
      <span v-else class="text-muted">no history yet</span>
    </template>
    <template #cell-archived="{ row: r }">
      <template v-if="r.archived_parsed || r.archived_skipped">
        <!-- Copies that were all skipped span no dates: the counts alone. -->
        <span v-if="r.archived_from && r.archived_until" class="font-mono"
          >{{ stamps.day(r.archived_from) }} – {{ stamps.day(r.archived_until) }} ·
        </span>
        <span class="text-muted"
          >{{ r.archived_parsed }} read · {{ r.archived_skipped }} skipped</span
        >
      </template>
      <span v-else class="text-muted">{{ r.not_covered ?? 'Not loaded yet.' }}</span>
    </template>
    <template #cell-live="{ row: r }">
      <time v-if="r.live_from" class="font-mono" :datetime="r.live_from">{{
        stamps.day(r.live_from)
      }}</time>
      <!-- Archived copies but no row of our own yet. With no history at all the row has
           already said so, and why, in the two cells before this one. -->
      <TerminalGap
        v-else-if="from(r)"
        inline
        :title="EMPTY.notReadable"
        reason="No fetch of ours has stored a row for this lab yet."
        :name="`Why ${labName(r.provider)} has no first check`"
      />
      <span v-else data-empty></span>
    </template>
    <template #cell-gaps="{ row: r }">
      <ul v-if="r.gaps.length" class="space-y-1">
        <li v-for="g in r.gaps" :key="g.from">
          <span class="font-mono">{{ stamps.day(g.from) }} – {{ stamps.day(g.until) }}</span>:
          {{ g.reason }}
        </li>
      </ul>
      <!-- A real zero, in words. Without a first check there is no "before that". -->
      <span v-else-if="r.live_from">None</span>
      <span v-else data-empty></span>
    </template>
  </TerminalTable>
</template>
