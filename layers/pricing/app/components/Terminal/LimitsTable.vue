<script setup lang="ts">
// One lab's published rate limits, one table per docs page: a row per model
// and tier, a column per metric the page prints. "None" is the page's own
// word for no limit on that metric, kept rather than shown as a zero. A page
// with several tiers opens on each model's lowest tier (Anthropic prints 36
// rows: 12 models × 3 tiers); the full grid is one click away.

import type { LimitRow, LimitsData } from '../../../shared/utils/limits'

const figures = useFigures()
const stamps = useStamps()

const props = defineProps<{ pages: LimitsData['pages']; caveat: string }>()

const columnsOf = (p: LimitsData['pages'][number]): TableColumn[] => [
  { key: 'model', label: 'Model' },
  { key: 'tier', label: 'Tier' },
  ...p.metrics.map((m) => ({ key: `m:${m}`, label: m, numeric: true })),
  ...(p.rows.some((r) => r.text) ? [{ key: 'text', label: 'Other limits' }] : []),
]

const fmt = (v: number | null) => (v === null ? 'None' : v >= 1e6 ? figures.tokens(v) : count(v))

/**
 * A metric the page prints for the model at another tier is a stated gap. One no tier of the
 * model has belongs to another of the page's tables: null, and the cell stays empty.
 */
const cellOf = (r: LimitRow, metric: string, rows: LimitRow[]): Measured | null => {
  const v = r.values[metric]
  if (v !== undefined) return { value: fmt(v), gap: null }
  const gap = limitGap(metric, r, rows)
  return gap && { value: null, gap }
}

const rowsOf = (p: LimitsData['pages'][number]) =>
  p.rows.map((r) => ({
    id: `${r.model}|${r.tier}`,
    model: r.model,
    tier: r.tier === 'all' ? 'All' : r.tier,
    // Null when the page prints no other limit for the row: the cell stays empty.
    text: r.text,
    cells: Object.fromEntries(p.metrics.map((m) => [m, cellOf(r, m, p.rows)])),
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
      >
        <template v-for="m in p.metrics" :key="m" #[`cell-m:${m}`]="{ row: r }">
          <TerminalMeasured v-if="r.cells[m]" :of="r.cells[m]!" />
          <span v-else data-empty />
        </template>
        <template #cell-text="{ row: r }">
          <template v-if="r.text">{{ r.text }}</template>
          <span v-else data-empty />
        </template>
      </TerminalTable>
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
