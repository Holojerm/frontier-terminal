<script setup lang="ts">
// The front page: what the terminal covers and how deep it goes. How much it has read, then
// one section per nav group (site-nav.ts) with each dataset's newest figure and a link, then
// each lab at a glance, then what moved and the theses. Every request runs at once on the
// server, and each transform keeps only the figure, so the payload stays small.

import type { IncidentsData } from '#layers/reliability/shared/types/incidents'
import type { ReleasesData } from '#layers/models/shared/types/releases'

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '1.0',
    title: 'Overview',
    summary:
      'Every dataset in the terminal with its newest figure: the labs’ API prices, demand, releases, revenue, hiring, incidents and safety disclosures; the companies tied to them, hyperscaler capex and credit; GPU prices, chips and servers, and data-center power; press reports scored against filings and signal tests; then each lab at a glance, the newest alerts and the theses.',
  },
})

/** What this page needs from /api/incidents: the per-provider counts and a total. */
type IncidentsStrip = Omit<IncidentsData, 'incidents'> & { figure: FundamentalFigure }

const config = useRuntimeConfig()

// Shared with /llms.txt and the schema.org description, so all three agree.
const description = config.public.appDescription

const only = <T>(fig: (d: T) => FundamentalFigure) => ({ transform: fig })

// One figure each. Started before the readout's requests are awaited, so all run at once.
const figureFetch = Promise.all([
  useFetch(
    '/api/releases',
    only((d: ReleasesData) => releasesFigure(d)),
  ),
  useFetch(
    '/api/disclosures',
    only((d: DisclosuresData) => disclosuresFigure(d)),
  ),
  useFetch('/api/listed', only(listedFigure)),
  useFetch('/api/exposure', only(exposureFigure)),
  useFetch('/api/credit', only(creditFigure)),
  useFetch('/api/gpu-prices', only(gpuFigure)),
  useFetch('/api/utilization', only(utilizationFigure)),
  useFetch('/api/prints', only(printsFigure)),
  useFetch('/api/datacenters', only(powerFigure)),
  useFetch('/api/ground-truth', only(truthFigure)),
  useFetch('/api/signals', only(signalsFigure)),
  useFetch('/api/theses', only(thesisFigure)),
])

// The readout's payloads, each trimmed on the server to what the readout reads, with the
// dataset's figure worked out before the trim.
const [overview, prices, revenue, rankings, spend, hiringHistory, incidents] = await Promise.all([
  useFetch<OverviewData>('/api/overview', { transform: overviewStrip }),
  useFetch('/api/prices', {
    transform: (d: PricesData) => ({
      as_of: d.as_of,
      computed_at: d.computed_at,
      matrix: d.matrix,
      counts: d.counts,
      figure: pricesFigure(d),
    }),
  }),
  useFetch<RevenueData>('/api/revenue'),
  useFetch('/api/rankings', {
    transform: (d: RankingsData) => ({
      ...d,
      series: [],
      top_models: [],
      figure: demandFigure(d),
    }),
  }),
  useFetch<SpendData>('/api/spend', {
    transform: (d: SpendData): SpendData => ({
      ...d,
      providers: d.providers.map((p) => ({ ...p, models: [] })),
    }),
  }),
  // The department mix is drawn on /hiring; the readout never reads it.
  useFetch('/api/hiring/history', {
    transform: (d: HiringHistoryData) => ({
      ...withoutArchive(d),
      providers: d.providers.map((p) => ({ ...p, departments: [], archived: [] })),
      figure: hiringFigure(d),
    }),
  }),
  useFetch('/api/incidents', {
    transform: ({ incidents: rows, ...rest }: IncidentsData): IncidentsStrip => ({
      ...rest,
      figure: incidentsFigure({ ...rest, incidents: rows }),
    }),
  }),
])

const figureResults = await figureFetch
const [
  releases,
  disclosures,
  listed,
  exposure,
  credit,
  gpu,
  utilization,
  prints,
  power,
  truth,
  signals,
  thesis,
] = figureResults

useSeo({
  // 'exact' so the brand leads; elsewhere useSeo appends `· AppName`.
  titleMode: 'exact',
  title: `${config.public.appName}: fundamentals on the frontier AI labs`,
  description,
  dateModified: overview.data.value?.as_of,
})

const failed = computed(() =>
  [overview, prices, revenue, rankings, spend, hiringHistory, incidents, ...figureResults].some(
    (r) => r.error.value !== null && r.error.value !== undefined,
  ),
)

const depth = computed(() => (overview.data.value ? depthFigures(overview.data.value) : []))

/** Each nav link's figures, by route. */
const figuresFor = computed<Record<string, (FundamentalFigure | null | undefined)[]>>(() => ({
  '/prices': [prices.data.value?.figure],
  '/rankings': [rankings.data.value?.figure],
  '/releases': [withPriceRead(releases.data.value, prices.data.value?.figure)],
  '/revenue': [revenue.data.value ? revenueFigure(revenue.data.value) : null],
  '/hiring': [hiringHistory.data.value?.figure],
  '/incidents': [incidents.data.value?.figure],
  '/disclosures': [disclosures.data.value],
  '/dependencies': [listed.data.value],
  '/exposure': [exposure.data.value],
  '/credit': [credit.data.value],
  '/compute': [gpu.data.value, utilization.data.value],
  '/hardware': [prints.data.value],
  '/power': [power.data.value],
  '/ground-truth': [truth.data.value],
  '/signals': [signals.data.value],
}))

// The readout reads the same payloads the cards above came from.
const readout = computed(() => ({
  prices: prices.data.value,
  revenue: revenue.data.value,
  rankings: rankings.data.value,
  spend: spend.data.value,
  hiring: hiringHistory.data.value,
  incidents: incidents.data.value,
  // Each lab's newest alert, however far back: the band's rows are the newest overall.
  alerts: overview.data.value?.lab_alerts ?? [],
}))

const siteGroups = SITE_GROUPS

const DATA_LINKS = [
  { label: 'Downloads', to: '/data#dictionary' },
  { label: 'Spreadsheets', to: '/data#spreadsheets' },
  { label: 'API and MCP', to: '/data#agents' },
  { label: 'Methods', to: '/data?tab=methods' },
]
</script>

<template>
  <TerminalPage
    :title="config.public.appName"
    :lede="description"
    :as-of="overview.data.value?.as_of"
    :error="failed"
  >
    <template #header>
      <ul class="flex flex-wrap gap-x-4 text-sm">
        <li v-for="link in DATA_LINKS" :key="link.to">
          <NuxtLink
            :to="link.to"
            class="inline-flex min-h-6 items-center text-primary underline underline-offset-2"
          >
            {{ link.label }}
          </NuxtLink>
        </li>
      </ul>
    </template>

    <section v-if="depth.length" aria-label="How much we have read">
      <dl class="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <TerminalFigure
          v-for="f in depth"
          :key="f.label"
          :label="f.label"
          :value="f.value"
          :sub="f.sub"
          :to="f.to"
        />
      </dl>
    </section>

    <!-- Two cards to a row on a phone, each the value and its citation (the sub-line and
         sparkline wait for sm), so What changed is about two screens down, not five. -->
    <TerminalGroup v-for="group in siteGroups" :id="group.id" :key="group.id" :title="group.label">
      <div class="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        <TerminalDatasetCard
          v-for="link in group.links"
          :key="link.to"
          :link="link"
          :figures="figuresFor[link.to] ?? []"
        />
      </div>
    </TerminalGroup>

    <TerminalGroup id="each-lab" title="Each lab">
      <!-- On a phone the readout stacks to nine screens, so each lab is a link to its page,
           which leads with the same readout. -->
      <ul class="grid grid-cols-2 gap-2 sm:hidden">
        <li v-for="lab in LABS" :key="lab">
          <UButton
            :to="labPath(lab)"
            :label="LAB_DISPLAY[lab]"
            color="neutral"
            variant="outline"
            trailing-icon="i-lucide-arrow-right"
            block
            class="justify-between"
          />
        </li>
      </ul>
      <TerminalPanel id="readout" :level="3" title="Readout" flush class="hidden sm:block">
        <TerminalReadoutStrip :labs="LABS" :data="readout" />
      </TerminalPanel>
    </TerminalGroup>

    <div class="grid gap-6 lg:grid-cols-2 lg:items-start">
      <TerminalSignalBand v-if="overview.data.value" :overview="overview.data.value" />
      <TerminalPanel id="theses" title="Theses" :more="{ label: 'All theses', to: '/theses' }">
        <dl v-if="thesis.data.value">
          <TerminalFigure
            :label="thesis.data.value.label"
            :value="thesis.data.value.value"
            :sub="thesis.data.value.sub"
            :to="thesis.data.value.to"
            :source="thesis.data.value.source"
            :gap="thesis.data.value.gap"
          />
        </dl>
        <TerminalGap v-else inline :title="EMPTY.notReadable" reason="The theses didn’t load." />
      </TerminalPanel>
    </div>

    <TerminalSubscribeForm />
  </TerminalPage>
</template>
