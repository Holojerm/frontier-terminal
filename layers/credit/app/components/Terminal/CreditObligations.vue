<script setup lang="ts">
// The tracked companies' off-balance-sheet obligations: one row per company with its
// newest figure of each kind, the three largest lease books over time, then every newest
// figure with the filing's own words. A figure is never a sum of others.

const stamps = useStamps()

const props = defineProps<{ data: ObligationsData }>()

const usd = (v: number) => compactUsd(v)

const stated = computed(() => props.data.issuers.filter((i) => i.series.length > 0))
const seriesOf = (i: ObligationIssuer, kind: ObligationKind) =>
  i.series.find((s) => s.kind === kind) ?? null

/** The kinds at least one company states, in OBLIGATION_KINDS order. */
const kinds = computed(() =>
  OBLIGATION_KINDS.filter((k) => stated.value.some((i) => seriesOf(i, k) !== null)),
)

const summaryColumns = computed<TableColumn[]>(() => [
  { key: 'company', label: 'Company' },
  ...kinds.value.map((k) => ({ key: k, label: OBLIGATION_KIND_LABELS[k], numeric: true })),
])
const summary = computed(() =>
  stated.value.map((i) => ({
    key: i.ticker,
    company: i.name,
    ticker: i.ticker,
    cells: Object.fromEntries(kinds.value.map((k) => [k, seriesOf(i, k)?.latest ?? null])),
  })),
)

/** "2026-09-30" → "2026 Q3": fiscal quarters end on different days, so the chart reads calendar quarters. */
const quarterOf = (iso: string) => `${iso.slice(0, 4)}-Q${Math.ceil(Number(iso.slice(5, 7)) / 3)}`
const quarterLabel = (q: string) => q.replace('-', ' ')

const leases = computed(() => {
  const books = stated.value
    .map((i) => ({ i, s: seriesOf(i, 'lease-not-commenced') }))
    .filter((b): b is { i: ObligationIssuer; s: ObligationSeries } => b.s !== null)
    .sort((a, b) => b.s.latest.value - a.s.latest.value)
    .slice(0, 3)
  const byQuarter = books.map((b) => {
    const m = new Map<string, number>()
    for (const p of b.s.history) if (!p.after_period) m.set(quarterOf(p.as_of), p.value)
    return { b, m }
  })
  const quarters = [...new Set(byQuarter.flatMap((x) => [...x.m.keys()]))].sort()
  return {
    quarters,
    series: byQuarter.map(({ b, m }) => ({
      id: b.i.ticker,
      label: b.i.name,
      values: quarters.map((q) => m.get(q) ?? null),
    })),
  }
})

const detailColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'kind', label: 'Obligation' },
  { key: 'value', label: 'Figure', numeric: true },
  { key: 'as_of', label: 'As of' },
  { key: 'quote', label: 'In the filing’s words' },
  { key: 'source', label: 'Source' },
]
const details = computed(() =>
  stated.value.flatMap((i) =>
    i.series.flatMap((s) =>
      s.latest.figures.map((f, n) => ({
        key: `${i.ticker}|${s.kind}|${n}`,
        company: i.name,
        kind: s.label,
        value: usd(f.value),
        as_of: stamps.date(s.latest.as_of),
        quote: f.quote,
        words: f.concept === null,
        point: s.latest,
      })),
    ),
  ),
)
</script>

<template>
  <div class="space-y-6">
    <TerminalTable
      caption="Each tracked company’s newest figure of each off-balance-sheet obligation its filings state"
      :columns="summaryColumns"
      :rows="summary"
      :row-key="(r) => r.key"
      nested
    >
      <template #cell-company="{ row }">
        {{ row.company }}
        <span class="ml-1 font-mono text-highlighted">{{ row.ticker }}</span>
      </template>
      <template v-for="k in kinds" :key="k" #[`cell-${k}`]="{ row }">
        <template v-if="row.cells[k]">
          <span>{{ usd(row.cells[k].value) }}</span>
          <span class="block text-xs text-muted">{{ stamps.date(row.cells[k].as_of) }}</span>
        </template>
        <span v-else class="text-muted">—</span>
      </template>
    </TerminalTable>

    <div v-if="leases.series.length && leases.quarters.length > 1" class="space-y-1">
      <TerminalLineChart
        :x="leases.quarters"
        :series="leases.series"
        :format="usd"
        :x-label="quarterLabel"
        title="Leases signed but not yet started, by calendar quarter, the three largest"
      />
      <p class="text-xs text-muted">Each company’s figure at its own quarter end.</p>
    </div>

    <TerminalTable
      caption="Every newest figure, with the filing’s words"
      :columns="detailColumns"
      :rows="details"
      :row-key="(r) => r.key"
      :group="(r) => r.company"
      align="top"
      nested
    >
      <template #cell-quote="{ row }">
        <span class="text-muted">{{ row.quote }}</span>
        <span v-if="row.words" class="mt-1 block text-xs text-muted"
          >Stated in words only.</span
        >
      </template>
      <template #cell-source="{ row }">
        <TerminalProvenanceTag
          :source-url="row.point.source_url"
          :fetched-at="row.point.fetched_at"
        />
      </template>
    </TerminalTable>

    <TerminalGap v-for="g in data.gaps" :key="g.id" inline :title="g.title" :reason="g.reason" />
    <TerminalSources :caveats="[{ text: data.caveat, label: 'how to read this' }]">
      <span>Source: each company’s 10-Q, 10-K or 20-F on SEC EDGAR.</span>
    </TerminalSources>
  </div>
</template>
