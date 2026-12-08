<script setup lang="ts">
// Status-page incidents: the per-lab counts first, the monthly history the range
// control drives, then the 90-day list a page at a time with a lab filter, and
// below them our own hourly latency probes and the published rate limits.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Incidents',
    summary:
      'Status-page incidents posted by OpenAI, Anthropic, Google (Gemini and Vertex AI only), xAI, Mistral, and DeepSeek: counts per lab for the last 30 days against the 30 before, incidents per month back to 2023 from the Internet Archive’s copies of each feed, and every incident of the last 90 days with impact, status, components, start, and resolution, linked to the vendor’s incident page. Also our own hourly latency probes of each lab’s flagship model and the rate limits each lab publishes.',
  },
})

const [{ data: incidents, error }, { data: limits }, { data: probes }] = await Promise.all([
  useFetch<IncidentsData>('/api/incidents'),
  useFetch<LimitsData>('/api/limits'),
  useFetch<ProbesData>('/api/probes'),
])

const site = useSiteContext()

useSeo({
  title: 'AI API outages and status incidents',
  description:
    'Status-page incidents at the frontier AI labs over the last 90 days, as each vendor posted them, with source feed and fetch time on every row.',
  dateModified: incidents.value?.as_of,
  schema: [
    datasetSchema(site, {
      url: usePageUrl(),
      name: 'Frontier AI lab status-page incidents',
      description:
        'Every incident the frontier AI labs posted to their own status pages: title, impact and status verbatim (impact left blank where a feed publishes none), start and resolution times, and affected components.',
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

/** The archive's first year: the monthly chart's title says how far back it reaches. */
const archiveSince = computed(() => incidents.value?.archived?.months[0]?.slice(0, 4) ?? null)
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
        v-if="incidents.archived"
        id="archived"
        :title="archiveSince ? `Incidents per month since ${archiveSince}` : 'Incidents per month'"
      >
        <template #meta>
          <TerminalRangePicker />
        </template>
        <TerminalIncidentArchive :archived="incidents.archived" />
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
          Since <time :datetime="probes.since">{{ stamps.date(probes.since) }}</time>. Every day’s
          reading is at
          <NuxtLink to="/api/probes" external class="font-mono underline underline-offset-2"
            >/api/probes</NuxtLink
          >.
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
