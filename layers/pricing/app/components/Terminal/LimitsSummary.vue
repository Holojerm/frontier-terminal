<script setup lang="ts">
// One row per rate-limit page: what it covers, when the newest snapshot was
// first seen and whether it changed a limit. The limits themselves are on
// each lab's page (TerminalLimitsTable); this is the capacity view's index.

import type { LimitsData } from '../../../shared/utils/limits'

const stamps = useStamps()

const watchlist = useWatchlist()

const props = defineProps<{ limits: LimitsData }>()

const columns: TableColumn[] = [
  { key: 'display', label: 'Lab' },
  { key: 'covers', label: 'Covers' },
  { key: 'limits', label: 'Limits', numeric: true },
  { key: 'change', label: 'Last change' },
]

// One lab can publish several limit pages under one source name (OpenAI's, one per model):
// cite those by what each covers, so the foot isn't three identical links.
const sources = computed(() => {
  const names = props.limits.pages.map((p) => p.source.label)
  return props.limits.pages.map((p) =>
    names.filter((n) => n === p.source.label).length > 1
      ? { ...p.source, label: p.covers }
      : p.source,
  )
})

const rows = computed(() =>
  watchlist
    .first(props.limits.pages, (p) => p.lab)
    .map((p) => ({
      ...p,
      display: LAB_DISPLAY[p.lab],
      limits: count(p.rows.reduce((n, r) => n + Object.keys(r.values).length, 0)),
      change: !p.previous
        ? `None since first read, ${stamps.day(p.snapshot)}`
        : p.changed > 0
          ? `${count(p.changed)} changed on ${stamps.day(p.snapshot)}`
          : `None since ${stamps.day(p.snapshot)}`,
    })),
)
</script>

<template>
  <div class="space-y-3">
    <TerminalTable
      caption="Published API rate-limit pages, and when a limit last changed"
      :columns="columns"
      :rows="rows"
      :row-key="(r) => r.recipe_id"
      nested
    >
      <template #cell-display="{ row }">
        <NuxtLink :to="`/labs/${row.lab}#limits`" class="underline underline-offset-2">{{
          row.display
        }}</NuxtLink>
      </template>
    </TerminalTable>
    <TerminalSources
      :sources="sources"
      :caveats="[{ text: limits.caveat, label: 'stated policy only' }]"
    />
  </div>
</template>
