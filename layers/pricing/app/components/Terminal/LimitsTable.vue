<script setup lang="ts">
// One lab's published rate limits, one table per docs page: a row per model
// and tier, a column per metric the page prints. "None" is the page's own
// word for no limit on that metric, kept rather than shown as a zero. A page
// with several tiers opens on each model's lowest tier (Anthropic prints 36
// rows: 12 models × 3 tiers); the full grid is one click away.

import type { LimitsData } from '../../../shared/utils/limits'

const figures = useFigures()
const stamps = useStamps()

const props = defineProps<{ pages: LimitsData['pages']; caveat: string }>()

const columnsOf = (p: LimitsData['pages'][number]): TableColumn[] => [
  { key: 'model', label: 'Model' },
  { key: 'tier', label: 'Tier' },
  ...p.metrics.map((m) => ({ key: `m:${m}`, label: m, numeric: true })),
  ...(p.rows.some((r) => r.text) ? [{ key: 'text', label: 'Other limits' }] : []),
]

const fmt = (v: number | null | undefined) =>
  v === undefined ? '' : v === null ? 'None' : v >= 1e6 ? figures.tokens(v) : count(v)

const rowsOf = (p: LimitsData['pages'][number]) =>
  p.rows.map((r) => ({
    id: `${r.model}|${r.tier}`,
    model: r.model,
    tier: r.tier === 'all' ? 'All' : r.tier,
    text: r.text ?? '',
    ...Object.fromEntries(p.metrics.map((m) => [`m:${m}`, fmt(r.values[m])])),
  }))

type LimitsRow = ReturnType<typeof rowsOf>[number]

/** Each model's first row, which is its lowest tier: the page prints tiers in order. */
const lowestTier = (rows: LimitsRow[]) => {
  const seen = new Set<string>()
  return rows.filter((r) => !seen.has(r.model) && seen.add(r.model))
}

const expanded = ref(new Set<string>())
const toggle = (id: string) => {
  const next = new Set(expanded.value)
  if (!next.delete(id)) next.add(id)
  expanded.value = next
}

const pagesShown = computed(() =>
  props.pages.map((p) => {
    const all = rowsOf(p)
    const summary = lowestTier(all)
    const folds = summary.length < all.length
    const open = !folds || expanded.value.has(p.recipe_id)
    return { ...p, all, folds, open, shown: open ? all : summary }
  }),
)

const changeColumns: TableColumn[] = [
  { key: 'between', label: 'Between copies' },
  { key: 'limit', label: 'Limit' },
  { key: 'before', label: 'Before', numeric: true },
  { key: 'after', label: 'After', numeric: true },
]

const changeRows = (a: NonNullable<LimitsData['pages'][number]['archived']>) =>
  a.changes.map((c) => ({
    id: `${c.window_to}|${c.model}|${c.tier}|${c.metric}`,
    between: `${stamps.day(c.window_from)} – ${stamps.day(c.window_to)}`,
    limit: `${c.model}, ${c.tier}, ${c.metric}`,
    before: fmt(c.before),
    after: fmt(c.after),
  }))
</script>

<template>
  <div class="space-y-4">
    <div v-for="p in pagesShown" :key="p.recipe_id" class="space-y-2">
      <p class="text-xs text-muted">
        {{ p.covers }} · as published {{ stamps.day(p.snapshot)
        }}<template v-if="p.previous"
          >, {{ count(p.changed) }} changed since {{ stamps.day(p.previous) }}</template
        >
      </p>
      <TerminalTable
        :id="`limits-${p.recipe_id}`"
        :caption="`Published rate limits: ${p.covers}${p.open ? '' : ', lowest tier per model'}`"
        :columns="columnsOf(p)"
        :rows="p.shown"
        :row-key="(r) => r.id"
        nested
      />
      <UButton
        v-if="p.folds"
        color="neutral"
        variant="link"
        size="sm"
        class="px-0"
        :aria-expanded="p.open"
        :aria-controls="`limits-${p.recipe_id}`"
        :trailing-icon="p.open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
        @click="toggle(p.recipe_id)"
      >
        {{ p.open ? 'Lowest tier only' : `Every tier, all ${count(p.all.length)} rows` }}
      </UButton>
      <TerminalSources :sources="[p.source]" />
      <template v-if="p.archived">
        <p class="text-xs text-muted">
          Internet Archive copies, {{ stamps.day(p.archived.from) }} to
          {{ stamps.day(p.archived.to) }}: {{ count(p.archived.copies) }} read,
          {{ count(p.archived.changes.length) }} changes
        </p>
        <TerminalTable
          v-if="p.archived.changes.length"
          :caption="`Changes in archived copies: ${p.covers}`"
          :columns="changeColumns"
          :rows="changeRows(p.archived)"
          :row-key="(r) => r.id"
          nested
        />
      </template>
    </div>
    <TerminalSources :caveats="[{ text: caveat, label: 'stated policy only' }]" />
  </div>
</template>
