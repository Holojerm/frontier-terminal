<script setup lang="ts">
// Each lab's weekly share of OpenRouter tokens over the stored history, one small chart per
// lab (nine lines are too many for one chart; DESIGN.md allows three) on a shared y-axis so
// heights compare. The table carries every week and `other`.

import type { RankingsData } from '../../../shared/types/rankings'

const props = defineProps<{ rankings: RankingsData }>()

const stamps = useStamps()

const LABS = (Object.keys(LAB_DISPLAY) as ProviderId[]).filter((p) => p !== 'other')

const weeks = computed(() => props.rankings.weekly)
// Every Monday from the first stored week to the last: a week with no rows breaks the line.
const x = computed(() =>
  weeks.value.length ? weekColumns(weeks.value[0]!.week, weeks.value.at(-1)!.week) : [],
)
const byWeek = computed(() => new Map(weeks.value.map((w) => [w.week, w])))
const first = computed(() => weeks.value[0] ?? null)
const last = computed(() => weeks.value.at(-1) ?? null)
// The figure beside each chart is a whole week's: a week a day old is one
// day's traffic, and read as the week it swings by points.
const headline = computed(() => headlineWeek(weeks.value))

const weekLabel = (d: string) => `Week of ${stamps.day(d)}`
// Ticks fall on 12.5% steps when the top is 50%; one decimal, dropped when zero.
const tickPct = (v: number) => percent(v * 100)

// The shared y-axis top: the largest share any lab has in any week.
const yMax = computed(() =>
  Math.max(
    0,
    ...weeks.value.flatMap((w) =>
      LABS.flatMap((p) => {
        const share = w.share[p]
        return share === null || share === undefined ? [] : [share]
      }),
    ),
  ),
)

const charts = computed(() =>
  LABS.map((p) => ({
    id: p,
    label: LAB_DISPLAY[p],
    // The headline week's share, or why the lab has none that week.
    newest: measured(
      headline.value ? periodShareGap(headline.value.share[p], LAB_DISPLAY[p]) : NO_FULL_WEEK_GAP,
      () => sharePct(headline.value!.share[p]!),
    ),
    series: [
      {
        id: p,
        label: LAB_DISPLAY[p],
        values: x.value.map((c) => byWeek.value.get(c)?.share[p] ?? null),
      },
    ],
  })),
)

const columns: TableColumn[] = [
  { key: 'week', label: 'Week of', class: 'font-mono' },
  { key: 'days', label: 'Days', numeric: true },
  ...(Object.keys(LAB_DISPLAY) as ProviderId[]).map((p) => ({
    key: p,
    label: LAB_DISPLAY[p],
    numeric: true,
  })),
]
const rows = computed(() =>
  [...weeks.value].reverse().map((w) => ({
    week: w.week,
    days: String(w.days),
    ...Object.fromEntries(
      (Object.keys(LAB_DISPLAY) as ProviderId[]).map((p) => [
        p,
        measured(periodShareGap(w.share[p], LAB_DISPLAY[p]), () => sharePct(w.share[p]!)),
      ]),
    ),
  })),
)
</script>

<template>
  <div class="space-y-4">
    <TerminalGap
      v-if="weeks.length < 2"
      title="One week on record so far."
      reason="A line needs two. The table has the first week."
    />
    <template v-else>
      <p class="text-xs text-muted">
        {{ stamps.day(first!.from) }} to {{ stamps.day(last!.to) }}.
        <template v-if="headline">
          Figures are for the week of {{ stamps.day(headline.week)
          }}<template v-if="headline !== last"
            >, the newest full week. The week of {{ stamps.day(last!.week) }} has
            {{ last!.days }} day{{ last!.days === 1 ? '' : 's' }} so far</template
          >.
        </template>
      </p>
      <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <section v-for="c in charts" :id="`weekly-${c.id}`" :key="c.id" class="space-y-1">
          <h3 class="flex items-baseline justify-between gap-2 text-sm">
            <span class="text-default">{{ c.label }}</span>
            <span class="font-mono text-highlighted"><TerminalMeasured :of="c.newest" /></span>
          </h3>
          <TerminalLineChart
            :gap-note="false"
            :tools="false"
            :x="x"
            :series="c.series"
            :format="sharePct"
            :tick-format="tickPct"
            :y-max="yMax"
            :height="140"
            :x-label="monthTick"
            :point-label="weekLabel"
            :title="`${c.label}’s weekly share of OpenRouter tokens, ${stamps.day(first!.from)} to ${stamps.day(last!.to)}`"
          />
        </section>
      </div>
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <TerminalGapNote :series="charts.flatMap((c) => c.series)" />
        <TerminalChartTools
          class="ml-auto"
          :title="'Weekly share of OpenRouter tokens per lab'"
          :tables="[{ x, series: charts.flatMap((c) => c.series) }]"
          :credits="[rankings.meta.citation]"
        />
      </div>
    </template>

    <TerminalExpand show="Every week, as a table" hide="Hide the weekly table">
      <TerminalTable
        caption="Each lab’s share of OpenRouter tokens per week, newest first"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.week"
        nested
      >
        <template #cell-week="{ row: r }">{{ stamps.day(r.week) }}</template>
      </TerminalTable>
    </TerminalExpand>

    <TerminalSources
      :sources="
        rankings.provenance ? [{ label: rankings.source.label, ...rankings.provenance }] : []
      "
    >
      <span v-if="rankings.meta.citation">{{ rankings.meta.citation }}</span>
      <NuxtLink
        :to="methodPath('rankings')"
        class="leading-6 underline underline-offset-2 hover:text-default"
        >Method</NuxtLink
      >
    </TerminalSources>
  </div>
</template>
