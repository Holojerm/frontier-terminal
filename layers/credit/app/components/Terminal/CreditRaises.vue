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

/** The summary's three totals, each a figure or its gap. */
const TOTALS = ['raised', 'committed', 'programs'] as const
const summaryColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'raised', label: 'Sold', numeric: true, stack: 'labelled' },
  { key: 'committed', label: 'Loans signed', numeric: true, stack: 'labelled' },
  { key: 'programs', label: 'Programs filed', numeric: true, stack: 'labelled' },
  { key: 'filings', label: 'Raise filings', stack: 'hide' },
]
const summary = computed(() =>
  issuers.value
    .map((i) => ({
      key: i.ticker,
      company: i.name,
      ticker: i.ticker,
      raised: creditMeasured(raiseTotalGap(i, 'raised'), () => usd(i.totals.raised_usd)),
      committed: creditMeasured(raiseTotalGap(i, 'committed'), () => usd(i.totals.committed_usd)),
      programs: creditMeasured(raiseTotalGap(i, 'programs'), () => usd(i.totals.programs_usd)),
      size: i.totals.raised_usd + i.totals.committed_usd,
      filings: i.filings,
    }))
    .sort((a, b) => b.size - a.size),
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
  { key: 'kind', label: 'Kind', stack: 'inline' },
  { key: 'amount', label: 'Size', numeric: true, stack: 'inline' },
  { key: 'label', label: 'What was sold', stack: 'inline' },
  { key: 'quote', label: 'In the filing’s words', stack: 'inline' },
]
/** A phone stacks each raise to about 100px, and /credit holds three panels of this size. */
const RAISE_PAGE_SIZE = 5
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
        amount: creditMeasured(raiseAmountGap(r), () => raiseAmountText(r)),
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

const MONTHS_LABEL = (m: number | null) => (m === 12 ? 'Year' : m ? `${m} months` : 'Period')

const checkColumns: TableColumn[] = [
  { key: 'period', label: 'Period', class: 'whitespace-nowrap' },
  { key: 'debt', label: 'Borrowed', numeric: true },
  { key: 'equity', label: 'Shares sold', numeric: true },
  { key: 'read', label: 'Raises read', numeric: true },
  { key: 'unexplained', label: 'Not explained', numeric: true },
]
/** Each cash-flow statement beside the raises read for the same months. */
const checks = computed(() =>
  props.data.issuers.flatMap((i) =>
    i.financing.map((f) => {
      const aside: string[] = []
      if (f.read.loans_signed)
        aside.push(`${usd(f.read.loans_signed)} of loans signed, not counted`)
      if (f.filed.short_term) aside.push(`${usd(f.filed.short_term)} short-term borrowing, net`)
      if (f.filed.partners) aside.push(`${usd(f.filed.partners)} from partners in its projects`)
      if (f.read.non_usd)
        aside.push(`${f.read.non_usd} raise${f.read.non_usd === 1 ? '' : 's'} in another currency`)
      return {
        key: `${i.ticker}|${f.accession_no}|${f.period_end}|${f.months}`,
        company: i.name,
        period: `${MONTHS_LABEL(f.months)} to ${stamps.day(f.period_end)}`,
        form: f.form,
        debt: creditMeasured(cashFlowGap(f, 'debt'), () => usd(f.filed.debt)),
        equity: creditMeasured(cashFlowGap(f, 'equity'), () => usd(f.filed.equity)),
        atm: f.filed.atm,
        read: f.read.debt + f.read.equity + f.read.atm_sales,
        unexplained: f.unexplained,
        aside,
        f,
      }
    }),
  ),
)

const flagged = computed(() => checks.value.filter((c) => c.f.flagged))
/** The largest gaps, named in the line above the table; the rest are in it. */
const largest = computed(() =>
  [...flagged.value].sort((a, b) => b.unexplained - a.unexplained).slice(0, 4),
)

const atmColumns: TableColumn[] = [
  { key: 'period', label: 'Period', class: 'whitespace-nowrap' },
  { key: 'shares', label: 'Shares', numeric: true },
  { key: 'amount', label: 'Proceeds', numeric: true },
  { key: 'quote', label: 'In the filing’s words' },
]
const atm = computed(() =>
  props.data.issuers.flatMap((i) =>
    i.atm_sales.map((a) => ({
      key: `${i.ticker}|${a.accession_no}|${a.period_start}|${a.period_end}|${a.amount}`,
      company: i.name,
      period: `${stamps.day(a.period_start)} to ${stamps.day(a.period_end)}`,
      shares: creditMeasured(atmSharesGap(a), () => compactCount(a.shares!)),
      amount: raiseAmountText(a),
      basis: a.amount_basis === 'net-proceeds' ? 'after fees' : 'before fees',
      quote: a.quote,
      a,
    })),
  ),
)

const privateColumns: TableColumn[] = [
  { key: 'first_sale', label: 'First sale', class: 'whitespace-nowrap' },
  { key: 'securities', label: 'What was sold' },
  { key: 'offered', label: 'Offered', numeric: true },
  { key: 'sold', label: 'Sold', numeric: true },
  { key: 'investors', label: 'Investors', numeric: true },
]
const rounds = computed(() =>
  props.data.private.flatMap((p) =>
    p.offerings.map((o) => ({
      key: `${p.entity_id}|${o.offering_key}`,
      company: p.name,
      first_sale: o.first_sale ? stamps.day(o.first_sale) : 'Not yet',
      securities: o.securities.join(', '),
      clarification: o.clarification,
      offered: o.total_offering,
      sold: o.amount_sold,
      investors: creditMeasured(formDInvestorsGap(o), () => grouped(o.investors!)),
      notices: o.notices,
      o,
    })),
  ),
)

const figures = useFigures()
const money = (amount: number, currency: 'USD' | 'EUR') =>
  currency === 'EUR' ? figures.usd(amount).replace('$', '€') : figures.usd(amount)

// On a phone the table stacks, so the amounts sit under the date.
const reportedColumns: TableColumn[] = [
  { key: 'first', label: 'First reported', class: 'whitespace-nowrap' },
  { key: 'amount', label: 'Amount', numeric: true, hint: 'median of the reports' },
  { key: 'valuation', label: 'Valuation', numeric: true },
  { key: 'reports', label: 'Reports', numeric: true },
]
const reportedRounds = computed(() =>
  props.data.reported_rounds.map((r) => ({
    key: `${r.lab}|${r.currency}|${r.first_reported}`,
    lab: labName(r.lab),
    r,
  })),
)

const vehicleColumns: TableColumn[] = [
  { key: 'note', label: 'Notes' },
  { key: 'latest', label: 'Marked at', numeric: true },
  { key: 'prior', label: 'The period before', numeric: true },
]
const vehicleNotes = computed(() =>
  props.data.vehicles.flatMap((v) =>
    v.notes.map((n) => ({
      key: `${v.id}|${n.cusip}`,
      vehicle: `${v.issuer}, for ${v.tenant} in ${v.campus}`,
      n,
      latest: n.marks[0] ?? null,
      prior: n.marks[1] ?? null,
    })),
  ),
)
const ROLE_LABEL = { issuer: 'The vehicle', tenant: 'The tenant', support: 'Support' } as const
const price = (p: number) => grouped(p, 2)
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
      stack
    >
      <template #cell-company="{ row }">
        {{ row.company }}
        <span class="ml-1 font-mono text-highlighted">{{ row.ticker }}</span>
      </template>
      <!-- A total with nothing in it states why. On a phone the cell drops out (data-empty):
           the row prints the totals the company has. -->
      <template v-for="k in TOTALS" :key="k" #[`cell-${k}`]="{ row }">
        <span :data-empty="row[k].gap ? '' : undefined"><TerminalMeasured :of="row[k]" /></span>
      </template>
      <template #cell-filings="{ row }">
        <TerminalGap
          v-if="!found(row.filings)"
          inline
          :title="EMPTY.noneFiled"
          reason="No 8-K or prospectus supplement since 2024 reports a raise. Its notes come from term sheets and pricing releases."
          :name="`Why ${row.company} has no raise filing`"
        />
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

    <div id="raise-list" class="scroll-mt-24">
      <TerminalPager
        v-slot="{ rows: page }"
        :rows="details"
        :size="RAISE_PAGE_SIZE"
        param="raises"
        hash="#raise-list"
        label="Raise pages"
      >
        <TerminalTable
          caption="Every raise, newest first, with the filing’s words"
          :columns="detailColumns"
          :rows="page"
          :row-key="(r) => r.key"
          :group="(r) => r.company"
          align="top"
          nested
          stack
        >
          <template #cell-date="{ row }">
            {{ row.date }}
            <span class="block text-xs text-muted max-sm:ml-1.5 max-sm:inline">{{
              row.event
            }}</span>
            <span class="block max-sm:ml-1.5 max-sm:inline">
              <TerminalProvenanceTag
                :source-url="row.r.source_url"
                :fetched-at="row.r.fetched_at"
              />
            </span>
          </template>
          <template #cell-amount="{ row }">
            <TerminalMeasured :of="row.amount" />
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
      </TerminalPager>
    </div>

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

    <div v-if="checks.length" class="space-y-2">
      <p class="text-sm text-muted">
        <template v-if="flagged.length"
          >{{ flagged.length }} of {{ checks.length }} periods show more borrowing or share sales
          than the raises read explain. The largest:
          <span v-for="(c, n) in largest" :key="c.key"
            >{{ n ? ', ' : '' }}<span class="text-highlighted">{{ c.company }}</span>
            {{ usd(c.unexplained) }}</span
          >.</template
        >
        <template v-else
          >The raises read explain what each cash-flow statement says was borrowed and
          sold.</template
        >
      </p>
      <TerminalExpand
        :show="`The cash-flow check, ${grouped(checks.length)} periods`"
        hide="Hide the cash-flow check"
      >
        <TerminalTable
          caption="The cash-flow check: what each statement says was borrowed and sold, beside the raises read"
          :columns="checkColumns"
          :rows="checks"
          :row-key="(r) => r.key"
          :group="(r) => r.company"
          align="top"
          nested
        >
          <template #cell-period="{ row }">
            {{ row.period }}
            <span class="block text-xs text-muted">{{ row.form }}</span>
            <span class="block">
              <TerminalProvenanceTag
                :source-url="row.f.source_url"
                :fetched-at="row.f.fetched_at"
              />
            </span>
          </template>
          <template #cell-debt="{ row }"><TerminalMeasured :of="row.debt" /></template>
          <template #cell-equity="{ row }">
            <TerminalMeasured :of="row.equity" />
            <span v-if="row.atm" class="block text-xs text-muted"
              >{{ usd(row.atm) }} at market</span
            >
          </template>
          <template #cell-read="{ row }">
            <!-- Our own count of what was read: with none in the period it is a real zero. -->
            {{ usd(row.read) }}
            <span v-for="t in row.aside" :key="t" class="block text-xs text-muted">{{ t }}</span>
          </template>
          <template #cell-unexplained="{ row }">
            <span :class="row.f.flagged ? 'font-semibold text-highlighted' : undefined">{{
              usd(row.unexplained)
            }}</span>
            <span v-if="row.f.flagged" class="block text-xs text-muted"
              >over $250M and a fifth of the filed total</span
            >
          </template>
        </TerminalTable>
      </TerminalExpand>
    </div>

    <div v-if="atm.length" class="space-y-2">
      <TerminalExpand
        :show="`Shares sold at the market, ${grouped(atm.length)} periods`"
        hide="Hide the at-the-market sales"
      >
        <TerminalTable
          caption="Shares sold at the market, as the quarterly and annual reports state them"
          :columns="atmColumns"
          :rows="atm"
          :row-key="(r) => r.key"
          :group="(r) => r.company"
          align="top"
          nested
        >
          <template #cell-period="{ row }">
            {{ row.period }}
            <span class="block text-xs text-muted">{{ row.a.form }}</span>
            <span class="block">
              <TerminalProvenanceTag
                :source-url="row.a.source_url"
                :fetched-at="row.a.fetched_at"
              />
            </span>
          </template>
          <template #cell-shares="{ row }">
            <TerminalMeasured :of="row.shares" />
          </template>
          <template #cell-amount="{ row }">
            {{ row.amount }}
            <span class="block text-xs text-muted">{{ row.basis }}</span>
          </template>
          <template #cell-quote="{ row }">
            <span class="text-muted">{{ row.quote }}</span>
          </template>
        </TerminalTable>
      </TerminalExpand>
    </div>

    <div v-if="rounds.length" class="space-y-2">
      <TerminalExpand
        :show="`Private rounds on Form D, ${grouped(rounds.length)} offerings`"
        hide="Hide the private rounds"
      >
        <TerminalTable
          caption="Private rounds the companies reported to the SEC on Form D"
          :columns="privateColumns"
          :rows="rounds"
          :row-key="(r) => r.key"
          :group="(r) => r.company"
          align="top"
          nested
        >
          <template #cell-first_sale="{ row }">
            {{ row.first_sale }}
            <span class="block text-xs text-muted">
              <TerminalSourceLink
                :url="row.o.source_url"
                class="text-primary underline underline-offset-2"
                >{{ row.o.form }}, {{ stamps.day(row.o.filed) }}</TerminalSourceLink
              >
            </span>
            <span class="block">
              <TerminalProvenanceTag
                :source-url="row.o.source_url"
                :fetched-at="row.o.fetched_at"
              />
            </span>
          </template>
          <template #cell-securities="{ row }">
            {{ row.securities }}
            <span v-if="row.clarification" class="block text-xs text-muted">{{
              row.clarification
            }}</span>
          </template>
          <template #cell-offered="{ row }">
            <span v-if="row.offered !== null">{{ usd(row.offered) }}</span>
            <span v-else class="text-muted">no cap stated</span>
          </template>
          <template #cell-sold="{ row }">{{ usd(row.sold) }}</template>
          <template #cell-investors="{ row }">
            <TerminalMeasured :of="row.investors" />
          </template>
        </TerminalTable>
      </TerminalExpand>
    </div>

    <div v-if="reportedRounds.length" class="space-y-2">
      <TerminalExpand
        :show="`The labs’ rounds as the press reported them, ${grouped(reportedRounds.length)} rounds`"
        hide="Hide the reported rounds"
      >
        <p class="text-sm text-muted">
          Reported, unconfirmed. No filing we read confirms these. Each is two or more headlines
          that put a round of about the same size within weeks of each other, and none is added to
          the totals above.
        </p>
        <TerminalTable
          caption="The private labs’ funding rounds as the press reported them, unconfirmed"
          :columns="reportedColumns"
          :rows="reportedRounds"
          :row-key="(r) => r.key"
          :group="(r) => r.lab"
          align="top"
          nested
        >
          <template #cell-first="{ row }">
            {{ stamps.day(row.r.first_reported) }}
            <span class="block text-xs text-muted">
              <TerminalSourceLink
                :url="row.r.first.url"
                class="text-primary underline underline-offset-2"
                >{{ row.r.first.outlet }}</TerminalSourceLink
              >
            </span>
            <span v-if="row.r.in_talks_from" class="block text-xs text-muted"
              >In talks from {{ stamps.day(row.r.in_talks_from) }}</span
            >
            <span class="block">
              <TerminalProvenanceTag
                :source-url="row.r.first.source_url"
                :fetched-at="row.r.first.fetched_at"
              />
            </span>
          </template>
          <template #cell-amount="{ row }">
            {{ money(row.r.amount, row.r.currency) }}
            <span v-if="row.r.low !== row.r.high" class="block text-xs text-muted"
              >{{ money(row.r.low, row.r.currency) }} to
              {{ money(row.r.high, row.r.currency) }}</span
            >
          </template>
          <template #cell-valuation="{ row }">
            <span v-if="row.r.valuation !== null">{{
              money(row.r.valuation, row.r.currency)
            }}</span>
            <span v-else class="text-muted">{{ EMPTY.notDisclosed }}</span>
          </template>
          <template #cell-reports="{ row }">{{ grouped(row.r.reports) }}</template>
        </TerminalTable>
      </TerminalExpand>
    </div>

    <div v-if="data.vehicles.length" class="space-y-2">
      <TerminalExpand
        :show="`Campus vehicles’ notes, ${grouped(data.vehicles.length)} vehicles`"
        hide="Hide the campus vehicles"
      >
        <p class="text-sm text-muted">
          These vehicles sold notes to fund a campus a tracked company leases. They file nothing
          themselves. Another company’s filing names each one, and the funds that hold the notes
          report the price they marked them at.
        </p>
        <TerminalTable
          v-if="vehicleNotes.length"
          caption="Campus vehicles’ notes, as the funds that hold them report them on Form N-PORT"
          :columns="vehicleColumns"
          :rows="vehicleNotes"
          :row-key="(r) => r.key"
          :group="(r) => r.vehicle"
          align="top"
          nested
        >
          <template #cell-note="{ row }">
            <span class="font-mono">{{ row.n.coupon !== null ? `${row.n.coupon}%` : '' }}</span>
            {{ row.n.maturity ? `due ${stamps.day(row.n.maturity)}` : '' }}
            <span class="block text-xs text-muted">CUSIP {{ row.n.cusip }}</span>
          </template>
          <template #cell-latest="{ row }">
            <template v-if="row.latest">
              <span class="font-mono">{{ price(row.latest.price) }}</span>
              <span class="block text-xs text-muted"
                >{{ stamps.day(row.latest.period) }}, {{ grouped(row.latest.funds) }}
                {{ row.latest.funds === 1 ? 'fund' : 'funds' }}, {{ price(row.latest.low) }} to
                {{ price(row.latest.high) }}</span
              >
              <span class="block">
                <TerminalProvenanceTag
                  :source-url="row.latest.holdings[0]!.source_url"
                  :fetched-at="row.latest.holdings[0]!.fetched_at"
                />
              </span>
            </template>
          </template>
          <template #cell-prior="{ row }">
            <template v-if="row.prior">
              <span class="font-mono">{{ price(row.prior.price) }}</span>
              <span class="block text-xs text-muted">{{ stamps.day(row.prior.period) }}</span>
            </template>
            <span v-else class="text-muted">{{ EMPTY.notCovered }}</span>
          </template>
        </TerminalTable>
        <dl class="space-y-3 text-sm">
          <div v-for="v in data.vehicles" :key="v.id">
            <dt class="text-highlighted">{{ v.issuer }}</dt>
            <dd v-for="(t, n) in v.ties" :key="n" class="text-muted">
              {{ ROLE_LABEL[t.role] }}: “{{ t.quote }}”
              <TerminalSourceLink
                :url="t.source_url"
                class="text-primary underline underline-offset-2"
                >{{ t.filer }}, {{ t.form }}</TerminalSourceLink
              >
            </dd>
          </div>
        </dl>
      </TerminalExpand>
    </div>

    <TerminalGap v-for="g in data.gaps" :key="g.id" inline :title="g.title" :reason="g.reason" />
    <TerminalSources :caveats="[{ text: data.caveat, label: 'how to read this' }]">
      <span
        >Source: each company’s 8-Ks, 6-Ks, prospectus supplements, 10-Qs, 10-Ks and 20-Fs, the
        private companies’ Form D notices, and funds’ N-PORT reports, on SEC EDGAR. The reported
        rounds are news headlines found through GDELT.</span
      >
    </TerminalSources>
  </div>
</template>
