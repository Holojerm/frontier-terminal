<script setup lang="ts">
// Each coding agent's public PRs per ISO week, back to its launch, one chart per agent on
// its own y-axis (a shared axis would read as shares). Weeks before we began were counted
// later from the PRs that still existed, so they draw as their own series
// (sources.yaml › github-prs-*). The daily series starts at the last week counted later, so
// the line doesn't break at the handover.

import type { AdoptionData } from '../../../shared/utils/adoption-views'

const props = defineProps<{ agents: AdoptionData['agent_prs']; caveat: string }>()

const stamps = useStamps()

const weekLabel = (d: string) => `Week of ${stamps.day(d)}`

const shown = computed(() => props.agents.filter((a) => a.weekly.length > 0))

const through = computed(() => agentPrsThrough(props.agents))

const charts = computed(() =>
  shown.value.map((a) => {
    const x = weekColumns(a.weekly[0]!.week, a.weekly.at(-1)!.week)
    const firstDaily = a.weekly.find((w) => !w.retrospective)?.week ?? null
    const handover = firstDaily
      ? a.weekly.filter((w) => w.retrospective && w.week < firstDaily).at(-1)?.week
      : undefined
    const live = weekValues(a.weekly, x, (w) => !w.retrospective || w.week === handover)
    const later = weekValues(a.weekly, x, (w) => w.retrospective)
    const anyLater = a.weekly.some((w) => w.retrospective)
    return {
      ...a,
      x,
      newest: newestFullWeek(a.weekly),
      // A stopped count heads its chart with the gap, not its last week's 0.
      stopped: agentPrGap(a, through.value),
      // Daily always takes the first slot, so "counted later" keeps one ink on
      // every chart, including one with no daily week yet.
      series: [
        { id: `${a.recipe_id}-daily`, label: 'Counted daily', values: live },
        ...(anyLater
          ? [{ id: `${a.recipe_id}-later`, label: 'Counted later', values: later }]
          : []),
      ],
    }
  }),
)

const columns = computed<TableColumn[]>(() => [
  { key: 'week', label: 'Week of', class: 'font-mono whitespace-nowrap' },
  ...shown.value.map((a) => ({
    key: a.recipe_id,
    label: a.agent,
    hint: LAB_DISPLAY[a.lab],
    numeric: true,
  })),
])

function cell(w: AdoptionData['agent_prs'][number]['weekly'][number] | undefined): string {
  if (!w) return '—'
  const notes = [
    ...(w.partial ? [`${w.days} of 7 days`] : []),
    ...(w.retrospective ? ['counted later'] : []),
  ]
  return notes.length ? `${count(w.total)} (${notes.join(', ')})` : count(w.total)
}

const rows = computed(() => {
  const at = new Map(
    shown.value.map((a) => [a.recipe_id, new Map(a.weekly.map((w) => [w.week, w]))]),
  )
  const weeks = [...new Set(shown.value.flatMap((a) => a.weekly.map((w) => w.week)))].sort()
  return weeks.reverse().map((week) => ({
    week,
    ...Object.fromEntries(
      shown.value.map((a) => [a.recipe_id, cell(at.get(a.recipe_id)!.get(week))]),
    ),
  }))
})
</script>

<template>
  <div class="space-y-4">
    <TerminalGap
      v-if="shown.length === 0"
      title="No complete week counted yet."
      reason="We count them once a day with GitHub’s search API."
    />
    <template v-else>
      <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <section
          v-for="c in charts"
          :id="`weekly-${c.recipe_id}`"
          :key="c.recipe_id"
          class="min-w-0 space-y-1"
        >
          <h3 class="flex items-baseline justify-between gap-2 text-sm">
            <span class="min-w-0 truncate">
              <span class="text-default">{{ c.agent }}</span>
              <span class="text-toned"> · {{ LAB_DISPLAY[c.lab] }}</span>
            </span>
            <TerminalGap
              v-if="c.stopped"
              inline
              class="shrink-0"
              :title="c.stopped.title"
              :reason="c.stopped.reason"
              :name="`Why ${c.agent} has no newest week`"
            />
            <span v-else class="shrink-0 font-mono text-highlighted">{{
              c.newest ? compactCount(c.newest.total) : '—'
            }}</span>
          </h3>
          <TerminalLineChart
            :gap-note="false"
            :tools="false"
            v-if="c.x.length > 1"
            :x="c.x"
            :series="c.series"
            :format="count"
            :tick-format="compactCount"
            :height="140"
            :x-label="monthTick"
            :point-label="weekLabel"
            :title="`Public GitHub pull requests from ${c.agent} per week, week of ${stamps.day(c.x[0]!)} to week of ${stamps.day(c.x.at(-1)!)}`"
          />
          <!-- design-check-ignore: a chart waiting on its second week, not a missing figure. -->
          <TerminalGap v-else inline title="One week counted so far." />
          <p class="text-xs text-muted">Search: <code>{{ c.query }}</code></p>
          <TerminalProvenanceTag
            v-if="c.source"
            :source-url="c.source.source_url"
            :fetched-at="c.source.fetched_at"
            label="GitHub search"
            class="text-xs"
          />
        </section>
      </div>
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <TerminalGapNote :series="charts.flatMap((c) => c.series)" />
        <TerminalChartTools
          class="ml-auto"
          :title="'Public GitHub pull requests per week from each coding agent'"
          :tables="
            charts.map((c) => ({
              x: c.x,
              series: c.series.map((s) => ({ ...s, label: `${c.agent} ${s.label.toLowerCase()}` })),
            }))
          "
        />
      </div>
      <p class="text-xs text-muted">
        Weeks run Monday to Sunday, UTC. Weeks counted later miss PRs deleted or made private since.
      </p>
    </template>

    <TerminalExpand v-if="shown.length" show="Every week, as a table" hide="Hide the weekly table">
      <TerminalTable
        caption="Public GitHub pull requests per week from each lab’s coding agent, newest first"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.week"
        nested
      >
        <template #cell-week="{ row: r }">{{ stamps.day(r.week) }}</template>
      </TerminalTable>
    </TerminalExpand>

    <TerminalSources
      :sources="shown.flatMap((a) => (a.source ? [a.source] : [])).slice(0, 1)"
      :caveats="[{ text: caveat, label: 'one trend per agent' }]"
    />
  </div>
</template>
