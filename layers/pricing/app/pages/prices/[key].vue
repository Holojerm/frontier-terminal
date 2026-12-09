<script setup lang="ts">
// One SKU's price over time: the Internet Archive's captures from before we watched the page,
// then the change rows, the current row and the state at the source's first snapshot, as a
// step chart and a point-by-point table citing the fetch each point was read from.

// A dynamic route is one pattern, not N pages, so the sitemap hook skips it,
// and the SKU pages are kept out of the sitemap on purpose (terminal-page-source.ts).
// These values are inert and exist for the per-page invariant scripts/check-seo.ts holds.
definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.6',
    title: 'SKU price history',
    summary: 'One SKU’s price over time, point by point, each with its source URL and fetch time.',
  },
})

const route = useRoute()
const key = String(route.params.key ?? '')

const { data: history, error } = await useFetch<PriceHistoryData>(
  `/api/prices/${encodeURIComponent(key)}`,
)

const upstream = error.value?.statusCode
if (upstream === 404 || upstream === 400) {
  throw createError({ statusCode: 404, statusMessage: 'SKU not found', fatal: true })
}
// A throttled fetch is not a SKU with no history. The inline "could not be read" alert under a
// 200 is what a crawler would index, as an empty page; a 429 makes it come back.
if (upstream === 429) {
  throw createError({ statusCode: 429, statusMessage: 'Too many requests', fatal: true })
}

const name = computed(() => {
  const h = history.value
  if (!h) return key
  return `${h.model_slug}${h.tier ? ` (${tierLabel(h.tier)})` : ''}`
})

// A price series with a source URL on every point is a Dataset. `temporalCoverage` comes from
// the observations, so the interval is only as wide as what was watched.
const site = useSiteContext()
const points = computed(() => history.value?.points ?? [])
const coverage = computed(() => {
  const all = points.value
  const first = all[0]
  const last = all[all.length - 1]
  if (!first || !last) return null
  // Open-ended while the SKU is still listed: the series has a start and no
  // end until the day it is delisted.
  const closed = history.value?.removed || history.value?.archive_only
  return `${first.at}/${closed ? last.at : '..'}`
})

const lab = history.value ? labName(history.value.provider) : ''
// The current price as one sentence, the form an answer engine quotes.
const summary = computed(() => (history.value ? skuLede(history.value) : null))

useSeo({
  title: `${lab} ${name.value} API pricing history`.trim(),
  description: `Every observed ${lab} API price for ${name.value} per million tokens, point by point, with the source URL and fetch time behind each one.`,
  breadcrumb: [{ name: 'Prices', path: '/prices' }],
  dateModified: history.value?.as_of,
  schema: [
    datasetSchema(site, {
      url: usePageUrl(),
      name: `${name.value} API price history`,
      description: `Every observed list price for ${name.value}, per million tokens, as read from ${labName(history.value?.provider ?? 'the provider')}’s own pricing page, with the source URL and fetch time behind each observation.`,
      dateModified: history.value?.as_of,
      temporalCoverage: coverage.value,
      variableMeasured: ['input_per_mtok', 'cached_input_per_mtok', 'output_per_mtok'],
      rows: points.value.length,
      distribution: [
        {
          encodingFormat: 'application/json',
          contentUrl: `${site.appUrl}/api/prices/${encodeURIComponent(key)}`,
        },
      ],
    }),
  ],
})

// The words come from pricePointEvent: a removal is "delisted" only when it delisted the SKU.
const KIND: Record<
  PricePoint['kind'],
  { color: 'neutral' | 'success' | 'warning' | 'info'; icon: string }
> = {
  archived: { color: 'neutral', icon: 'i-lucide-archive' },
  baseline: { color: 'info', icon: 'i-lucide-flag' },
  added: { color: 'success', icon: 'i-lucide-plus' },
  modified: { color: 'warning', icon: 'i-lucide-pencil' },
  removed: { color: 'neutral', icon: 'i-lucide-minus' },
  current: { color: 'neutral', icon: 'i-lucide-check' },
}

const priced = computed(() =>
  (history.value?.points ?? []).filter(
    (p) => p.kind !== 'removed' && (p.input_per_mtok !== null || p.output_per_mtok !== null),
  ),
)

// A delisted SKU's last price holds until the delisting, which the chart marks.
const delisted = computed(() => (history.value ? delisting(history.value) : null))

const chart = computed(() => {
  const end = delisted.value
  const last = priced.value.at(-1)
  const pts =
    end && last && end.at > last.at ? [...priced.value, { ...last, at: end.at }] : priced.value
  const series = [
    { id: 'input', label: 'input', values: pts.map((p) => p.input_per_mtok) },
    { id: 'output', label: 'output', values: pts.map((p) => p.output_per_mtok) },
    { id: 'cached', label: 'cached input', values: pts.map((p) => p.cached_input_per_mtok) },
  ].filter((s) => s.values.some((v) => v !== null))
  return {
    x: pts.map((p) => p.at),
    series,
    mark: end ? { at: end.at, label: `delisted ${stamps.day(end.at)}` } : undefined,
  }
})

const archivedCount = computed(() => points.value.filter((p) => p.basis === 'archived').length)

const stamps = useStamps()
const xLabel = (x: string) => stamps.absolute(x)

/** 'input 2 → 2.5' for a revised point; the non-price fields otherwise. */
const diffText = (p: PricePoint) =>
  p.diff
    .map((d) => `${d.field.replace(/_per_mtok$/, '')} ${d.before ?? '∅'} → ${d.after ?? '∅'}`)
    .join('; ')

// On a phone each observation stacks under its time, so the prices sit on screen. Beside the
// chart the table has about 700px, so a revision's diff sits under its event and a cached
// column with no price anywhere is left out; otherwise the source column overflows the panel.
/** One observation's price cells: what the page listed at that read, by the catalog's rule. */
const pointCells = (p: PricePoint) =>
  priceCells({
    provider: history.value!.provider,
    model_slug: history.value!.model_slug,
    input_per_mtok: p.input_per_mtok,
    cached_input_per_mtok: p.cached_input_per_mtok,
    output_per_mtok: p.output_per_mtok,
  })

const pointColumns = computed<TableColumn[]>(() => [
  { key: 'at', label: 'Observed', class: 'whitespace-nowrap' },
  { key: 'kind', label: 'Event', stack: 'inline' },
  { key: 'input_per_mtok', label: 'In $/Mtok', numeric: true },
  ...(points.value.some((p) => p.cached_input_per_mtok !== null)
    ? [
        {
          key: 'cached_input_per_mtok',
          label: 'Cached in',
          numeric: true,
          class: 'text-muted',
        },
      ]
    : []),
  { key: 'output_per_mtok', label: 'Out $/Mtok', numeric: true },
  { key: 'source', label: 'Source', stack: 'inline' },
])
</script>

<template>
  <TerminalPage
    range
    :back="{ label: 'API prices', to: '/prices' }"
    method="prices"
    :as-of="history?.as_of"
    :error="Boolean(error)"
    error-title="Price history didn’t load"
    error-body="We won’t show an old number in its place. Try reloading in a minute."
  >
    <template #title><span class="font-mono">{{ name }}</span></template>
    <template v-if="history" #lede>
      <span v-if="summary" class="mb-1 block text-default">{{ summary }}</span>
      <NuxtLink
        v-if="isLab(history.provider)"
        :to="labPath(history.provider)"
        class="underline underline-offset-2 hover:text-default"
        >{{ labName(history.provider) }}</NuxtLink
      >
      <template v-else>{{ labName(history.provider) }}</template>
      ·
      <span class="font-mono">{{ history.entity_key }}</span>
      <template v-if="history.context_window"> · {{ history.context_window }} context</template>
      <template v-if="history.removed"> · delisted</template>
      <template v-if="history.archive_only"> · Internet Archive only</template>
      ·
      <NuxtLink
        :to="`/prices?provider=${history.provider}#catalog`"
        class="underline underline-offset-2 hover:text-default"
        >All {{ labName(history.provider) }} prices</NuxtLink
      >
    </template>

    <!-- Chart and its table side by side from xl: the table is the chart's
         keyboard-reachable twin, so it belongs beside it, not a screen below.
         The table takes the wider share, since its source column is the provenance. -->
    <div v-if="history" class="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <TerminalPanel
        id="chart"
        title="$ per million tokens"
        :note="`${history.points.length} observation${history.points.length === 1 ? '' : 's'}. A price holds until the next one.`"
      >
        <TerminalLineChart
          v-if="chart.series.length && chart.x.length > 1"
          :x="chart.x"
          :series="chart.series"
          :mark="chart.mark"
          step
          :format="money"
          :x-label="xLabel"
          :title="`${name}: ${chart.series.map((s) => s.label).join(', ')} price per million tokens over ${chart.x.length} observations`"
        />
        <TerminalGap
          v-else-if="chart.series.length"
          title="One priced observation."
          reason="A line needs two. The table below holds the one point and its source."
        />
        <TerminalGap v-else v-bind="skuPriceGap(history.provider)" />
      </TerminalPanel>

      <TerminalPanel
        id="points"
        title="Point by point"
        note="One observation per row: what the page said, when it was read, and the source URL."
        flush
      >
        <TerminalTable
          caption="Every observation of this SKU with prices and provenance"
          :columns="pointColumns"
          :rows="history.points"
          :row-key="(p) => `${p.kind}:${p.at}:${p.source_id}`"
          align="top"
          stack
        >
          <template #cell-at="{ row: p }">
            <TerminalStamp :at="p.at" />
          </template>
          <template #cell-kind="{ row: p }">
            <UBadge
              :color="KIND[p.kind].color"
              :icon="KIND[p.kind].icon"
              variant="subtle"
              size="sm"
            >
              {{ pricePointEvent(history, p) }}
            </UBadge>
            <span v-if="p.diff.length" class="mt-1 block font-mono text-xs text-muted">{{
              diffText(p)
            }}</span>
          </template>
          <template #cell-input_per_mtok="{ row: p }">
            <TerminalCell :of="pointCells(p).input" />
          </template>
          <template #cell-cached_input_per_mtok="{ row: p }">
            <TerminalCell :of="pointCells(p).cached" />
          </template>
          <template #cell-output_per_mtok="{ row: p }">
            <TerminalCell :of="pointCells(p).output" />
          </template>
          <template #cell-source="{ row: p }">
            <TerminalProvenanceTag
              :label="p.source_id"
              :source-url="p.source_url"
              :fetched-at="p.fetched_at"
            />
          </template>
        </TerminalTable>
        <template #foot>
          <template v-if="archivedCount">
            “Internet Archive” points are from roughly weekly copies of the lab’s pricing page, so a
            change can be up to a week earlier than shown.
          </template>
          “First seen” is the price at our first check. “Current” is the price since the latest
          change.
        </template>
      </TerminalPanel>
    </div>
  </TerminalPage>
</template>
