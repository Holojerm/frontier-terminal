<script setup lang="ts">
// Every status-page incident in the last 90 days, newest first, each linked
// to the vendor's own incident page and stamped with the fetch it was read
// from, under the per-lab summary the overview leads with and our own hourly
// latency probes: what each vendor posted beside what we measured. Below the
// list, the monthly counts from before the live feeds, from archived copies.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Incidents',
    summary:
      'Status-page incidents posted by OpenAI, Anthropic, and Google (Gemini / Vertex AI only) over the last 90 days. Each shows impact, status, components, start, and resolution, linked to the vendor’s incident page. The page also shows our own hourly latency probes of each lab’s flagship model, and incidents per month back to 2023 from the Internet Archive’s copies of each lab’s status feed.',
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
</script>

<template>
  <TerminalPage
    range
    title="Incidents"
    lede="Every status-page incident, in the vendor’s own words, linked to the incident page it was read from."
    :as-of="incidents?.as_of"
    :error="Boolean(error)"
    error-title="Incidents didn’t load"
    error-body="Try reloading in a minute."
  >
    <template v-if="incidents">
      <div class="grid gap-6" :class="limits?.pages.length ? 'xl:grid-cols-2' : undefined">
        <TerminalPanel
          id="labs"
          title="By lab"
          :note="`The last ${incidents.window_days} days against the ${incidents.window_days} before. A count is what the vendor chose to post, not an SLA.`"
          flush
        >
          <TerminalStrainTable :incidents="incidents" />
          <template #foot>
            Counted by the vendor’s posted start time, going back from
            <TerminalStamp :at="incidents.window_to" />. Impact and status are in each vendor’s own
            words.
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
      </div>

      <TerminalPanel
        v-if="probes"
        id="probes"
        title="Measured strain"
        :note="`One timed request an hour to each lab’s flagship model. Working hours against night, over the last ${probes.window_days} complete days.`"
        flush
      >
        <TerminalProbeStrain :probes="probes" />
        <template #foot>
          <p>
            We measure this ourselves<template v-if="probes.since">
              and have since
              <time :datetime="probes.since">{{ stamps.date(probes.since) }}</time></template
            >. It’s a reading of strain from one hourly sample. It isn’t utilization, and we haven’t
            shown that it predicts anything. Every day’s reading is at
            <NuxtLink to="/api/probes" external class="font-mono underline underline-offset-2"
              >/api/probes</NuxtLink
            >.
          </p>
          <TerminalSources
            :caveats="[
              { text: probes.method, label: 'method' },
              { text: probes.caveat, label: 'limits of this reading' },
            ]"
          />
        </template>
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
        :note="`${incidents.incidents.length} incidents, newest first, to ${stamps.absolute(incidents.window_to)}.`"
        flush
      >
        <TerminalIncidentTable
          :caption="`Status-page incidents in the last ${incidents.history_days} days, newest first`"
          :incidents="incidents.incidents"
        />
        <template #foot>
          Duration is resolution minus start, as the feed states them. Anthropic’s feed states them
          to the minute and publishes no impact, so its impact reads “not published”.
        </template>
      </TerminalPanel>

      <TerminalPanel
        v-if="incidents.archived"
        id="archived"
        title="Incidents per month, before we read the feeds"
      >
        <TerminalIncidentArchive :archived="incidents.archived" />
      </TerminalPanel>
    </template>
  </TerminalPage>
</template>
