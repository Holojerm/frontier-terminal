<script setup lang="ts">
// Two labs in one table: a row per measure, a column per lab
// (layers/terminal/app/utils/compare-table.ts builds the rows). Same queries and
// cache as the axis pages and lab pages, so a number here is the number there.

import type { CompareRow } from '../../utils/compare-table'

// Inert for a dynamic route: sitemap.xml and llms.txt append the compare pages from
// layers/terminal/shared/utils/terminal-compare.ts. Declared anyway: the seo gate's
// invariant is per-page.
definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Compare',
    summary:
      'Two frontier labs in one table: listed companies tied to each, disclosed SEC revenue, revenue and deal-size press reports scored against filings, OpenRouter demand share, Ramp adoption, flagship API price, the newest model’s Epoch capability score, open and infrastructure roles, status-page incidents, data-center power and our probes.',
  },
})

const route = useRoute()
const parsed = parsePair(String(route.params.pair ?? ''))
if (!parsed) {
  throw createError({ statusCode: 404, statusMessage: 'No such comparison', fatal: true })
}
if (!parsed.canonical) {
  await navigateTo(comparePath(parsed.pair), { redirectCode: 301 })
}
const pair = parsed.pair
const [a, b] = pair
const inPair = (lab: string | null) => lab !== null && (pair as readonly string[]).includes(lab)
const title = pairTitle(pair)
const key = `${a}-${b}`

const truthOf = (d: GroundTruthData): CompareTruth => ({
  tally: d.tally,
  deals: d.deals.tally,
  tolerance_pct: d.tolerance_pct,
  filed: d.resolutions[0]?.filed ?? null,
})

// Started before the axis reads below are awaited, so every read runs at once. Each
// is narrowed in `transform`, on the server, so the other labs' rows never reach the
// hydration payload. The explicit per-pair key is needed for the reason
// labs/[lab]/index.vue gives: an automatic key is per call site, so two compare
// pages would share one cache entry.
const perLab = Promise.all([
  useFetch('/api/ground-truth', {
    key: `compare-truth:${a}`,
    query: { lab: a },
    transform: truthOf,
  }),
  useFetch('/api/ground-truth', {
    key: `compare-truth:${b}`,
    query: { lab: b },
    transform: truthOf,
  }),
  useFetch<ListedData>('/api/listed', { key: `compare-listed:${a}`, query: { lab: a } }),
  useFetch<ListedData>('/api/listed', { key: `compare-listed:${b}`, query: { lab: b } }),
  useFetch('/api/probes', {
    key: `compare-probes:${key}`,
    transform: (d: ProbesData) => ({
      placement: d.placement,
      labs: d.labs.filter((l) => inPair(l.lab)),
    }),
  }),
  useFetch('/api/capability', {
    key: `compare-capability:${key}`,
    transform: (d: CapabilityData) => ({
      source: d.source,
      labs: d.labs.filter((l) => inPair(l.lab)),
    }),
  }),
  useFetch('/api/datacenters', {
    key: `compare-power:${key}`,
    transform: (d: DataCentersData) => ({
      source: d.source,
      labs: d.labs.filter((l) => inPair(l.lab)),
      speculative_only: d.speculative_only.filter(inPair),
    }),
  }),
  useFetch('/api/adoption', {
    key: `compare-ramp:${key}`,
    transform: (d: AdoptionData) =>
      d.ramp
        ? {
            months: d.ramp.months,
            series: d.ramp.series
              .filter((s) => inPair(s.lab))
              .map((s) => ({ lab: s.lab, values: s.values })),
            source: d.ramp.source,
          }
        : null,
  }),
])

const [prices, revenue, rankings, hiring, incidents] = await Promise.all([
  useFetch('/api/prices', {
    key: `compare-prices:${key}`,
    transform: ({ as_of, computed_at, matrix }: PricesData) => ({ as_of, computed_at, matrix }),
  }),
  useFetch<RevenueData>('/api/revenue', {
    key: `compare-revenue:${key}`,
    transform: (d: RevenueData): RevenueData => providersOf(d, inPair),
  }),
  useFetch<RankingsData>('/api/rankings', {
    key: `compare-rankings:${key}`,
    transform: (d: RankingsData): RankingsData => ({
      ...d,
      shares: d.shares.filter((s) => inPair(s.provider)),
      top_models: [],
      series: [],
    }),
  }),
  useFetch<HiringHistoryData>('/api/hiring/history', {
    key: `compare-hiring:${key}`,
    transform: (d: HiringHistoryData): HiringHistoryData => providersOf(withoutArchive(d), inPair),
  }),
  useFetch('/api/incidents', {
    key: `compare-incidents:${key}`,
    transform: ({ incidents: _rows, ...rest }: IncidentsData): Omit<IncidentsData, 'incidents'> =>
      providersOf(rest, inPair),
  }),
])
const [truthA, truthB, listedA, listedB, probes, capability, power, ramp] = await perLab

useSeo({
  image: ogCardPath(comparePath(pair)),
  title: `${title}: API pricing, revenue, hiring`,
  description: `${title} in one table: listed companies, SEC revenue, demand, API price, capability, hiring, incidents and data-center power, each with its source.`,
  breadcrumb: [{ name: title, path: comparePath(pair) }],
  dateModified: prices.data.value?.as_of,
})

const failed = computed(() =>
  anyFailed([
    prices,
    revenue,
    rankings,
    hiring,
    incidents,
    truthA,
    truthB,
    listedA,
    listedB,
    probes,
    capability,
    power,
    ramp,
  ]),
)

const stamps = useStamps()
const figures = useFigures()

const table = computed(() =>
  splitUncovered(
    compareRows(
      pair,
      {
        prices: prices.data.value,
        revenue: revenue.data.value,
        rankings: rankings.data.value,
        hiring: hiring.data.value,
        incidents: incidents.data.value,
        listed: [listedA.data.value ?? null, listedB.data.value ?? null],
        truth: [truthA.data.value ?? null, truthB.data.value ?? null],
        capability: capability.data.value ?? null,
        power: power.data.value ?? null,
        ramp: ramp.data.value ?? null,
        probes: probes.data.value ?? null,
      },
      { usd: figures.usd, day: stamps.day },
    ),
    [LAB_DISPLAY[a], LAB_DISPLAY[b]],
  ),
)

const both = computed(() =>
  listedA.data.value && listedB.data.value
    ? listedBoth(listedA.data.value, listedB.data.value).companies.map((c) => c.ticker)
    : null,
)

/** The one row that spans both labs: the companies a source ties to each. */
interface BothRow {
  id: 'both'
  group: 'companies'
  label: string
  tickers: string[] | null
}
type Row = CompareRow | BothRow
const isCompare = (r: Row): r is CompareRow => r.id !== 'both'

const rows = computed<Row[]>(() => {
  const shown: Row[] = [...table.value.shown]
  const at = shown.findIndex((r) => r.id === 'listed')
  // With neither lab tied to a company, the listed row is folded and "tied to both" says nothing.
  if (at < 0) return shown
  shown.splice(at + 1, 0, {
    id: 'both',
    group: 'companies',
    label: 'Tied to both',
    tickers: both.value,
  })
  return shown
})

const GROUP_LABEL = Object.fromEntries(COMPARE_GROUPS.map((g) => [g.id, g.label])) as Record<
  CompareGroup,
  string
>

const columns: TableColumn[] = [
  { key: 'label', label: 'Measure', class: 'sm:w-48' },
  { key: 'a', label: LAB_DISPLAY[a] },
  { key: 'b', label: LAB_DISPLAY[b] },
]

const leadOf = (r: CompareRow, i: 0 | 1) => (r.lead?.index === i ? r.lead.word : null)

const DATASETS = [
  { label: 'Who’s tied to whom', to: '/dependencies' },
  { label: 'Revenue', to: '/revenue' },
  { label: 'Claims vs filings', to: '/ground-truth' },
  { label: 'Demand', to: '/rankings' },
  { label: 'API prices', to: '/prices' },
  { label: 'Releases', to: '/releases' },
  { label: 'Hiring', to: '/hiring' },
  { label: 'Incidents', to: '/incidents' },
  { label: 'Power', to: '/power' },
]

const link = 'text-default underline underline-offset-2 hover:text-highlighted'
</script>

<template>
  <TerminalPage
    :title="title"
    lede="Each figure with its source and the day it was read."
    :as-of="prices.data.value?.as_of"
    method="compare"
    :error="failed"
  >
    <TerminalPanel id="side-by-side" title="Side by side" flush>
      <TerminalTable
        :caption="`${LAB_DISPLAY[a]} and ${LAB_DISPLAY[b]}, one row per measure`"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.id"
        :row-id="(r) => `row-${r.id}`"
        :group="(r) => GROUP_LABEL[r.group]"
        :gap="(r) => !isCompare(r)"
        align="top"
        stack
        flow
      >
        <template #cell-a="{ row }">
          <TerminalCompareCell v-if="isCompare(row)" :cell="row.cells[0]" :lead="leadOf(row, 0)" />
        </template>
        <template #cell-b="{ row }">
          <TerminalCompareCell v-if="isCompare(row)" :cell="row.cells[1]" :lead="leadOf(row, 1)" />
        </template>
        <template #gap="{ row }">
          <span v-if="!isCompare(row)" class="block text-sm">
            <template v-if="row.tickers === null">
              <TerminalGap inline :title="EMPTY.notReadable" />
            </template>
            <template v-else>
              <span class="font-mono text-highlighted">{{ count(row.tickers.length) }}</span>
              <span v-if="row.tickers.length" class="font-mono text-xs text-muted">
                · {{ row.tickers.join(' ') }}</span
              >
              <span class="font-sans text-xs text-muted">
                · <NuxtLink to="/dependencies" :class="link">the graph</NuxtLink></span
              >
            </template>
          </span>
        </template>
      </TerminalTable>
    </TerminalPanel>

    <TerminalNotCovered
      :entity="`${LAB_DISPLAY[a]} and ${LAB_DISPLAY[b]}`"
      :items="table.uncovered"
    />
    <p v-for="f in table.folded" :key="f.title" class="font-sans text-xs text-muted">
      {{ f.title }} for either:
      <template v-for="(item, i) in f.items" :key="item.label"
        ><template v-if="i > 0">, </template><span class="text-default">{{ item.label }}</span
        ><TerminalCaveatMark
          v-if="item.reason"
          :name="`Why neither lab has ${item.label}`"
          :text="item.reason"
          class="ml-1 align-middle" /></template
      >.
    </p>

    <div class="space-y-1 text-sm text-muted">
      <p>
        Each lab in full:
        <NuxtLink :to="labPath(a)" :class="link">{{ LAB_DISPLAY[a] }}</NuxtLink> (<NuxtLink
          :to="tearSheetPath(a)"
          :aria-label="`${LAB_DISPLAY[a]} tear sheet`"
          :class="link"
          >tear sheet</NuxtLink
        >), <NuxtLink :to="labPath(b)" :class="link">{{ LAB_DISPLAY[b] }}</NuxtLink> (<NuxtLink
          :to="tearSheetPath(b)"
          :aria-label="`${LAB_DISPLAY[b]} tear sheet`"
          :class="link"
          >tear sheet</NuxtLink
        >).
      </p>
      <p>
        Every lab, by dataset:
        <template v-for="(d, i) in DATASETS" :key="d.to"
          ><template v-if="i > 0">, </template
          ><NuxtLink :to="d.to" :class="link">{{ d.label }}</NuxtLink></template
        >.
      </p>
    </div>
  </TerminalPage>
</template>
