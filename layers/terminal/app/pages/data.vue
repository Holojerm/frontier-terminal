<script setup lang="ts">
definePageMeta({
  publicPage: {
    changefreq: 'weekly',
    priority: '0.6',
    title: 'Data',
    summary:
      'CSV or JSON downloads of every table, grouped by subject (the labs, companies, infrastructure, track record), each row with its source URL, and each column’s type, unit, and meaning. Methods: how every figure on the site is computed, its window, and its known gaps, one section per page. Every source we read with its last check and caveat, how often we check it, the feed’s own reliability record, and every correction. Tables that grow over time download the last 90 days (CC BY 4.0) by default, and the full history (CC BY-NC 4.0) on request.',
  },
})

const [{ data: coverage, error }, { data: dictionary }, { data: prices }, { data: hiring }] =
  await Promise.all([
    useFetch<CoverageData>('/api/coverage'),
    useFetch<DataDictionary>('/export/dictionary.json'),
    // Only the reach tables ride to the client; the catalog and series stay on the server.
    useFetch<PricesData>('/api/prices', { pick: ['reach'] }),
    useFetch<HiringHistoryData>('/api/hiring/history', { pick: ['reach'] }),
  ])

/** Tables whose dictionary section is open; a download row's Columns link adds its table. */
const openTables = ref<string[]>([])

const refusesAsOf = computed(() =>
  (dictionary.value?.tables ?? []).filter((t) => t.as_of.mode === 'refused').map((t) => t.name),
)

const pageUrl = usePageUrl()
const site = useSiteContext()

// This page is the site's data catalog, so it says so in the graph: one DataCatalog node
// and one Dataset per exportable table, each with its CSV and JSON downloads as
// DataDownload URLs. Dataset has a search index of its own, and it is the type this site
// is. The nodes are built from the same `coverage.exports` the table below renders, so a
// table that stops being listed stops being described and the graph never claims a
// download that 404s.
//
// isBasedOn credits the upstream sources a table is read from, by axis; the tables that
// span every source (snapshots, changes, alerts) credit none rather than all forty.
const TABLE_AXES: Record<string, readonly SourceAxis[]> = {
  prices_latest: ['pricing-catalog', 'pricing-cross-check'],
  jobs_open: ['hiring'],
  incidents: ['status'],
  disclosures: ['disclosures'],
  disclosure_timelines: ['disclosures'],
  filers: ['sec'],
  revenue_facts: ['sec', 'revenue'],
}
const basedOn = (table: string): string[] => {
  const axes = TABLE_AXES[table]
  const urls =
    table === 'recipe_observations'
      ? (coverage.value?.recipes ?? []).map((r) => r.url)
      : axes
        ? (coverage.value?.sources ?? [])
            .filter((s) => !s.derived_from && axes.includes(s.axis))
            .map((s) => s.url)
        : []
  return [...new Set(urls)]
}
const temporalCoverage = openTemporalCoverage(coverage.value?.first_fetched_at)

const datasets = (coverage.value?.exports ?? []).map((table) =>
  datasetSchema(site, {
    url: pageUrl,
    slug: table.name,
    name: `${table.name} (${site.appName})`,
    description: table.description,
    dateModified: coverage.value?.as_of,
    variableMeasured: table.columns,
    rows: table.rows,
    temporalCoverage,
    isBasedOn: basedOn(table.name),
    distribution: [
      { encodingFormat: 'text/csv', contentUrl: `${site.appUrl}/export/${table.name}.csv` },
      {
        encodingFormat: 'application/json',
        contentUrl: `${site.appUrl}/export/${table.name}.json`,
      },
      // The full history is its own download under its own license.
      ...(table.history === 'windowed'
        ? [
            {
              encodingFormat: 'text/csv',
              contentUrl: `${site.appUrl}/export/${table.name}.csv?${HISTORY_PARAM}=full`,
              license: HISTORY_LICENSE.url,
            },
          ]
        : []),
    ],
  }),
)

useSeo({
  title: 'Data',
  description:
    'Every table as CSV or JSON, each row with its source URL, and a dictionary of every column. The last 90 days are CC BY 4.0. The full history is CC BY-NC 4.0.',
  dateModified: coverage.value?.as_of,
  schema: [
    dataCatalogSchema(site, {
      description:
        'Every table behind the terminal as a CSV or JSON download. Tables that grow over time download the last 90 days by default (CC BY 4.0) and the full history on request (CC BY-NC 4.0). Each row has the URL we read it from and when.',
      dateModified: coverage.value?.as_of,
    }),
    ...datasets,
  ],
})

// One list of tables, grouped by subject (data-subjects.ts).
const groups = computed(() => groupBySubject(coverage.value?.exports ?? []))

const jumpLinks = [
  { label: 'Use in a spreadsheet', to: '#spreadsheets' },
  { label: 'Connect an agent', to: '#agents' },
  { label: 'Bulk feed', to: '#bulk' },
  { label: 'Schema versions', to: '#schema' },
]

const mcpUrl = `${site.appUrl}/mcp`

// Three questions: how to take the data, how each figure is worked out, and where it comes
// from and how well we read it. Downloads come first: the coverage table runs to every
// source and would push them out of view.
const tabs = [
  { value: 'downloads', label: 'Downloads' },
  { value: 'methods', label: 'Methods' },
  { value: 'sources', label: 'Sources & reliability' },
]
const stamps = useStamps()
</script>

<template>
  <TerminalPage
    title="Data"
    lede="Every table we hold as a CSV or JSON download, how each figure is worked out, and every source we read. Each row has its source URL and the time we fetched it."
    :as-of="coverage?.as_of"
    :error="Boolean(error)"
    error-title="Row counts didn’t load"
    error-body="The downloads below still work. Only the row counts are missing."
  >
    <TerminalTabs :tabs="tabs">
      <template #downloads>
        <!-- The ways to take the tables in bulk, one click from the top. -->
        <nav aria-label="On this tab" class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <NuxtLink
            v-for="l in jumpLinks"
            :key="l.to"
            :to="l.to"
            class="py-1.5 text-default underline underline-offset-2 hover:text-highlighted"
            >{{ l.label }}</NuxtLink
          >
        </nav>
        <TerminalPanel
          id="dictionary"
          title="Tables"
          note="Every table by subject. Open a subject for its tables and downloads, and a table for its columns."
        >
          <!-- The list hydrates when scrolled into view: the server HTML is already
               complete, and hydrating every download button at load only lengthened the
               first long task. -->
          <LazyTerminalDictionary
            v-model:open="openTables"
            hydrate-on-visible
            :dictionary="dictionary ?? null"
            :groups="groups"
          />
          <template #foot>
            <p>
              The last {{ LICENSE_WINDOW_DAYS }} days are {{ DATA_LICENSE.short }} and older rows
              {{ HISTORY_LICENSE.short }}:
              <NuxtLink to="/license" class="text-primary underline underline-offset-2"
                >the terms and the attribution line</NuxtLink
              >.
            </p>
            <p>
              Data as of the last check<template v-if="coverage?.as_of"
                >,
                <time :datetime="coverage.as_of">{{
                  stamps.absolute(coverage.as_of)
                }}</time></template
              ><span v-else> (none has run yet)</span>. Counts include every row. A sample is 50
              rows. OpenRouter’s terms don’t allow re-serving its rankings as a free API, so
              <span class="font-mono">rankings_daily</span> isn’t exported. The per-lab shares are
              on
              <NuxtLink to="/rankings" class="text-primary underline underline-offset-2"
                >/rankings</NuxtLink
              >.
            </p>
            <p>
              Machine-readable at
              <NuxtLink
                to="/export/dictionary.json"
                external
                class="font-mono text-primary underline underline-offset-2"
                >/export/dictionary.json</NuxtLink
              >
              and
              <NuxtLink
                to="/export/dictionary.csv"
                external
                class="font-mono text-primary underline underline-offset-2"
                >/export/dictionary.csv</NuxtLink
              >, one row per table and column.
            </p>
          </template>
        </TerminalPanel>

        <TerminalPanel
          id="security-master"
          title="Joining to your security master"
          note="One identifier table, and a join column on every table that names a company."
        >
          <div class="flex max-w-3xl flex-col gap-3 text-sm text-default">
            <p v-if="dictionary">{{ dictionary.joining }}</p>
            <p>
              Download
              <NuxtLink
                to="/export/entity_identifiers.csv"
                external
                class="font-mono break-words text-primary underline underline-offset-2"
                >/export/entity_identifiers.csv</NuxtLink
              >
              and
              <NuxtLink
                to="/export/entity_securities.csv"
                external
                class="font-mono break-words text-primary underline underline-offset-2"
                >/export/entity_securities.csv</NuxtLink
              >, or read both at
              <NuxtLink
                to="/api/identifiers"
                external
                class="font-mono text-primary underline underline-offset-2"
                >/api/identifiers</NuxtLink
              >. Each table’s Join on line in the list above names its columns.
            </p>
          </div>
        </TerminalPanel>

        <TerminalPanel
          id="spreadsheets"
          title="Use in a spreadsheet"
          note="Every CSV link above works as a live source. The examples use the latest prices."
        >
          <div class="flex max-w-3xl flex-col gap-3 text-sm text-default">
            <p>
              <strong class="text-highlighted">Google Sheets.</strong> Paste this into a cell.
              Sheets refreshes it about once an hour.
            </p>
            <pre
              class="overflow-x-auto rounded-md border border-default bg-muted p-3 font-mono text-xs text-default"
            ><code>=IMPORTDATA("{{ site.appUrl }}/export/prices_latest.csv")</code></pre>
            <p>
              <strong class="text-highlighted">Excel.</strong> Go to Data, then From Web, and paste
              the CSV link. Excel loads it through Power Query. Refresh it from Data, then Refresh
              All, or set a refresh interval under Query Properties.
            </p>
            <pre
              class="overflow-x-auto rounded-md border border-default bg-muted p-3 font-mono text-xs text-default"
            ><code>{{ site.appUrl }}/export/prices_latest.csv</code></pre>
            <p class="text-muted">
              Swap in any table name from the list above, and add
              <span class="font-mono">?history=full</span> for every row.
            </p>
          </div>
        </TerminalPanel>

        <TerminalPanel
          id="agents"
          title="Connect an agent"
          note="The same queries the pages run, as MCP tools. Read-only, no account, no key."
        >
          <div class="flex max-w-3xl flex-col gap-3 text-sm">
            <p class="text-default">
              Point Claude, ChatGPT, or any MCP client at the endpoint below. Each tool returns the
              same data as the matching API route, with every source URL and fetch time. It shares
              the site’s cache and the same rate limit per IP address.
            </p>
            <pre
              class="overflow-x-auto rounded-md border border-default bg-muted p-3 font-mono text-xs text-default"
            ><code>{{ mcpUrl }}</code></pre>
            <pre
              class="overflow-x-auto rounded-md border border-default bg-muted p-3 font-mono text-xs text-default"
            ><code>claude mcp add --transport http frontier-terminal {{ mcpUrl }}</code></pre>
            <p class="text-muted">
              Start with <span class="font-mono">describe</span> (the site map) or
              <span class="font-mono">get_overview</span> (what moved). Your client lists the rest
              when it connects.
            </p>
          </div>
        </TerminalPanel>

        <TerminalPanel
          id="point-in-time"
          title="Point in time"
          note="What we knew at a given moment, for a backtest."
        >
          <div class="flex max-w-3xl flex-col gap-3 text-sm text-default">
            <p>
              Add <code class="font-mono text-highlighted">?as_of=</code> with an ISO-8601 timestamp
              and a timezone, such as
              <NuxtLink
                to="/api/prices?as_of=2026-10-01T00:00:00Z"
                external
                class="font-mono text-primary underline underline-offset-2"
                >/api/prices?as_of=2026-10-01T00:00:00Z</NuxtLink
              >. You get what we held at that moment. A row counts from when we fetched it. A judged
              alert counts from when the model could have written it, not from the event it
              describes.
            </p>
            <ul class="flex list-disc flex-col gap-1 pl-5">
              <li>
                <span class="font-mono">/api/alerts</span>,
                <span class="font-mono">/api/prices</span>,
                <span class="font-mono">/api/prices/&lt;key&gt;</span>,
                <span class="font-mono">/api/hiring</span>,
                <span class="font-mono">/api/hiring/history</span> and
                <span class="font-mono">/api/revenue</span> rebuild their response and add a
                <span class="font-mono">point_in_time</span> field. It says how the answer was
                rebuilt and lists any keys the change log can’t confirm.
              </li>
              <li>
                Every table above except
                <template v-for="(name, i) in refusesAsOf" :key="name"
                  ><span class="font-mono">{{ name }}</span
                  >{{ i < refusesAsOf.length - 1 ? ', ' : '' }}</template
                >. Tables that only grow are cut at that moment. Tables of current rows are rebuilt
                from the change log and gain an
                <span class="font-mono">as_of_verified</span> column. Each table’s Point in time
                line gives its rule, or why it isn’t supported.
              </li>
              <li>
                Before our first fetch, <span class="font-mono">/api/prices</span> and
                <span class="font-mono">/api/prices/&lt;key&gt;</span> answer from the Internet
                Archive’s copies instead, and <span class="font-mono">point_in_time</span> names the
                copy each lab’s prices came from. That’s when the Archive saw the page, not when we
                knew it. Every other route refuses a date that early.
              </li>
              <li>
                The MCP tools for those routes take an
                <span class="font-mono">as_of</span> argument.
              </li>
            </ul>
            <p class="text-muted">
              Any other route returns a 400 instead of today’s data under an earlier date.
            </p>
          </div>
        </TerminalPanel>

        <TerminalPanel id="feed" title="Feed">
          <p class="text-sm text-default">
            Alerts as an Atom feed at
            <NuxtLink to="/alerts.xml" external class="text-primary underline underline-offset-2">
              /alerts.xml</NuxtLink
            >. Add
            <NuxtLink
              :to="`/alerts.xml?${INFO_FEED_QUERY}`"
              external
              class="font-mono text-primary underline underline-offset-2"
              >?{{ INFO_FEED_QUERY }}</NuxtLink
            >
            for the minor changes, or
            <NuxtLink
              :to="`/alerts.xml?${CRITICAL_FEED_QUERY}`"
              external
              class="font-mono text-primary underline underline-offset-2"
              >?{{ CRITICAL_FEED_QUERY }}</NuxtLink
            >
            for critical alerts only.
          </p>
        </TerminalPanel>

        <!-- Not lazy: its code block is a keyboard tab stop only once mounted. -->
        <TerminalBulkFeed
          :schema-version="dictionary?.schema_version"
          :changelog="dictionary?.changelog ?? []"
        />
      </template>

      <template #methods>
        <TerminalMethods>
          <template #prices>
            <!-- Not lazy: its scroll box gets a keyboard tab stop only once mounted,
                 and with no links in its rows nothing else makes it reachable. -->
            <section
              v-if="prices?.reach?.length"
              id="price-history"
              aria-labelledby="price-history-heading"
              class="scroll-mt-24 space-y-2"
            >
              <h3 id="price-history-heading" class="text-sm text-highlighted">
                How far price history goes back
              </h3>
              <TerminalArchiveReach :reach="prices.reach" flow />
              <p class="text-xs text-muted">
                From the Internet Archive’s copies of each lab’s pricing page. Rows from an archived
                copy are marked on each SKU’s page, in
                <span class="font-mono">/api/prices/&lt;key&gt;</span>, and in the
                <span class="font-mono">archived_prices</span> table.
              </p>
            </section>
          </template>
          <template #hiring>
            <section
              v-if="hiring?.reach?.length"
              id="hiring-history"
              aria-labelledby="hiring-history-heading"
              class="scroll-mt-24 space-y-2"
            >
              <h3 id="hiring-history-heading" class="text-sm text-highlighted">
                How far hiring history goes back
              </h3>
              <TerminalArchiveReach
                :reach="hiring.reach"
                caption="How far back each lab’s hiring history reaches"
                flow
              />
              <p class="text-xs text-muted">
                From the Internet Archive’s copies of each lab’s job board. Open roles per copy, on
                the whole board and per department, are in the
                <span class="font-mono">archived_hiring</span> table and in
                <span class="font-mono">/api/hiring/history</span> (each lab’s
                <span class="font-mono">archived</span> points).
              </p>
            </section>
          </template>
        </TerminalMethods>
      </template>

      <template #sources>
        <TerminalPanel
          id="coverage"
          title="Coverage"
          note="Each source, its last check, its caveat, and the terms we read it under."
          flush
        >
          <TerminalCoveragePanel v-if="coverage" :coverage="coverage" />
          <template #foot> Each label links to the URL we fetched. </template>
        </TerminalPanel>

        <TerminalPanel
          id="latency"
          title="Data latency"
          note="How often we check each kind of source."
        >
          <dl class="grid max-w-3xl gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt class="text-muted">SEC filings</dt>
            <dd class="text-default">
              We check EDGAR every 30 minutes. That covers the full-text search for new S-1s, the
              filings of each company we track, and XBRL (the SEC’s tagged financial data) for each
              company whose total revenue we show. Segment revenue (Google Cloud, inside Alphabet)
              is read from each 10-Q and 10-K every 6 hours.
            </dd>
            <dt class="text-muted">Prices and models</dt>
            <dd class="text-default">
              We read the labs’ model catalogs every 5 minutes and their price lists every 30
              minutes.
            </dd>
            <dt class="text-muted">Status pages and newsrooms</dt>
            <dd class="text-default">
              We read the labs’ status pages and newsroom feeds every 15 minutes.
            </dd>
            <dt class="text-muted">Everything else</dt>
            <dd class="text-default">
              We check every other source, hiring included, every hour. EDGAR and the price lists
              get that check too, so a stuck feed still gets picked up. Daily series (package
              downloads, OpenRouter’s rankings), the Google careers feed and filed documents are
              read every 6 hours.
            </dd>
            <dt class="text-muted">Pages</dt>
            <dd class="text-default">
              Pages refresh within five minutes of a new check. Each page shows the time of the
              check it reflects.
            </dd>
            <dt class="text-muted">Confidential filings</dt>
            <dd class="text-default">
              A confidential draft registration doesn’t appear on EDGAR until the company makes it
              public. We report the public filing when it appears.
            </dd>
          </dl>
        </TerminalPanel>

        <!-- Fetches its own payload (/api/reliability). -->
        <LazyTerminalReliability hydrate-on-visible />

        <TerminalPanel
          id="corrections"
          title="Corrections"
          note="Every fix that changed or restored a published number. History is never rewritten."
        >
          <ul class="max-w-3xl space-y-3 text-sm">
            <li v-for="c in CORRECTIONS" :key="c.on + c.area">
              <p class="text-muted">
                <time class="font-mono" :datetime="c.on">{{ stamps.day(c.on) }}</time> ·
                {{ c.area }}
              </p>
              <p class="text-default">
                {{ c.what }}
                <a
                  :href="c.fix"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-primary underline underline-offset-2"
                  >The fix</a
                >
              </p>
            </li>
          </ul>
        </TerminalPanel>
      </template>
    </TerminalTabs>
  </TerminalPage>
</template>
