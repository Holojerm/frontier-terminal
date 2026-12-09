<script setup lang="ts">
// Demand on each grid a lab site sits in (EIA-930): the newest month against a year
// before, a small chart per grid on one shared scale, and the sites placing each.

import { LAB_DISPLAY } from '#layers/core/shared/utils/lab-names'
import { type GridLoadData } from '../../../shared/utils/grid-load'

const props = defineProps<{ data: GridLoadData }>()

const mw = (v: number) => `${count(Math.round(v))} MW`
const change = (v: number | null) => (v === null ? '—' : signedPercent(v * 100))
const labs = (ids: readonly string[]) =>
  ids.map((l) => (LAB_DISPLAY as Record<string, string>)[l] ?? l).join(', ')

const columns: TableColumn[] = [
  { key: 'area', label: 'Grid' },
  { key: 'sites', label: 'Lab sites', stack: 'labelled' },
  { key: 'tickers', label: 'Listed companies', stack: 'labelled' },
  { key: 'month', label: 'Month', stack: 'labelled' },
  { key: 'load', label: 'Average load', numeric: true, stack: 'labelled' },
  { key: 'yoy', label: 'vs a year before', numeric: true, stack: 'labelled' },
  { key: 'source', label: 'Source', stack: 'inline' },
]

const rows = computed(() =>
  props.data.areas.map((a) => ({
    key: a.ba,
    area: a.short,
    sites: a.sites.map((s) => s.site).join(', '),
    tickers: a.tickers.map((t) => t.ticker).join(', ') || '—',
    month: a.latest ? monthYear(a.latest.month) : '—',
    load: a.latest ? mw(a.latest.avg_mw) : '—',
    yoy: change(a.latest?.yoy ?? null),
    source: a.source,
  })),
)

// The change on a year before, month by month, on one scale across grids. The small
// charts draw the last two years: seven years of monthly noise per grid said nothing.
const DRAWN_MONTHS = 25
const charted = computed(() =>
  props.data.areas.filter((a) => a.monthly.some((m) => m.yoy !== null)),
)
const span = computed(() => {
  let top = 0
  for (const a of charted.value)
    for (const m of a.monthly.filter((x) => x.yoy !== null).slice(-DRAWN_MONTHS))
      top = Math.max(top, Math.abs(m.yoy ?? 0))
  return top
})
const charts = computed(() =>
  charted.value.map((a) => {
    const months = a.monthly.filter((m) => m.yoy !== null).slice(-DRAWN_MONTHS)
    return {
      ba: a.ba,
      title: a.short,
      x: months.map((m) => `${m.month}-01`),
      series: [{ id: a.ba, label: a.short, values: months.map((m) => m.yoy) }],
    }
  }),
)

const siteColumns: TableColumn[] = [
  { key: 'site', label: 'Site' },
  { key: 'labs', label: 'Labs', stack: 'inline' },
  { key: 'area', label: 'Grid', stack: 'labelled' },
  { key: 'basis', label: 'Placed by', class: 'min-w-64 max-sm:min-w-0', stack: 'inline' },
  { key: 'source', label: 'Source', stack: 'inline' },
]
const sites = computed(() =>
  props.data.areas
    .flatMap((a) =>
      a.sites.map((s) => ({
        key: `${a.ba}|${s.site}`,
        site: s.site,
        labs: labs(s.labs),
        area: a.short,
        basis: s.basis === 'grid' ? 'The page names its grid' : `${s.via}, in EIA-861`,
        quote: s.quote,
        source_url: s.source_url,
        fetched_at: s.fetched_at,
        mw_now: s.mw_now,
      })),
    )
    .sort((a, b) => b.mw_now - a.mw_now),
)
const standing = computed(() => props.data.gaps.filter((g) => g.site === null))
</script>

<template>
  <div class="space-y-4">
    <TerminalGap
      v-if="!data.areas.length"
      title="No grid placed yet."
      reason="No page we have read places a lab site on a grid."
    />
    <template v-else>
      <TerminalTable
        caption="Average demand on each grid that holds a lab site, the newest whole month against the same month a year before"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.key"
        nested
        stack
      >
        <template #cell-source="{ row }">
          <TerminalProvenanceTag
            v-if="row.source"
            :source-url="row.source.source_url"
            :fetched-at="row.source.fetched_at"
          />
        </template>
      </TerminalTable>
      <div v-if="charts.length" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <TerminalCard
          v-for="c in charts"
          :id="`grid-load-${c.ba}`"
          :key="c.ba"
          :title="`${c.title}, vs a year before`"
        >
          <TerminalLineChart
            :gap-note="false"
            :tools="false"
            :x="c.x"
            :series="c.series"
            :format="change"
            :x-label="monthYear"
            :y-max="span"
            :height="140"
            :title="`${c.title} average monthly load against the same month a year before`"
          />
        </TerminalCard>
      </div>
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <TerminalGapNote :series="charts.flatMap((c) => c.series)" />
        <TerminalChartTools
          class="ml-auto"
          :title="'Average monthly load against the same month a year before'"
          :tables="charts.map((c) => ({ x: c.x, series: c.series }))"
        />
      </div>
      <TerminalTable
        caption="Each lab site placed on a grid, with the page or EIA-861 row that places it"
        :columns="siteColumns"
        :rows="sites"
        :row-key="(r) => r.key"
        align="top"
        nested
        stack
      >
        <template #cell-basis="{ row }">
          <p class="text-default">{{ row.basis }}</p>
          <p class="mt-1 text-muted">“{{ row.quote }}”</p>
        </template>
        <template #cell-source="{ row }">
          <TerminalProvenanceTag :source-url="row.source_url" :fetched-at="row.fetched_at" />
        </template>
      </TerminalTable>
    </template>
    <TerminalGap v-for="g in standing" :key="g.id" inline :title="g.title" :reason="g.reason" />
    <TerminalSources :caveats="[{ text: data.caveat, label: 'how to read this' }]">
      <span>Source: U.S. Energy Information Administration, EIA-930 and EIA-861</span>
    </TerminalSources>
  </div>
</template>
