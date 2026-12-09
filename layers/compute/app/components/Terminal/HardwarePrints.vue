<script setup lang="ts">
// The hardware layer's monthly prints (/api/prints): per company its newest month,
// change on a year, a two-year sparkline and release; Korea's chip exports by
// window; UN Comtrade's HS 8542; and the quoted ties. Each table is titled with its
// scope on screen, since Korea Customs' semiconductors and Comtrade's HS 8542 are
// both "Korea chip exports" at very different sizes. A phone carries the unit into
// the value, where the column hint is hidden. Comtrade publishes months late, so
// its row is greyed and says how old it is.

import type { PrintSeries, PrintsData } from '../../../shared/utils/prints'

const props = defineProps<{ data: PrintsData }>()
const stamps = useStamps()

type Point = PrintsData['series'][number]['points'][number]
interface PrintRow {
  key: string
  series: PrintSeries
  name: string
  ticker?: string | null
  newest: Point | null
  yoy: number | null
  spark: number[]
  /** Muted, with how many months it trails the Korea Customs rows: a month well behind them. */
  stale?: number
}
interface PrintTable {
  /** What the table counts, on screen above it. */
  title: string
  caption: string
  /** The value's unit, printed after it on a phone. */
  unit: string
  /** The sparkline's full span; a shorter one says how many months it holds. */
  span?: number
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
        series: s.series,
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
    return {
      key: w,
      series: 'kr_chip_exports' as const,
      name: WINDOW_LABEL[w],
      newest,
      yoy: newest?.yoy_pct ?? null,
      spark: [],
    }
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
  // Stale when its month is more than six behind the newest Korea Customs month.
  const kcs = pointsOf('kr_chip_exports')[0]?.period
  const monthIndex = (p: string) => Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7))
  const behind = newest && kcs ? monthIndex(kcs) - monthIndex(newest.period) : 0
  return [
    {
      key: 'kr_hs8542_exports',
      series: 'kr_hs8542_exports' as const,
      name: 'HS 8542 integrated circuits',
      newest,
      yoy: newest && yearAgo ? (newest.value / yearAgo.value - 1) * 100 : null,
      spark: points.toReversed().map((p) => p.value),
      stale: behind > 6 ? behind : undefined,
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
    title: 'Taiwan: monthly revenue, foundry and server makers',
    caption:
      'Monthly revenue of the Taiwan foundry, server, networking and power companies, newest month',
    unit: 'NT$ bn',
    span: 24,
    columns: [
      { key: 'name', label: 'Company' },
      { key: 'month', label: 'Month', stack: 'inline' },
      { key: 'value', label: 'Revenue', numeric: true, hint: 'NT$ billion', stack: 'inline' },
      { key: 'yoy', label: 'YoY', numeric: true, stack: 'inline' },
      { key: 'trend', label: 'Last 24 months' },
      { key: 'seen', label: 'Released' },
    ],
    rows: twRows.value,
    gapColumns: ['month', 'value', 'yoy', 'trend', 'seen'],
  },
  {
    title: 'Korea: all semiconductor exports, Korea Customs Service',
    caption: 'Korea’s semiconductor exports, newest release per period',
    unit: 'US$ bn',
    columns: [
      { key: 'name', label: 'Period' },
      { key: 'month', label: 'Month', stack: 'inline' },
      { key: 'value', label: 'Exports', numeric: true, hint: 'US$ billion', stack: 'inline' },
      { key: 'yoy', label: 'YoY', numeric: true, stack: 'inline' },
      { key: 'seen', label: 'Released' },
    ],
    rows: korea.value,
    gapColumns: ['month', 'value', 'yoy', 'seen'],
    fold: true,
    sources: sourcesOf(korea.value, (r) => r.name),
    credit: 'Korea Customs Service, under KOGL Type 1 (Korea Open Government License)',
  },
  {
    title: 'Korea: integrated circuits only (HS 8542), UN Comtrade, published months later',
    caption:
      'Korea’s exports of HS 8542 (electronic integrated circuits) to the world, newest month',
    unit: 'US$ bn',
    columns: [
      { key: 'name', label: 'Series' },
      { key: 'month', label: 'Month', stack: 'inline' },
      { key: 'value', label: 'Exports', numeric: true, hint: 'US$ billion', stack: 'inline' },
      { key: 'yoy', label: 'YoY', numeric: true, hint: 'ours, from the values', stack: 'inline' },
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
const yoyCell = (r: PrintRow) =>
  computeMeasured(printYoyGap(r.series, r.yoy), () => signedPercent(r.yoy!))
</script>

<template>
  <div class="space-y-4">
    <section v-for="t in tables" :key="t.caption" class="space-y-1">
      <h3 class="text-xs text-muted">{{ t.title }}</h3>
      <TerminalTable
        :caption="t.caption"
        :columns="t.columns"
        :rows="t.rows"
        :row-key="(r) => r.key"
        :gap="(r) => r.newest === null"
        :gap-columns="t.gapColumns"
        :fold-gaps="t.fold ? () => 'no-release' : undefined"
        :row-name="t.fold ? (r) => r.name : undefined"
        :row-class="(r) => (r.stale ? 'text-muted' : undefined)"
        nested
        stack
      >
        <template #cell-name="{ row: r }">
          <span :class="r.stale ? undefined : 'text-highlighted'">{{ r.name }}</span>
          <span v-if="r.ticker" class="ml-2 font-mono text-xs text-muted">{{ r.ticker }}</span>
        </template>
        <template #cell-month="{ row: r }"
          >{{ r.newest ? monthYear(r.newest.period) : '' }}
          <span v-if="r.stale" class="block text-xs"
            >{{ r.stale }} months behind Korea Customs</span
          >
        </template>
        <template #cell-value="{ row: r }">
          <span v-if="r.newest"
            >{{ billions(r.newest.value)
            }}<span class="ml-1 text-xs text-muted sm:hidden">{{ t.unit }}</span></span
          >
        </template>
        <template #cell-yoy="{ row: r }">
          <TerminalMeasured v-slot="{ value }" :of="yoyCell(r)">
            {{ value }} <span class="text-xs text-muted sm:hidden">YoY</span>
          </TerminalMeasured>
        </template>
        <template #cell-trend="{ row: r }">
          <span v-if="r.spark.length > 1" class="inline-flex items-center gap-2">
            <TerminalSparkline :values="r.spark" />
            <span v-if="t.span && r.spark.length < t.span" class="text-xs text-muted"
              >{{ r.spark.length }} months held</span
            >
          </span>
          <!-- A sparkline needs two months: with fewer, say how many are held. -->
          <span v-else class="text-xs text-muted"
            >{{ r.spark.length }} {{ r.spark.length === 1 ? 'month' : 'months' }} held</span
          >
        </template>
        <template #cell-seen="{ row: r }">
          <span
            v-if="r.newest"
            class="text-xs text-muted"
            :title="
              r.newest.published_at
                ? 'When the source published it'
                : 'When our daily read first found it'
            "
          >
            {{ stamps.absolute(r.newest.published_at ?? r.newest.first_seen_at) }}
          </span>
        </template>
        <template #gap="{ rows }">
          <TerminalGap
            inline
            :title="EMPTY.notReadable"
            :reason="
              t.fold
                ? `We haven’t read a Korea Customs release for ${rows ? 'these periods' : 'this period'} yet.`
                : 'We haven’t read a month of it yet.'
            "
          />
        </template>
      </TerminalTable>
      <TerminalSources v-if="t.sources" :sources="t.sources">
        <span>{{ t.credit }}</span>
      </TerminalSources>
    </section>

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
