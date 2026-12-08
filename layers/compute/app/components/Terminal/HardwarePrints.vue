<script setup lang="ts">
// The hardware layer's monthly prints (/api/prints): per company its newest month,
// change on a year, a two-year sparkline and first sighting; Korea's chip exports
// by window; UN Comtrade's HS 8542; and the quoted ties.

import type { PrintsData } from '../../../shared/utils/prints'

const props = defineProps<{ data: PrintsData }>()
const stamps = useStamps()

type Point = PrintsData['series'][number]['points'][number]
interface PrintRow {
  key: string
  name: string
  ticker?: string | null
  newest: Point | null
  yoy: number | null
  spark: number[]
}
interface PrintTable {
  caption: string
  columns: TableColumn[]
  rows: PrintRow[]
  gapColumns: string[]
  /** Korea's windows fold their gaps into one line and say so plainly. */
  fold?: boolean
  sources?: { source_url: string; fetched_at: string; label: string }[]
  credit?: string
}

const pointsOf = (series: string) =>
  props.data.series.find((s) => s.series === series)?.points ?? []

const twRows = computed<PrintRow[]>(() =>
  props.data.series
    .filter((s) => s.series === 'tw_revenue')
    .map((s) => {
      const months = s.points.filter((p) => p.window === 'month')
      const newest = months[0] ?? null
      return {
        key: s.entity.id,
        name: s.entity.name,
        ticker: s.entity.us_ticker ? `${s.entity.ticker} · ${s.entity.us_ticker}` : s.entity.ticker,
        newest,
        yoy: newest?.yoy_pct ?? null,
        spark: months
          .slice(0, 24)
          .toReversed()
          .map((p) => p.value),
      }
    }),
)

const WINDOW_LABEL = { d10: 'First 10 days', d20: 'First 20 days', month: 'Whole month' } as const
const korea = computed<PrintRow[]>(() => {
  const points = pointsOf('kr_chip_exports')
  return (['d10', 'd20', 'month'] as const).map((w) => {
    const newest = points.find((p) => p.window === w) ?? null
    return { key: w, name: WINDOW_LABEL[w], newest, yoy: newest?.yoy_pct ?? null, spark: [] }
  })
})

const hs8542 = computed<PrintRow[]>(() => {
  const points = pointsOf('kr_hs8542_exports')
  const newest = points[0] ?? null
  const yearAgo = newest
    ? points.find(
        (p) => p.period === `${Number(newest.period.slice(0, 4)) - 1}${newest.period.slice(4)}`,
      )
    : undefined
  return [
    {
      key: 'kr_hs8542_exports',
      name: 'HS 8542 integrated circuits',
      newest,
      yoy: newest && yearAgo ? (newest.value / yearAgo.value - 1) * 100 : null,
      spark: points.toReversed().map((p) => p.value),
    },
  ]
})

const sourcesOf = (rows: PrintRow[], label: (r: PrintRow, p: Point) => string) =>
  rows.flatMap((r) =>
    r.newest
      ? [
          {
            source_url: r.newest.source_url,
            fetched_at: r.newest.first_seen_at,
            label: label(r, r.newest),
          },
        ]
      : [],
  )

const tables = computed<PrintTable[]>(() => [
  {
    caption:
      'Monthly revenue of the Taiwan foundry, server, networking and power companies, newest month',
    columns: [
      { key: 'name', label: 'Company' },
      { key: 'month', label: 'Month' },
      { key: 'value', label: 'Revenue', numeric: true, hint: 'NT$ billion' },
      { key: 'yoy', label: 'YoY', numeric: true },
      { key: 'trend', label: '24 months' },
      { key: 'seen', label: 'First seen' },
    ],
    rows: twRows.value,
    gapColumns: ['month', 'value', 'yoy', 'trend', 'seen'],
  },
  {
    caption: 'Korea’s semiconductor exports, newest release per period',
    columns: [
      { key: 'name', label: 'Period' },
      { key: 'month', label: 'Month' },
      { key: 'value', label: 'Exports', numeric: true, hint: 'US$ billion' },
      { key: 'yoy', label: 'YoY', numeric: true },
      { key: 'seen', label: 'Released' },
    ],
    rows: korea.value,
    gapColumns: ['month', 'value', 'yoy', 'seen'],
    fold: true,
    sources: sourcesOf(korea.value, (r) => r.name),
    credit: 'Korea Customs Service, under KOGL Type 1 (Korea Open Government License)',
  },
  {
    caption:
      'Korea’s exports of HS 8542 (electronic integrated circuits) to the world, newest month',
    columns: [
      { key: 'name', label: 'Series' },
      { key: 'month', label: 'Month' },
      { key: 'value', label: 'Exports', numeric: true, hint: 'US$ billion' },
      { key: 'yoy', label: 'YoY', numeric: true, hint: 'ours, from the values' },
      { key: 'trend', label: 'Since 2013' },
      { key: 'seen', label: 'Released' },
    ],
    rows: hs8542.value,
    gapColumns: ['month', 'value', 'yoy', 'trend', 'seen'],
    sources: sourcesOf(hs8542.value, (_, p) => `UN Comtrade, ${monthYear(p.period)}`),
    credit: 'Source: UN Comtrade.',
  },
])

const tieColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'counterparty', label: 'Names' },
  { key: 'quote', label: 'Quote' },
  { key: 'source', label: 'Source' },
]
const ties = computed(() =>
  props.data.series.flatMap((s) =>
    s.ties.map((t, i) => ({ ...t, key: `${t.entity}-${t.ticker}-${i}` })),
  ),
)

const sources = computed(() => {
  const seen = new Map<string, { source_url: string; fetched_at: string }>()
  for (const s of props.data.series) {
    if (s.series !== 'tw_revenue') continue
    for (const p of s.points.slice(0, 1))
      seen.set(p.source_url, { source_url: p.source_url, fetched_at: p.first_seen_at })
  }
  return [...seen.values()]
})

const billions = (v: number) => grouped(v / 1e9, 1)
</script>

<template>
  <div class="space-y-4">
    <template v-for="t in tables" :key="t.caption">
      <TerminalTable
        :caption="t.caption"
        :columns="t.columns"
        :rows="t.rows"
        :row-key="(r) => r.key"
        :gap="(r) => r.newest === null"
        :gap-columns="t.gapColumns"
        :fold-gaps="t.fold ? () => 'no-release' : undefined"
        :row-name="t.fold ? (r) => r.name : undefined"
        nested
        stack
      >
        <template #cell-name="{ row: r }">
          <span class="text-highlighted">{{ r.name }}</span>
          <span v-if="r.ticker" class="ml-2 font-mono text-xs text-muted">{{ r.ticker }}</span>
        </template>
        <template #cell-month="{ row: r }">{{
          r.newest ? monthYear(r.newest.period) : ''
        }}</template>
        <template #cell-value="{ row: r }">
          <span v-if="r.newest">{{ billions(r.newest.value) }}</span>
        </template>
        <template #cell-yoy="{ row: r }">
          {{ r.yoy == null ? '—' : signedPercent(r.yoy) }}
        </template>
        <template #cell-trend="{ row: r }">
          <TerminalSparkline v-if="r.spark.length > 1" :values="r.spark" />
          <span v-else class="text-muted">—</span>
        </template>
        <template #cell-seen="{ row: r }">
          <span v-if="r.newest" class="text-xs text-muted">
            {{ stamps.absolute(r.newest.published_at ?? r.newest.first_seen_at) }}
          </span>
        </template>
        <template #gap>
          <span v-if="t.fold">No release read yet</span>
          <span v-else class="text-sm text-muted">No month read yet.</span>
        </template>
      </TerminalTable>
      <TerminalSources v-if="t.sources" :sources="t.sources">
        <span>{{ t.credit }}</span>
      </TerminalSources>
    </template>

    <TerminalExpand
      v-if="ties.length"
      :show="`Show the ${ties.length} quoted ties`"
      hide="Hide the ties"
    >
      <TerminalTable
        caption="Filings and company statements naming who each company builds for or supplies"
        :columns="tieColumns"
        :rows="ties"
        :row-key="(r) => r.key"
        nested
        stack
      >
        <template #cell-company="{ row: r }">
          {{ r.company }}<span v-if="r.via" class="text-muted">, through {{ r.via }}</span>
        </template>
        <template #cell-quote="{ row: r }">
          <span class="text-sm">“{{ r.quote }}”</span>
        </template>
        <template #cell-source="{ row: r }">
          <TerminalSources
            :sources="[
              { source_url: r.source_url, fetched_at: r.fetched_at, label: r.source_title },
            ]"
          />
        </template>
      </TerminalTable>
    </TerminalExpand>

    <TerminalGap v-for="g in data.gaps" :key="g.id" :title="g.title" :reason="g.reason" inline />

    <TerminalSources :sources="sources">
      <span>TWSE data under the Open Government Data License, version 1.0</span>
    </TerminalSources>
  </div>
</template>
