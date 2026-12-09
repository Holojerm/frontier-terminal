<script setup lang="ts">
// The hiring axis over time: open roles per lab per day, reconstructed by undoing the
// change log backwards from each board's current listing.

const watchlist = useWatchlist()

const NO_DEPARTMENT = '(no department)'

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Hiring',
    summary:
      'Open roles per day at OpenAI, Anthropic, and xAI, rebuilt from each job board’s changes. Also infrastructure hiring per lab, data-center hiring at the listed neoclouds, miners and chipmakers, and the department mix against 30 days ago. Open roles go back to 2023 in Internet Archive copies.',
  },
})

const [{ data: hiring, error }, { data: pay }, { data: power }, { data: listed }] =
  await Promise.all([
    // The archived copies' departments stay in the API and the export; this
    // page draws only their totals and infrastructure counts.
    useFetch<HiringHistoryData>('/api/hiring/history', { transform: slimArchive }),
    useFetch<PayData>('/api/pay'),
    useFetch<DataCentersData>('/api/datacenters'),
    useFetch<ListedHiringData>('/api/hiring/listed'),
  ])

useSeo({
  title: 'Hiring: AI lab open roles over time',
  description:
    'Open roles over time at the frontier AI labs, per day and per department, reconstructed from each job board’s change log with the source URL behind every count.',
  dateModified: hiring.value?.as_of,
})

const stamps = useStamps()

const boards = computed(() =>
  (hiring.value?.providers ?? []).filter((p) => p.feed === 'ok' && p.dates.length > 0),
)

// One x axis across the boards: the union of their dates, with null where a board
// was not read. A lab that changed boards (xAI) runs from the board it left.
const chart = computed(() => {
  const live = boards.value.map((p) => ({ p, s: liveHiringSeries(p) }))
  const dates = [...new Set(live.flatMap(({ s }) => s.dates))].sort()
  return {
    x: dates,
    series: live.map(({ p, s }) => {
      const at = new Map(s.dates.map((d, i) => [d, s.total[i]!]))
      return { id: p.provider, label: p.display, values: dates.map((d) => at.get(d) ?? null) }
    }),
  }
})

// Each lab since 2023: the Internet Archive's copies of its board, then our reads, as
// one history (hiring-joined.ts). The reader's starred labs first, for every per-lab
// card on the page.
const labsFirst = computed(() => watchlist.first(hiring.value?.providers ?? [], (p) => p.provider))
const archivedBoards = computed(() => labsFirst.value.filter((p) => p.archived.length > 0))
const infraOf = (a: ArchivedHiringPoint) => archivedClusterRoles(a)
const since = computed(
  () =>
    new Map(
      archivedBoards.value.map((p) => {
        const gaps = hiring.value?.reach.find((r) => r.provider === p.provider)?.gaps
        const s = hiringSince(p, gaps)
        const view = {
          x: s.x,
          first: s.x[0]!,
          last: s.x.at(-1)!,
          series: [
            { id: 'total', label: 'Open roles', values: s.total },
            ...(s.cluster.some((v) => v !== null)
              ? [{ id: 'infra', label: 'Infrastructure', values: s.cluster }]
              : []),
          ],
          mark: s.live_from ? { at: s.live_from, label: 'Daily reads' } : undefined,
          title: s.live_from
            ? `Open roles on the ${p.display} job board: Internet Archive copies from ${stamps.day(s.x[0]!)}, then our daily reads from ${stamps.day(s.live_from)} to ${stamps.day(s.x.at(-1)!)}`
            : `Open roles on the Internet Archive’s copies of the ${p.display} job board, ${stamps.day(s.x[0]!)} to ${stamps.day(s.x.at(-1)!)}`,
        }
        return [p.provider, view] as const
      }),
    ),
)
const archivedColumns: TableColumn[] = [
  { key: 'at', label: 'Copy of', class: 'font-mono whitespace-nowrap' },
  { key: 'total', label: 'Open roles', numeric: true },
  { key: 'infra', label: 'Infra', numeric: true },
  { key: 'source', label: 'Source', keep: true },
]

// The change log's count and span, once it has both; a board with no change yet has neither.
const logNote = computed(() => {
  const log = hiring.value?.log
  return log && log.changes > 0 && log.from && log.to
    ? `${count(log.changes)} recorded job changes, ${stamps.day(log.from)} to ${stamps.day(log.to)}.`
    : 'No job changes recorded yet. Each board shows only its current listing.'
})

// Rows that held still say nothing; hide them unless asked.
const movedOnly = ref(true)
const compareRows = (p: HiringHistoryProvider) =>
  (p.compare?.departments ?? []).filter((d) => !movedOnly.value || d.now !== d.then)
const unchanged = (p: HiringHistoryProvider) =>
  (p.compare?.departments ?? []).filter((d) => d.now === d.then).length

const dailyColumns = computed<TableColumn[]>(() => [
  { key: 'date', label: 'Date', class: 'font-mono' },
  ...chart.value.series.map((x) => ({ key: x.id, label: x.label, numeric: true })),
])
const dailyRows = computed(() =>
  chart.value.x.map((date, i) => ({
    date,
    // A day before a board's record starts has no count: the cell is left empty (null).
    ...Object.fromEntries(
      chart.value.series.map((x) => {
        const v = x.values[i]
        return [x.id, v === null || v === undefined ? null : count(v)]
      }),
    ),
  })),
)

// Labs with no public board: one line in the department tab, not a card each.
const fed = computed(() => labsFirst.value.filter((p) => !feedGap('hiring', p)))
const unfed = computed(() => labsFirst.value.filter((p) => feedGap('hiring', p)))

// Four questions, one tab each: how many roles, what is being built, which
// teams moved, and what the roles pay.
const tabs = computed(() => [
  { value: 'openings', label: 'Openings' },
  { value: 'infrastructure', label: 'Infrastructure' },
  { value: 'departments', label: 'Departments' },
  ...(pay.value?.boards.length ? [{ value: 'pay', label: 'Pay' }] : []),
])

const deptColumns = (p: HiringHistoryProvider): TableColumn[] => [
  { key: 'department', label: 'Department', class: 'max-w-48 truncate text-default' },
  {
    key: 'then',
    label: p.compare?.at ? stamps.day(p.compare.at) : 'Then',
    numeric: true,
    class: 'text-muted',
  },
  { key: 'now', label: 'Now', numeric: true },
  { key: 'delta', label: 'Δ', numeric: true, class: 'text-highlighted' },
]
</script>

<template>
  <TerminalPage
    range
    title="Hiring"
    method="hiring"
    lede="Open roles per day for each lab, from its own job board."
    :as-of="hiring?.as_of"
    :error="Boolean(error)"
    error-title="Hiring history didn’t load"
    error-body="We won’t show an old number in its place. Try reloading in a minute."
  >
    <TerminalTabs v-if="hiring" :tabs="tabs">
      <template #openings>
        <TerminalPanel
          id="labs"
          title="By lab"
          note="Open roles per board, infrastructure roles, and the department that changed most."
          flush
        >
          <TerminalHiringSummary :history="hiring" />
        </TerminalPanel>

        <TerminalPanel
          id="series"
          title="Open roles over time"
          :note="logNote"
        >
          <TerminalLineChart
            v-if="chart.series.length && chart.x.length > 1"
            :x="chart.x"
            :series="chart.series"
            :format="count"
            :x-label="dayLabel"
            :point-label="stamps.day"
            :title="`Open roles per day at ${chart.series.map((s) => s.label).join(', ')} from ${stamps.day(chart.x[0]!)} to ${stamps.day(chart.x.at(-1)!)}`"
          />
          <TerminalGap
            v-else
            title="No series to draw yet."
            reason="A line needs two days of a board’s listing."
            :action="{ label: 'See coverage', to: '/data#coverage' }"
          />

          <TerminalExpand
            v-if="chart.x.length > 1"
            show="Show the daily table"
            hide="Hide the daily table"
          >
            <TerminalTable
              caption="Open roles at the end of each day, per lab"
              :columns="dailyColumns"
              :rows="dailyRows"
              :row-key="(r) => r.date"
              nested
            >
              <template #cell-date="{ row: r }">{{ stamps.day(r.date) }}</template>
            </TerminalTable>
          </TerminalExpand>
        </TerminalPanel>

        <TerminalPanel
          v-if="archivedBoards.length"
          id="archived"
          title="Each lab since 2023"
          :more="{ label: 'How far back each board goes', to: '/data#hiring-history' }"
          note="Open roles on the Internet Archive’s weekly copies of each lab’s job board, then on our daily reads of it."
        >
          <div class="grid gap-3 lg:grid-cols-2">
            <TerminalCard
              v-for="p in archivedBoards"
              :id="`archived-${p.provider}`"
              :key="p.provider"
              :title="p.display"
            >
              <template #meta>
                <TerminalCaveatMark
                  v-if="p.archive_caveat"
                  label="about these copies"
                  :text="p.archive_caveat"
                />
                <TerminalCaveatMark v-if="p.caveat" label="blended board" :text="p.caveat" />
                <span>
                  <span class="font-mono">{{ stamps.day(since.get(p.provider)!.first) }}</span> to
                  <span class="font-mono">{{ stamps.day(since.get(p.provider)!.last) }}</span>
                </span>
              </template>
              <TerminalLineChart
                v-if="since.get(p.provider)!.x.length > 1"
                :x="since.get(p.provider)!.x"
                :series="since.get(p.provider)!.series"
                :mark="since.get(p.provider)!.mark"
                :format="count"
                :x-label="monthYear"
                :point-label="stamps.day"
                :title="since.get(p.provider)!.title"
              />
              <TerminalExpand show="Show the archived copies" hide="Hide the archived copies">
                <TerminalTable
                  :caption="`Open roles on each Internet Archive copy of the ${p.display} job board`"
                  :columns="archivedColumns"
                  :rows="p.archived"
                  :row-key="(a) => `${a.source_id}:${a.at}`"
                  nested
                >
                  <template #cell-at="{ row: a }">{{ stamps.day(a.at) }}</template>
                  <template #cell-total="{ row: a }">{{ count(a.total) }}</template>
                  <template #cell-infra="{ row: a }">
                    <span v-if="infraOf(a) !== null">{{ count(infraOf(a)!) }}</span>
                    <TerminalGap
                      v-else
                      inline
                      :title="EMPTY.notDisclosed"
                      :reason="
                        a.clusters?.length
                          ? CLUSTER_UNLABELED_GAP.reason
                          : 'This archived copy lists only the board’s total.'
                      "
                    />
                  </template>
                  <template #cell-source="{ row: a }">
                    <TerminalProvenanceTag
                      :source-url="a.source_url"
                      :fetched-at="a.fetched_at"
                      label="Internet Archive"
                    />
                  </template>
                </TerminalTable>
              </TerminalExpand>
            </TerminalCard>
          </div>
          <template #foot>
            Sources: copies of each job board in the
            <a
              href="https://web.archive.org/"
              target="_blank"
              rel="noopener noreferrer"
              class="py-1.5 underline underline-offset-2 hover:text-default"
              >Internet Archive</a
            >, then the boards themselves.
          </template>
        </TerminalPanel>
      </template>

      <template #infrastructure>
        <TerminalPanel
          id="buildout"
          title="Physical-infrastructure buildout"
          note="Data-center, facilities, energy, construction, compute, and hardware roles per lab per day."
        >
          <TerminalBuildoutPanel :history="hiring" />
        </TerminalPanel>

        <TerminalPanel
          v-if="listed?.boards.length"
          id="listed"
          title="Listed companies"
          note="Open roles at the neoclouds, miners and chipmakers around the labs, and Google’s data-center roles."
        >
          <TerminalListedHiring :data="listed" />
        </TerminalPanel>

        <TerminalPanel
          v-if="power?.snapshot"
          id="power"
          title="Data-center power"
          note="Epoch AI’s estimate of the power each lab’s data centers draw."
          :more="{ label: 'Every site', to: '/power#sites' }"
        >
          <TerminalDataCenterPower :data="power" />
        </TerminalPanel>
      </template>

      <template #departments>
        <TerminalPanel
          id="departments"
          title="Department mix, now against earlier"
          :note="`Open roles by department, now against ${hiring.window_days} days ago or the first day on record.`"
        >
          <UCheckbox v-model="movedOnly" label="Only departments that moved" />
          <div class="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            <TerminalCard
              v-for="p in fed"
              :id="p.provider"
              :key="p.provider"
              :title="p.display"
              :sources="p.sources"
            >
              <template #meta>
                <TerminalCaveatMark v-if="p.caveat" label="blended board" :text="p.caveat" />
                <span v-if="p.compare">
                  <span class="font-mono text-highlighted">{{ count(p.compare.total_now) }}</span>
                  open,
                  <span class="font-mono">{{
                    signed(p.compare.total_now - p.compare.total_then)
                  }}</span>
                  since {{ stamps.day(p.compare.at) }}
                </span>
              </template>

              <template v-if="p.compare">
                <p v-if="compareRows(p).length === 0" class="text-xs text-muted">
                  No department changed. {{ unchanged(p) }} unchanged.
                </p>
                <TerminalTable
                  v-else
                  :caption="`${p.display} open roles by department, then and now`"
                  :columns="deptColumns(p)"
                  :rows="
                    compareRows(p).map((d) => ({
                      ...d,
                      delta: d.now === d.then ? '±0' : signed(d.now - d.then),
                    }))
                  "
                  :row-key="(d) => d.department"
                  nested
                >
                  <template #cell-department="{ row: d }">
                    <span :title="d.department">{{ boardLabel(d.department) }}</span>
                  </template>
                </TerminalTable>
                <p
                  v-if="movedOnly && compareRows(p).length && unchanged(p)"
                  class="text-xs text-muted"
                >
                  {{ unchanged(p) }} unchanged hidden.
                </p>
                <p
                  v-if="p.join_from && p.compare.at < p.join_from.slice(0, 10)"
                  class="text-xs text-muted"
                >
                  We have departments from {{ stamps.absolute(p.join_from) }} on. Earlier rows show
                  “{{ NO_DEPARTMENT }}”.
                </p>
                <p
                  v-if="p.baseline_at && p.series_from && p.baseline_at > p.series_from"
                  class="text-xs text-muted"
                >
                  Rows before our first check on {{ stamps.absolute(p.baseline_at) }} are imported
                  history, shown as they stand today.
                </p>
              </template>
            </TerminalCard>
          </div>
          <p v-if="unfed.length" class="flex flex-wrap gap-x-6 gap-y-1 text-xs">
            <span v-for="p in unfed" :id="p.provider" :key="p.provider">
              <span class="mr-1 text-default">{{ p.display }}</span>
              <TerminalGap inline v-bind="feedGap('hiring', p)!" />
            </span>
          </p>
        </TerminalPanel>
      </template>

      <template #pay>
        <TerminalPanel
          v-if="pay?.boards.length"
          id="pay"
          title="Posted pay"
          note="The median midpoint of the US salary bands each board posts, for all roles, for research, and for software engineering."
        >
          <TerminalPayTable :pay="pay" />
        </TerminalPanel>
      </template>
    </TerminalTabs>
  </TerminalPage>
</template>
