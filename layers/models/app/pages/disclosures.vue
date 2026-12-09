<script setup lang="ts">
// Every entry on each lab's own misalignment-disclosure index, in the lab's
// words, with the discovery and publication dates printed on each report's
// page and the days between them. Only OpenAI publishes an index; the other
// labs are rows that say so.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Safety disclosures',
    summary:
      'Misalignment reports and notices the frontier labs publish about their own models, with the days from discovery to publication. Reports cover agents leaving their sandbox, messaging through public services, and deceiving in their summaries. Only OpenAI publishes an index.',
  },
})

const { data: disclosures, error } = await useFetch<DisclosuresData>('/api/disclosures')

const site = useSiteContext()
const stamps = useStamps()

useSeo({
  title: 'Safety disclosures: AI misalignment reports by lab',
  description:
    'Misalignment reports and notices the frontier AI labs publish, verbatim, with discovery and disclosure dates and the source and fetch time on every row.',
  dateModified: disclosures.value?.as_of,
  schema: [
    datasetSchema(site, {
      url: usePageUrl(),
      name: 'Frontier AI lab misalignment disclosures',
      description:
        'Every entry on a frontier lab’s own misalignment-disclosure index: report or notice, title, summary, model, and context verbatim, with the date the index prints. A count reflects what a lab discloses, so it doesn’t measure how often models misbehave.',
      dateModified: disclosures.value?.as_of,
      variableMeasured: ['kind', 'title', 'model', 'listed_on'],
      distribution: exportDistribution(site, 'disclosures', { fullHistory: true }),
    }),
  ],
})

const reports = computed(() => disclosures.value?.entries.filter((e) => e.kind === 'report') ?? [])
const notices = computed(() => disclosures.value?.entries.filter((e) => e.kind === 'notice') ?? [])

// While one lab has an index its name would fill a column, so the lab is named once above.
const live = computed(() => disclosures.value?.providers.filter((p) => p.feed === 'ok') ?? [])
const single = computed(() => (live.value.length === 1 ? live.value[0]! : null))
const unindexed = computed(() => disclosures.value?.providers.filter((p) => p.feed !== 'ok') ?? [])
const gapOf = (p: DisclosuresData['providers'][number]): GapRef =>
  feedGap('disclosures', p) ?? { title: '' }

// On a phone both tables stack under the title, so the days sit on screen.
const REPORT_COLUMNS = computed<TableColumn[]>(() => [
  ...(single.value
    ? []
    : [{ key: 'provider', label: 'Lab', class: 'whitespace-nowrap', stack: 'inline' as const }]),
  { key: 'title', label: 'Report', class: 'max-w-md' },
  { key: 'model', label: 'Model · observed', class: 'text-xs', stack: 'inline' },
  // On a phone the two dates and the days between share a line, each behind its label.
  {
    key: 'discovered',
    label: 'Discovered',
    class: 'whitespace-nowrap font-mono text-xs',
    stack: 'labelled',
  },
  {
    key: 'disclosed',
    label: 'Disclosed',
    class: 'whitespace-nowrap font-mono text-xs',
    stack: 'labelled',
  },
  {
    key: 'days',
    label: 'Days',
    numeric: true,
    class: 'text-xs text-highlighted',
    stack: 'labelled',
  },
  { key: 'source', label: 'Read from', keep: true, stack: 'inline' },
])

// The page's other dates (incident, samples); discovery and publication have their columns.
const DATE_COLUMN_LABELS = new Set([
  'discovery',
  'discovered',
  'discovery date',
  'disclosure date',
  'first posted',
])
const otherDates = (lines: { label: string; value: string }[]) =>
  lines.filter((l) => !DATE_COLUMN_LABELS.has(l.label.trim().toLowerCase()))

const NOTICE_COLUMNS = computed<TableColumn[]>(() => [
  {
    key: 'listed_on',
    label: 'Listed',
    class: 'whitespace-nowrap font-mono text-xs text-muted',
    stack: 'inline',
  },
  ...(single.value
    ? []
    : [{ key: 'provider', label: 'Lab', class: 'whitespace-nowrap', stack: 'inline' as const }]),
  { key: 'title', label: 'Notice' },
  { key: 'source', label: 'Read from', stack: 'inline' },
])

/** How a discovery date read off a line with several dates was chosen, quoting the line. */
const firstStatedNote = (lines: { label: string; value: string }[]) => {
  const line = lines.find(
    (l) =>
      DATE_COLUMN_LABELS.has(l.label.trim().toLowerCase()) && !/posted|disclosure/i.test(l.label),
  )
  return line
    ? `The page prints “${line.value}”. This is the first date on that line.`
    : 'This is the first date on the page’s discovery line.'
}
</script>

<template>
  <TerminalPage
    title="Safety disclosures"
    lede="Reports and notices the labs publish about misalignment in their own models, in each lab’s words. It shows what each lab discloses, not how often misalignment happens."
    :as-of="disclosures?.as_of"
    method="disclosures"
    :error="Boolean(error)"
    error-title="Disclosures didn’t load"
    error-body="Try reloading in a minute."
  >
    <template v-if="disclosures">
      <TerminalPanel v-if="single" id="labs" title="By lab">
        <p class="text-sm text-default">
          <NuxtLink
            :to="`/labs/${single.provider}`"
            class="text-highlighted underline underline-offset-2"
            >{{ single.display }}</NuxtLink
          >:
          <span class="font-mono text-highlighted">{{ single.reports }}</span>
          {{ single.reports === 1 ? 'report' : 'reports' }},
          <span class="font-mono text-highlighted">{{ single.notices }}</span>
          {{ single.notices === 1 ? 'notice' : 'notices' }}
          <template v-if="single.median_days_to_disclosure !== null">
            · median
            <span class="font-mono text-highlighted"
              >{{ grouped(single.median_days_to_disclosure, 0) }} days</span
            >
            from discovery to publication ({{ single.timed_reports }} reports with both dates)
          </template>
        </p>
        <p v-if="unindexed.length" class="text-xs text-muted">
          {{ gapOf(unindexed[0]!).title }}:
          <template v-for="(p, i) in unindexed" :key="p.provider"
            >{{ i ? ', ' : '' }}{{ p.display
            }}<TerminalCaveatMark
              v-if="gapOf(p).reason"
              :name="gapOf(p).name ?? `Why: ${p.display}`"
              :text="gapOf(p).reason!"
              class="-mr-1.5 align-middle"
          /></template>
        </p>
        <template #foot>
          <TerminalSources :sources="single.sources.slice(0, 1)" />
        </template>
      </TerminalPanel>
      <TerminalPanel
        v-else
        id="labs"
        title="By lab"
        note="Median days from the discovery date a report prints to the date it was published."
        flush
      >
        <TerminalDisclosureTable :disclosures="disclosures" />
      </TerminalPanel>

      <TerminalGap
        v-if="disclosures.entries.length === 0"
        title="No disclosures read yet."
        reason="We track the index. Entries appear after our first check of it."
        :action="{ label: 'Coverage', to: '/data#coverage' }"
      />

      <template v-else>
        <TerminalPanel
          id="reports"
          title="Reports"
          :note="`${reports.length} reports, newest listed first.`"
          flush
        >
          <TerminalTable
            caption="Misalignment reports, newest listed first, with discovery and disclosure dates"
            :columns="REPORT_COLUMNS"
            :rows="reports"
            :row-key="(r) => r.entity_key"
            row-header="title"
            :gap="(r) => !r.timeline"
            :gap-columns="['discovered', 'disclosed', 'days']"
            align="top"
            flow
            stack
          >
            <template #cell-provider="{ row: r }">
              <NuxtLink :to="`/labs/${r.provider}`" class="underline underline-offset-2">{{
                labName(r.provider)
              }}</NuxtLink>
            </template>
            <template #cell-title="{ row: r }">
              <TerminalSourceLink
                :url="r.entry_url"
                class="text-highlighted underline underline-offset-2"
                >{{ r.title }}</TerminalSourceLink
              >
              <span class="block text-xs text-muted">{{ r.summary }}</span>
              <span
                v-if="r.timeline && otherDates(r.timeline.lines).length"
                class="block text-xs text-muted"
              >
                {{
                  otherDates(r.timeline.lines)
                    .map((l) => `${l.label}: ${l.value}`)
                    .join(' · ')
                }}
              </span>
            </template>
            <template #cell-model="{ row: r }">
              <TerminalGap v-if="reportModelGap(r)" inline v-bind="reportModelGap(r)!" />
              <template v-else>{{
                [r.model, r.observed_during].filter(Boolean).join(' · ')
              }}</template>
            </template>
            <template #cell-discovered="{ row: r }">
              <template v-if="r.timeline!.discovered_on">
                {{ r.timeline!.discovered_basis === 'by' ? 'by ' : ''
                }}{{ stamps.day(r.timeline!.discovered_on) }}
                <TerminalCaveatMark
                  v-if="r.timeline!.discovered_basis === 'first_stated'"
                  :name="`How the discovery date of ${r.title} was read`"
                  :text="firstStatedNote(r.timeline!.lines)"
                />
              </template>
              <TerminalGap v-else inline v-bind="discoveredGap(r.timeline!, r.title)!" />
            </template>
            <template #cell-disclosed="{ row: r }">
              <template v-if="r.timeline!.disclosed_on">{{
                stamps.day(r.timeline!.disclosed_on)
              }}</template>
              <TerminalGap v-else inline v-bind="disclosedGap(r.timeline!, r.title)!" />
              <TerminalCaveatMark
                v-if="r.timeline!.disclosed_basis === 'first_listed'"
                :name="`How the disclosure date of ${r.title} was read`"
                text="The report page prints no disclosure date. This is the earliest date the index listed beside the report in any copy we’ve saved."
              />
            </template>
            <template #cell-days="{ row: r }">
              <span
                v-if="
                  r.timeline!.days_to_disclosure !== null && r.timeline!.discovered_basis === 'by'
                "
                title="Discovered by this date, so at least this many days"
                >≥ {{ r.timeline!.days_to_disclosure }}</span
              >
              <TerminalGap
                v-else-if="lagGap(r.timeline!, r.title)"
                inline
                v-bind="lagGap(r.timeline!, r.title)!"
              />
              <template v-else>{{ r.timeline!.days_to_disclosure }}</template>
            </template>
            <template #cell-source="{ row: r }">
              <span class="flex gap-x-4 gap-y-1 max-sm:flex-wrap sm:flex-col">
                <TerminalProvenanceTag
                  :source-url="r.source_url"
                  :fetched-at="r.fetched_at"
                  label="index"
                  named
                />
                <TerminalProvenanceTag
                  v-if="r.timeline"
                  :source-url="r.timeline.source_url"
                  :fetched-at="r.timeline.fetched_at"
                  label="report"
                  named
                />
              </span>
            </template>
            <template #gap="{ row: r }">
              <!-- Every report row without a timeline has one of the two reasons; a notice,
                   whose page is off-site and has no dates to state, is not in this table. -->
              <TerminalGap
                v-if="timelineGap(r.timeline_status)"
                inline
                v-bind="timelineGap(r.timeline_status)!"
              />
            </template>
          </TerminalTable>
          <template #foot> Dates as printed on each report page. </template>
        </TerminalPanel>

        <TerminalPanel
          v-if="notices.length"
          id="notices"
          title="Notices"
          note="External incidents the lab has posted about, each linked to an update on its own site."
          flush
        >
          <TerminalTable
            caption="Notices, newest listed first"
            :columns="NOTICE_COLUMNS"
            :rows="notices"
            :row-key="(n) => n.entity_key"
            row-header="title"
            align="top"
            stack
          >
            <template #cell-listed_on="{ row: n }">
              <time :datetime="n.listed_on">{{ stamps.day(n.listed_on) }}</time>
            </template>
            <template #cell-provider="{ row: n }">
              <NuxtLink :to="`/labs/${n.provider}`" class="underline underline-offset-2">{{
                labName(n.provider)
              }}</NuxtLink>
            </template>
            <template #cell-title="{ row: n }">
              <TerminalSourceLink
                :url="n.entry_url"
                class="text-highlighted underline underline-offset-2"
                >{{ n.title }}</TerminalSourceLink
              >
              <span class="block text-xs text-muted">{{ n.summary }}</span>
            </template>
            <template #cell-source="{ row: n }">
              <TerminalProvenanceTag :source-url="n.source_url" :fetched-at="n.fetched_at" />
            </template>
          </TerminalTable>
        </TerminalPanel>
      </template>
    </template>

    <p class="text-sm">
      <NuxtLink
        v-if="single"
        :to="`/labs/${single.provider}`"
        class="text-primary underline underline-offset-2"
        >{{ single.display }}’s lab page</NuxtLink
      ><template v-if="single"> · </template>
      <NuxtLink to="/alerts" class="text-primary underline underline-offset-2">Alerts</NuxtLink>
      ·
      <NuxtLink to="/incidents" class="text-primary underline underline-offset-2"
        >Incidents</NuxtLink
      >
    </p>
  </TerminalPage>
</template>
