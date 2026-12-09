<script setup lang="ts">
// Complete ISO weeks over every stored day, one chart per package on its own y-axis (levels
// don't compare; see DownloadsTable). A partial week breaks the line instead of reading as
// a drop. A line starts at the package's first release (npm) or first day in ClickPy (PyPI);
// the line under the charts gives each registry's first week.
//
// `measure`: raw weekly totals, npm ÷ the control basket (normalized), or each core SDK's
// share of its registry's tracked SDKs. The ratios stay fair on a week missing a day, so
// they break only under MIN_RATIO_DAYS. Shares share one y-axis top.

import type { AdoptionData } from '../../../shared/utils/adoption-views'

const props = withDefaults(
  defineProps<{
    downloads: AdoptionData['downloads']
    caveat: string
    /** 'sdk' or 'agent' to show one kind. */
    kind?: 'sdk' | 'agent'
    measure?: 'raw' | 'normalized' | 'share'
  }>(),
  { kind: undefined, measure: 'raw' },
)

const MIN_RATIO_DAYS = 4

const stamps = useStamps()

const weekLabel = (d: string) => `Week of ${stamps.day(d)}`

interface Week {
  week: string
  days: number
  value: number
  /** Drawn: a full raw week, or a ratio week with MIN_RATIO_DAYS. */
  drawn: boolean
}

const weeksOf = (d: AdoptionData['downloads'][number]): Week[] => {
  if (props.measure === 'raw')
    return d.weekly.map((w) => ({ week: w.week, days: w.days, value: w.total, drawn: !w.partial }))
  const ratio: AdoptionRatioWeek[] = props.measure === 'share' ? d.share : d.normalized
  return ratio.map((w) => ({ ...w, drawn: w.days >= MIN_RATIO_DAYS }))
}

const format = computed(() => (props.measure === 'share' ? sharePct : count))
const tick = computed(() => (props.measure === 'share' ? sharePct : compactCount))
const what = computed(() =>
  props.measure === 'share'
    ? 'share of tracked SDK downloads'
    : props.measure === 'normalized'
      ? 'downloads against npm'
      : 'downloads',
)

const packages = computed(() =>
  props.downloads
    .filter((d) => !props.kind || d.kind === props.kind)
    .map((d) => {
      const weeks = weeksOf(d)
      const drawn = weeks.filter((w) => w.drawn)
      return { ...d, weeks, newest: drawn.at(-1) ?? null }
    })
    .filter((d) => d.weeks.length > 0)
    // A package with no drawn week yet sorts last.
    .sort((a, b) => (b.newest ? b.newest.value : -1) - (a.newest ? a.newest.value : -1)),
)

const yMax = computed(() =>
  props.measure === 'share'
    ? Math.max(...packages.value.flatMap((p) => p.weeks.filter((w) => w.drawn).map((w) => w.value)))
    : undefined,
)

const charts = computed(() =>
  packages.value.map((p) => {
    const x = weekColumns(p.weeks[0]!.week, p.weeks.at(-1)!.week)
    const values =
      props.measure === 'raw'
        ? weekValues(p.weekly, x)
        : (() => {
            const at = new Map(p.weeks.map((w) => [w.week, w]))
            return x.map((c) => (at.get(c)?.drawn ? at.get(c)!.value : null))
          })()
    const headline: Measured = p.newest
      ? { value: tick.value(p.newest.value), gap: null }
      : { value: null, gap: NO_FULL_WEEK_GAP }
    return { ...p, x, headline, series: [{ id: p.recipe_id, label: p.package, values }] }
  }),
)

/** Where each registry's lines start, for the registries shown. */
const starts = computed(() => {
  const first = (r: 'npm' | 'PyPI') =>
    packages.value
      .filter((p) => p.registry === r)
      .map((p) => p.weeks[0]!.week)
      .sort()[0] ?? null
  return { npm: first('npm'), pypi: first('PyPI') }
})

const columns = computed<TableColumn[]>(() => [
  { key: 'week', label: 'Week of', class: 'font-mono whitespace-nowrap' },
  ...packages.value.map((p) => ({
    key: p.recipe_id,
    label: p.package,
    hint: p.registry,
    numeric: true,
  })),
])

const weekText = (w: Week) =>
  w.days < 7 ? `${format.value(w.value)} (${w.days} of 7 days)` : format.value(w.value)

// A week before a package's first has no cell: its history starts later (weekCell).
const rows = computed(() => {
  const weeks = [...new Set(packages.value.flatMap((p) => p.weeks.map((w) => w.week)))].sort()
  return weeks.reverse().map((week) => ({
    week,
    cells: Object.fromEntries(
      packages.value.map((p) => [p.recipe_id, weekCell(p.weeks, week, weekText)]),
    ),
  }))
})

const sources = computed(() =>
  packages.value.flatMap((p) => (p.source ? [p.source] : [])).slice(0, 2),
)

const caveatLabel = computed(() =>
  props.measure === 'share'
    ? 'tracked SDKs only'
    : props.measure === 'normalized'
      ? 'against all of npm'
      : 'downloads, not users',
)

const caption = computed(() => {
  const unit =
    props.measure === 'share'
      ? 'SDK share of tracked SDK downloads'
      : props.measure === 'normalized'
        ? 'SDK downloads against npm'
        : props.kind === 'agent'
          ? 'Coding-agent package downloads'
          : 'SDK downloads'
  return `${unit} per week, newest first`
})
</script>

<template>
  <div class="space-y-4">
    <TerminalGap
      v-if="packages.length === 0"
      title="No complete week on record yet."
      reason="A week shows once its Sunday is in the registry’s data."
    />
    <template v-else>
      <TerminalChartGrid
        v-slot="{ item: c }"
        :items="charts"
        :item-key="(c) => c.recipe_id"
        noun="package"
      >
        <section :id="`${measure === 'raw' ? 'weekly' : measure}-${c.recipe_id}`" class="space-y-1">
          <h3 class="flex items-baseline justify-between gap-2 text-sm">
            <span class="min-w-0 truncate">
              <TerminalSourceLink
                v-if="c.source"
                :url="c.source.source_url"
                class="font-mono text-default"
                >{{ c.package }}</TerminalSourceLink
              >
              <span v-else class="font-mono text-default">{{ c.package }}</span>
              <span class="text-toned"> · {{ c.registry }} · {{ LAB_DISPLAY[c.lab] }}</span>
            </span>
            <span class="shrink-0 font-mono text-highlighted">
              <TerminalMeasured :of="c.headline" />
            </span>
          </h3>
          <TerminalLineChart
            :gap-note="false"
            :tools="false"
            v-if="c.x.length > 1"
            :x="c.x"
            :series="c.series"
            :format="format"
            :tick-format="tick"
            :height="140"
            :y-max="yMax"
            :x-label="monthTick"
            :point-label="weekLabel"
            :title="`${c.package} ${what} on ${c.registry} per week, week of ${stamps.day(c.x[0]!)} to week of ${stamps.day(c.x.at(-1)!)}`"
          />
          <!-- design-check-ignore: a chart waiting on its second week, not a missing figure. -->
          <TerminalGap v-else inline title="One week on record so far." />
          <TerminalProvenanceTag
            v-if="c.source"
            :source-url="c.source.source_url"
            :fetched-at="c.source.fetched_at"
            :label="`${c.registry} downloads`"
            class="text-xs"
          />
        </section>
      </TerminalChartGrid>
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <TerminalGapNote :series="charts.flatMap((c) => c.series)" />
        <TerminalChartTools
          class="ml-auto"
          :title="`${what} per week`"
          :tables="
            charts.map((c) => ({
              x: c.x,
              series: c.series.map((s) => ({ ...s, label: `${c.registry} ${s.label}` })),
            }))
          "
        />
      </div>
      <p class="text-xs text-muted">
        Weeks run Monday to Sunday, UTC.
        <template v-if="starts.npm"
          >npm history starts the week of {{ stamps.day(starts.npm) }}.</template
        >
        <template v-if="starts.pypi">
          PyPI history starts the week of {{ stamps.day(starts.pypi) }}.</template
        >
      </p>
    </template>

    <TerminalExpand
      v-if="packages.length"
      show="Every week, as a table"
      hide="Hide the weekly table"
    >
      <TerminalTable
        :caption="caption"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.week"
        nested
      >
        <template #cell-week="{ row: r }">{{ stamps.day(r.week) }}</template>
        <template v-for="p in packages" :key="p.recipe_id" #[`cell-${p.recipe_id}`]="{ row: r }">
          <TerminalMeasured v-if="r.cells[p.recipe_id]" :of="r.cells[p.recipe_id]!" />
          <span v-else data-empty />
        </template>
      </TerminalTable>
    </TerminalExpand>

    <TerminalSources :sources="sources" :caveats="[{ text: caveat, label: caveatLabel }]" />
  </div>
</template>
