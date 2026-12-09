<script setup lang="ts">
const stamps = useStamps()

const props = defineProps<{ data: RaisesData }>()

const usd = (v: number) => compactUsd(v)

const KIND_LABEL = (r: RaiseView) =>
  r.instrument === 'notes' ? 'Notes' : RAISE_INSTRUMENT_LABELS[r.instrument]

const EVENT_LABEL: Readonly<Record<RaiseView['event'], string>> = {
  priced: 'Priced',
  closed: 'Closed',
  signed: 'Signed',
  program: 'Filed',
}

const BASIS_NOTE: Readonly<Record<RaiseView['amount_basis'], string | null>> = {
  principal: null,
  'gross-proceeds': null,
  commitment: 'committed, not drawn',
  'program-size': 'the most it may sell',
}

const issuers = computed(() => props.data.issuers.filter((i) => i.raises.length > 0))

/** Raise filings found at all: 0 read beside $7.5B of term-sheet notes would mislead. */
const found = (f: RaiseIssuer['filings']) => f.read + f.not_a_raise + f.unread + f.pending > 0

const summaryColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'raised', label: 'Sold', numeric: true },
  { key: 'committed', label: 'Loans signed', numeric: true },
  { key: 'programs', label: 'Programs filed', numeric: true },
  { key: 'filings', label: 'Raise filings' },
]
const summary = computed(() =>
  issuers.value
    .map((i) => ({
      key: i.ticker,
      company: i.name,
      ticker: i.ticker,
      raised: i.totals.raised_usd,
      committed: i.totals.committed_usd,
      programs: i.totals.programs_usd,
      filings: i.filings,
    }))
    .sort((a, b) => b.raised + b.committed - (a.raised + a.committed)),
)

/** The newest raises across every company: what a visitor came to see first. */
const latest = computed(() =>
  issuers.value
    .flatMap((i) => i.raises.map((r) => ({ i, r })))
    .sort((a, b) => b.r.date.localeCompare(a.r.date))
    .slice(0, 3),
)

/** "at $60.00 a share", "converts at $112.40 (32.5% over)": what the label leaves out. */
function terms(r: RaiseView): string[] {
  const out: string[] = []
  const dollars = (v: number) => `$${grouped(v, 2)}`
  if (r.price !== null && r.shares !== null) out.push(`at ${dollars(r.price)} a share`)
  if (r.conversion_price !== null) {
    const premium =
      r.conversion_premium_pct !== null ? ` (${percent(r.conversion_premium_pct)} over)` : ''
    out.push(`converts at ${dollars(r.conversion_price)}${premium}`)
  }
  if (r.warrant_strike !== null) out.push(`warrants struck at ${dollars(r.warrant_strike)}`)
  return out
}

const detailColumns: TableColumn[] = [
  { key: 'date', label: 'Date', class: 'whitespace-nowrap' },
  { key: 'kind', label: 'Kind' },
  { key: 'amount', label: 'Size', numeric: true },
  { key: 'label', label: 'What was sold' },
  { key: 'quote', label: 'In the filing’s words' },
]
const details = computed(() =>
  issuers.value.flatMap((i) =>
    [...i.raises]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((r) => ({
        key: `${i.ticker}|${r.accession_no}|${r.instrument}|${r.label}`,
        company: i.name,
        date: stamps.day(r.date),
        event: EVENT_LABEL[r.event],
        kind: KIND_LABEL(r),
        amount: raiseAmountText(r),
        basis: BASIS_NOTE[r.amount_basis],
        label: r.label,
        terms: terms(r),
        quote: r.quote,
        r,
      })),
  ),
)

const unreadColumns: TableColumn[] = [
  { key: 'filed', label: 'Filed', class: 'whitespace-nowrap' },
  { key: 'company', label: 'Company' },
  { key: 'form', label: 'Form' },
  { key: 'detail', label: 'Why it isn’t read' },
]
const unread = computed(() =>
  props.data.unread.map((u) => ({
    key: u.accession_no,
    filed: stamps.day(u.filed),
    company: u.ticker,
    form: u.form,
    detail: u.detail ?? 'The reader doesn’t know this filing’s shape yet.',
    source_url: u.source_url,
  })),
)
</script>

<template>
  <div class="space-y-6">
    <p v-if="latest.length" class="text-sm text-muted">
      Newest:
      <template v-for="({ i, r }, n) in latest" :key="`${i.ticker}|${r.accession_no}|${r.label}`"
        >{{ n ? '; ' : '' }}<span class="text-highlighted">{{ i.name }}</span>{{ ' ' }}
        <span class="font-mono text-highlighted">{{ raiseAmountText(r) }}</span>
        {{ KIND_LABEL(r).toLowerCase() }}, {{ stamps.day(r.date) }}</template
      >.
    </p>

    <TerminalTable
      caption="What each tracked company raised since 2024, in US dollars"
      :columns="summaryColumns"
      :rows="summary"
      :row-key="(r) => r.key"
      nested
    >
      <template #cell-company="{ row }">
        {{ row.company }}
        <span class="ml-1 font-mono text-highlighted">{{ row.ticker }}</span>
      </template>
      <template #cell-raised="{ row }">
        <span v-if="row.raised">{{ usd(row.raised) }}</span>
        <span v-else class="text-muted">—</span>
      </template>
      <template #cell-committed="{ row }">
        <span v-if="row.committed">{{ usd(row.committed) }}</span>
        <span v-else class="text-muted">—</span>
      </template>
      <template #cell-programs="{ row }">
        <span v-if="row.programs">{{ usd(row.programs) }}</span>
        <span v-else class="text-muted">—</span>
      </template>
      <template #cell-filings="{ row }">
        <span
          v-if="!found(row.filings)"
          class="text-muted"
          title="No 8-K or prospectus supplement since 2024 reports a raise. Its notes come from term sheets and pricing releases."
          >—</span
        >
        <template v-else>{{ row.filings.read }} read</template>
        <span v-if="row.filings.not_a_raise" class="text-muted"
          >· {{ row.filings.not_a_raise }} not a raise</span
        >
        <span v-if="row.filings.unread" class="text-muted"
          >· {{ row.filings.unread }} not yet read</span
        >
        <span v-if="row.filings.pending" class="text-muted"
          >· {{ row.filings.pending }} waiting</span
        >
      </template>
    </TerminalTable>

    <TerminalTable
      caption="Every raise, newest first, with the filing’s words"
      :columns="detailColumns"
      :rows="details"
      :row-key="(r) => r.key"
      :group="(r) => r.company"
      align="top"
      nested
    >
      <template #cell-date="{ row }">
        {{ row.date }}
        <span class="block text-xs text-muted">{{ row.event }}</span>
        <span class="block">
          <TerminalProvenanceTag :source-url="row.r.source_url" :fetched-at="row.r.fetched_at" />
        </span>
      </template>
      <template #cell-amount="{ row }">
        <span v-if="row.amount">{{ row.amount }}</span>
        <span v-else class="text-muted">—</span>
        <span v-if="row.basis" class="block text-xs text-muted">{{ row.basis }}</span>
      </template>
      <template #cell-label="{ row }">
        {{ row.label }}
        <span v-for="t in row.terms" :key="t" class="block text-xs text-muted">{{ t }}</span>
      </template>
      <template #cell-quote="{ row }">
        <span class="text-muted">{{ row.quote }}</span>
      </template>
    </TerminalTable>

    <TerminalExpand
      v-if="unread.length"
      :show="`${grouped(unread.length)} raise ${unread.length === 1 ? 'filing' : 'filings'} not read yet`"
      hide="Hide the filings not read yet"
    >
      <TerminalTable
        caption="Filings that report a raise in a shape the reader doesn’t know yet"
        :columns="unreadColumns"
        :rows="unread"
        :row-key="(r) => r.key"
        nested
      >
        <template #cell-form="{ row }">
          <TerminalSourceLink
            :url="row.source_url"
            class="text-primary underline underline-offset-2"
            >{{ row.form }}</TerminalSourceLink
          >
        </template>
        <template #cell-detail="{ row }">
          <span class="text-muted">{{ row.detail }}</span>
        </template>
      </TerminalTable>
    </TerminalExpand>

    <TerminalGap v-for="g in data.gaps" :key="g.id" inline :title="g.title" :reason="g.reason" />
    <TerminalSources :caveats="[{ text: data.caveat, label: 'how to read this' }]">
      <span>Source: each company’s 8-Ks and prospectus supplements on SEC EDGAR.</span>
    </TerminalSources>
  </div>
</template>
