<script setup lang="ts">
const stamps = useStamps()

const props = defineProps<{ data: ObligationsData }>()

const usd = (v: number) => compactUsd(v)

const YEAR_MS = 365 * 86_400_000
/** When the page's data was read: NaN with none, which no figure is older than. */
const read = computed(() => (props.data.as_of ? Date.parse(props.data.as_of) : Number.NaN))
/** A figure the company last stated more than a year before the page's newest read. */
const stale = (asOf: string) => Date.parse(`${asOf}T00:00:00Z`) < read.value - YEAR_MS

const stated = computed(() => props.data.issuers.filter((i) => i.series.length > 0))
const seriesOf = (i: ObligationIssuer, kind: ObligationKind) =>
  i.series.find((s) => s.kind === kind) ?? null

/** The kinds at least one company states, in OBLIGATION_KINDS order. */
const kinds = computed(() =>
  OBLIGATION_KINDS.filter((k) => stated.value.some((i) => seriesOf(i, k) !== null)),
)

const summaryColumns = computed<TableColumn[]>(() => [
  { key: 'company', label: 'Company' },
  ...kinds.value.map((k) => ({
    key: k,
    label: OBLIGATION_KIND_LABELS[k],
    numeric: true,
    stack: 'labelled' as const,
  })),
])
const summary = computed(() =>
  stated.value.map((i) => ({
    key: i.ticker,
    company: i.name,
    ticker: i.ticker,
    cells: Object.fromEntries(kinds.value.map((k) => [k, seriesOf(i, k)?.latest ?? null])),
    issuer: i,
  })),
)

/**
 * "2026-08-31" → "2026-09-30": fiscal quarters end on different days, so the chart reads
 * calendar quarters, keyed by their last day so the x axis stays a date.
 */
const QUARTER_END = ['03-31', '06-30', '09-30', '12-31'] as const
const quarterOf = (iso: string) =>
  `${iso.slice(0, 4)}-${QUARTER_END[Math.ceil(Number(iso.slice(5, 7)) / 3) - 1]}`
/** "2026-09-30" → "2026 Q3". */
const quarterLabel = (q: string) => `${q.slice(0, 4)} Q${Math.ceil(Number(q.slice(5, 7)) / 3)}`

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

// The answer the summary holds: who has signed the most leases that haven't started.
const largestLeases = computed(() =>
  stated.value
    .map((i) => ({ i, s: seriesOf(i, 'lease-not-commenced') }))
    .filter((b): b is { i: ObligationIssuer; s: ObligationSeries } => b.s !== null)
    .sort((a, b) => b.s.latest.value - a.s.latest.value)
    .slice(0, 3),
)

const detailColumns: TableColumn[] = [
  { key: 'company', label: 'Company', stack: 'inline' },
  { key: 'kind', label: 'Obligation', stack: 'inline' },
  { key: 'value', label: 'Figure', numeric: true, stack: 'inline' },
  { key: 'as_of', label: 'As of', class: 'whitespace-nowrap', stack: 'labelled' },
  { key: 'quote', label: 'In the filing’s words', stack: 'inline' },
]
/** A phone stacks each figure to about 170px, and /credit holds three panels of this size. */
const FIGURE_PAGE_SIZE = 5
const details = computed(() =>
  stated.value.flatMap((i) =>
    i.series.flatMap((s) =>
      s.latest.figures.map((f, n) => ({
        key: `${i.ticker}|${s.kind}|${n}`,
        company: i.name,
        kind: s.label,
        value: usd(f.value),
        as_of: stamps.day(s.latest.as_of),
        stale: stale(s.latest.as_of),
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
    <p v-if="largestLeases.length" class="text-sm text-muted">
      Largest leases signed but not yet started:
      <template v-for="(b, n) in largestLeases" :key="b.i.ticker"
        >{{ n ? ', ' : '' }}<span class="text-highlighted">{{ b.i.name }}</span>{{ ' '
        }}<span class="font-mono text-highlighted">{{ usd(b.s.latest.value) }}</span></template
      >.
    </p>
    <TerminalTable
      caption="Each tracked company’s newest figure of each off-balance-sheet obligation its filings state"
      :columns="summaryColumns"
      :rows="summary"
      :row-key="(r) => r.key"
      nested
      stack
    >
      <template #cell-company="{ row }">
        {{ row.company }}
        <span class="ml-1 font-mono text-highlighted">{{ row.ticker }}</span>
      </template>
      <template v-for="k in kinds" :key="k" #[`cell-${k}`]="{ row }">
        <span
          v-if="row.cells[k] && stale(row.cells[k].as_of)"
          class="text-muted"
          :title="`Last stated at ${stamps.day(row.cells[k].as_of)}. No filing since states it.`"
        >
          <span>{{ usd(row.cells[k].value) }}</span>
          <span class="block text-xs max-sm:ml-1.5 max-sm:inline"
            >last stated {{ stamps.day(row.cells[k].as_of) }}</span
          >
        </span>
        <template v-else-if="row.cells[k]">
          <span>{{ usd(row.cells[k].value) }}</span>
          <span class="block text-xs text-muted max-sm:ml-1.5 max-sm:inline">{{
            stamps.day(row.cells[k].as_of)
          }}</span>
        </template>
        <!-- A phone drops the cell (data-empty): the row prints the kinds the company states. -->
        <span v-else data-empty>
          <TerminalMeasured
            :of="{ value: null, gap: obligationGap(row.issuer, OBLIGATION_KIND_LABELS[k]) }"
          />
        </span>
      </template>
    </TerminalTable>

    <div v-if="leases.series.length && leases.quarters.length > 1" class="space-y-1">
      <TerminalLineChart
        :x="leases.quarters"
        :series="leases.series"
        :format="usd"
        :x-label="quarterLabel"
        heading="Leases signed, not yet started"
        title="Leases signed but not yet started, by calendar quarter, the three largest"
      />
    </div>

    <div id="obligation-list" class="scroll-mt-24">
      <TerminalPager
        v-slot="{ rows: page }"
        :rows="details"
        :size="FIGURE_PAGE_SIZE"
        param="obligations"
        hash="#obligation-list"
        label="Obligation pages"
      >
        <TerminalTable
          caption="Every newest figure, with the filing’s words"
          :columns="detailColumns"
          :rows="page"
          :row-key="(r) => r.key"
          :group="(r) => r.company"
          :row-class="(r) => (r.stale ? 'text-muted' : undefined)"
          align="top"
          nested
          stack
        >
          <template #cell-quote="{ row }">
            <span class="text-muted">{{ row.quote }}</span>
            <span v-if="row.words" class="mt-1 block text-xs text-muted"
              >Stated in words only.</span
            >
          </template>
          <template #cell-as_of="{ row }">
            {{ row.as_of }}
            <span class="block max-sm:ml-1.5 max-sm:inline">
              <TerminalProvenanceTag
                :source-url="row.point.source_url"
                :fetched-at="row.point.fetched_at"
              />
            </span>
          </template>
        </TerminalTable>
      </TerminalPager>
    </div>

    <TerminalGap v-for="g in data.gaps" :key="g.id" inline :title="g.title" :reason="g.reason" />
    <TerminalSources :caveats="[{ text: data.caveat, label: 'how to read this' }]">
      <span>Source: each company’s 10-Q, 10-K or 20-F on SEC EDGAR.</span>
    </TerminalSources>
  </div>
</template>
