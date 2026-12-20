<script setup lang="ts">
// Status-page incidents: the per-lab counts first, each lab's API and app groups with
// the agent products a status page names as a component, the monthly history the range control drives, then the
// 90-day list a page at a time with a lab filter, and below them our own hourly
// latency probes and the published rate limits.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Incidents',
    summary:
      'Status-page incidents posted by OpenAI, Anthropic, Google (Gemini and Vertex AI only), xAI, Mistral, and DeepSeek. Counts per lab for 30 days against the 30 before, plus OpenAI’s Dots and xAI’s Grok Bot. Monthly counts since 2023 and the last 90 days’ incidents. Also latency probes and rate limits.',
  },
})

const [{ data: incidents, error }, { data: limits }, { data: probes }] = await Promise.all([
  useFetch<IncidentsData>('/api/incidents'),
  useFetch<LimitsData>('/api/limits'),
  useFetch<ProbesData>('/api/probes'),
])

const site = useSiteContext()

useSeo({
  title: 'Incidents: AI API outages and status-page incidents',
  description:
    'Status-page incidents at the frontier AI labs over the last 90 days, as each vendor posted them, with source feed and fetch time on every row.',
  dateModified: incidents.value?.as_of,
  schema: [
    datasetSchema(site, {
      url: usePageUrl(),
      name: 'Frontier AI lab status-page incidents',
      description:
        'Every incident the frontier AI labs posted to their own status pages. Each has title, impact and status verbatim (impact left blank where a feed publishes none), start and resolution times, and affected components.',
      dateModified: incidents.value?.as_of,
      variableMeasured: ['impact', 'status', 'started_at', 'resolved_at', 'components'],
      distribution: exportDistribution(site, 'incidents', { fullHistory: true }),
    }),
  ],
})

const stamps = useStamps()
const route = useRoute()

const PAGE_SIZE = 25
const ALL = 'all'

/** Labs with an incident in the list, in registry order: the filter offers no empty choice. */
const labItems = computed(() => {
  const seen = new Set(incidents.value?.incidents.map((i) => i.provider))
  return [
    { label: 'All labs', value: ALL },
    ...LABS.filter((l) => seen.has(l)).map((l) => ({ label: LAB_DISPLAY[l], value: l })),
  ]
})

// The filter and page ride in the URL, so a filtered list is a link and renders on the server.
const lab = computed({
  get: () => {
    const q = route.query.lab
    return typeof q === 'string' && isLab(q) ? q : ALL
  },
  set: (value: string) =>
    void navigateTo(
      {
        query: { ...route.query, lab: value === ALL ? undefined : value, page: undefined },
        hash: '#incidents',
      },
      { replace: true },
    ),
})
const filtered = computed(() => {
  const rows = incidents.value?.incidents ?? []
  return lab.value === ALL ? rows : rows.filter((i) => i.provider === lab.value)
})
const page = computed(() => {
  const n = Number(route.query.page)
  const last = Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE))
  return Number.isInteger(n) && n >= 1 ? Math.min(n, last) : 1
})
const shown = computed(() =>
  filtered.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE),
)
const pageLink = (n: number) => ({
  query: { ...route.query, page: n > 1 ? String(n) : undefined },
  hash: '#incidents',
})

/** The monthly history's first year: the chart's title says how far back it reaches. */
// One table: each lab's groups, then any agent product that is not itself a group
// (Dots sits inside ChatGPT; Grok Bot is a group already), then the lab's none row.
const surfaceRows = computed(() => {
  const { surfaces = [], products = [] } = incidents.value ?? {}
  const extra = products.filter(
    (p) => !surfaces.some((s) => s.provider === p.provider && s.display === p.display),
  )
  return surfaces.flatMap((s) =>
    s.surface === 'none' ? [...extra.filter((p) => p.provider === s.provider), s] : [s],
  )
})

const monthlySince = computed(() => incidents.value?.monthly?.months[0]?.slice(0, 4) ?? null)
</script>

<template>
  <TerminalPage
    title="Incidents"
    lede="Every status-page incident, in the vendor’s own words, linked to the incident page it was read from."
    :as-of="incidents?.as_of"
    :error="Boolean(error)"
    error-title="Incidents didn’t load"
    error-body="Try reloading in a minute."
  >
    <template v-if="incidents">
      <TerminalPanel
        id="labs"
        title="By lab"
        :note="`The last ${incidents.window_days} days against the ${incidents.window_days} before, by the vendor’s posted start time. A count is what the vendor chose to post.`"
        :more="{ label: 'How we count incidents', to: '/data#method-incidents' }"
        flush
      >
        <TerminalStrainTable :incidents="incidents" />
      </TerminalPanel>

      <TerminalPanel
        id="surfaces"
        title="API and apps"
        note="Each lab’s incidents by the product group its status page files them under. One that names two groups counts in both, and Dots also counts under ChatGPT."
        flush
      >
        <TerminalIncidentComponents
          :incidents="incidents"
          :rows="surfaceRows"
          label="Group"
          caption="Status-page incidents per lab by API and app group, with the agent products a lab files separately: newest window, prior window, time open, and open now"
        />
      </TerminalPanel>

      <TerminalPanel
        v-if="incidents.monthly"
        id="monthly"
        :title="monthlySince ? `Incidents per month since ${monthlySince}` : 'Incidents per month'"
      >
        <TerminalRangePicker />
        <TerminalIncidentMonths :monthly="incidents.monthly" />
      </TerminalPanel>

      <TerminalGap
        v-if="incidents.incidents.length === 0"
        title="No incidents in the window."
        :reason="`No incident started in the last ${incidents.history_days} days on any feed we check.`"
        :action="{ label: 'Coverage', to: '/data#coverage' }"
      />

      <TerminalPanel
        v-else
        id="incidents"
        :title="`Last ${incidents.history_days} days`"
        :note="`${filtered.length} incidents, newest first, to ${stamps.absolute(incidents.window_to)}.`"
        flush
      >
        <div class="border-b border-default p-3">
          <UFormField label="Lab" class="flex items-center gap-2" :ui="{ label: 'text-sm' }">
            <USelect v-model="lab" :items="labItems" size="sm" class="w-40" />
          </UFormField>
        </div>
        <TerminalIncidentTable
          :caption="`Status-page incidents in the last ${incidents.history_days} days, newest first`"
          :incidents="shown"
        />
        <template v-if="filtered.length > PAGE_SIZE" #foot>
          <span class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <UPagination
              :page="page"
              :to="pageLink"
              :total="filtered.length"
              :items-per-page="PAGE_SIZE"
              :sibling-count="1"
              show-edges
              size="sm"
              aria-label="Incident pages"
              :ui="{ first: 'hidden', last: 'hidden' }"
            />
            <span aria-live="polite">
              {{ (page - 1) * PAGE_SIZE + 1 }}–{{ Math.min(page * PAGE_SIZE, filtered.length) }} of
              {{ filtered.length }}
            </span>
          </span>
        </template>
      </TerminalPanel>
    </template>

    <TerminalPanel
      v-if="probes"
      id="probes"
      title="Measured strain"
      :note="`Our own timed request each hour to each lab’s flagship model, working hours against night, over the last ${probes.window_days} complete days.`"
      flush
    >
      <TerminalProbeStrain :probes="probes" />
      <template #foot>
        <span v-if="probes.since">
          Since <time :datetime="probes.since">{{ stamps.day(probes.since) }}</time>. Every day’s
          reading is at
          <TerminalFileLink to="/api/probes" class="font-mono underline underline-offset-2" />.
        </span>
      </template>
    </TerminalPanel>

    <TerminalPanel
      v-if="limits?.pages.length"
      id="limits"
      title="Published rate limits"
      note="The limits each lab publishes, and when one last changed. Each lab’s page has the full table."
    >
      <TerminalLimitsSummary :limits="limits" />
    </TerminalPanel>
  </TerminalPage>
</template>
