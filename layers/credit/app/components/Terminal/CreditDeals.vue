<script setup lang="ts">
// The tracked companies' new-issue debt: one row per company with its newest deal, then
// every deal by company. A spread is what the market charged the day the deal priced.
// An 8-K note's spread is derived from its coupon and says so on its row, and a campus
// builder's notes name the campus they fund.

const stamps = useStamps()

const props = defineProps<{ data: CreditData }>()

const bp = (v: number | null) => (v === null ? '—' : `${count(v)}bp`)
const signedBp = (v: number | null) => (v === null ? '—' : `${v > 0 ? '+' : ''}${count(v)}bp`)
const ratings = (d: CreditDeal) =>
  [d.moodys, d.sp, d.fitch].filter((r): r is string => r !== null).join(' / ') || '—'

/**
 * The deal a company's row reads: its newest with a spread over Treasuries, so a newer euro
 * or floating-rate-only deal doesn't blank the row; else its newest deal.
 */
const latest = (i: CreditIssuerView) =>
  i.deals.find((d) => d.offering_id === i.latest_priced) ?? i.deals.at(-1) ?? null
const derived = (d: CreditDeal) => d.basis === 'pricing-release'

// On a phone both tables stack, so the spreads sit under the company instead of off
// the right edge.
const summaryColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'role', label: 'Role', stack: 'inline', class: 'max-sm:text-muted' },
  { key: 'date', label: 'Last priced', hint: 'over Treasuries' },
  { key: 'rating', label: 'Rating', hint: 'composite' },
  { key: 's5', label: '5-year', numeric: true, hint: 'over Treasuries' },
  { key: 's10', label: '10-year', numeric: true, hint: 'over Treasuries' },
  { key: 'change', label: 'Change', numeric: true, hint: '5-year, vs deal before' },
  { key: 'market', label: 'Market', numeric: true, hint: '5-year, same rating' },
  { key: 'source', label: 'Source', keep: true, stack: 'inline' },
]
const summary = computed(() =>
  props.data.issuers.map((i) => {
    const d = latest(i)
    return {
      key: i.ticker,
      company: i.name,
      ticker: i.ticker,
      role: i.role,
      date: d ? stamps.date(d.trade_date) : '',
      rating: d?.composite ?? '—',
      grade: d?.grade ?? null,
      s5: d ? bp(d.spread_5y) : '',
      s10: d ? bp(d.spread_10y) : '',
      change: signedBp(i.change_5y),
      market: d ? bp(d.market_5y) : '',
      derived: d ? derived(d) : false,
      deal: d,
    }
  }),
)

// The company heads each group, so a row is named by its date.
const dealColumns: TableColumn[] = [
  { key: 'date', label: 'Priced', class: 'whitespace-nowrap' },
  { key: 'ratings', label: 'Ratings printed', hint: 'Moody’s / S&P / Fitch' },
  { key: 's5', label: '5-year', numeric: true },
  { key: 's10', label: '10-year', numeric: true },
  { key: 'size', label: 'Size', numeric: true, hint: 'USD tranches' },
  { key: 'notes', label: 'Tranches', class: 'min-w-48' },
  { key: 'source', label: 'Source', stack: 'inline' },
]
const deals = computed(() =>
  props.data.issuers.flatMap((i) =>
    [...i.deals].reverse().map((d) => ({
      key: d.offering_id,
      company: i.name,
      date: stamps.date(d.trade_date),
      ratings: d.basis === 'term-sheet' ? ratings(d) : 'not printed',
      s5: bp(d.spread_5y),
      s10: bp(d.spread_10y),
      size: d.principal_usd === null ? '—' : compactUsd(d.principal_usd),
      notes: d.tranches
        .map((t) => {
          const s =
            t.spread_bp === null
              ? ''
              : ` ${t.spread_basis === 'derived' ? '≈' : ''}T+${count(t.spread_bp)}`
          return `${t.label}${t.currency === 'USD' ? '' : ` (${t.currency})`}${s}`
        })
        .join('; '),
      derived: derived(d),
      deal: d,
    })),
  ),
)

const market5 = computed(() => {
  const series = props.data.market.filter((s) => s.tenor === 5 && s.points.length > 0)
  const months = [...new Set(series.flatMap((s) => s.points.map((p) => p.month)))].sort()
  return {
    months,
    series: series.map((s) => ({
      id: s.bucket,
      label: s.label,
      values: months.map((m) => s.points.find((p) => p.month === m)?.median_bp ?? null),
    })),
  }
})
</script>

<template>
  <div class="space-y-6">
    <TerminalTable
      caption="Each tracked company’s newest debt deal: its composite rating and its spread over Treasuries at 5 and 10 years the day it priced"
      :columns="summaryColumns"
      :rows="summary"
      :row-key="(r) => r.key"
      :gap="(r) => r.deal === null"
      :fold-gaps="() => 'no-deal'"
      :row-name="(r) => r.company"
      nested
      stack
    >
      <template #cell-company="{ row }">
        {{ row.company }}
        <span class="ml-1 font-mono text-highlighted">{{ row.ticker }}</span>
      </template>
      <template #cell-rating="{ row }">
        <span :class="row.grade === 'high yield' ? 'text-warning' : 'text-default'">{{
          row.rating
        }}</span>
      </template>
      <template #cell-s5="{ row }">
        <span>{{ row.s5 }}</span>
        <span v-if="row.derived" class="ml-1 text-muted">derived</span>
      </template>
      <template #gap>
        <span class="text-muted">No deal read yet</span>
      </template>
      <template #cell-source="{ row }">
        <TerminalProvenanceTag
          v-if="row.deal"
          :source-url="row.deal.source_url"
          :fetched-at="row.deal.fetched_at"
        />
      </template>
    </TerminalTable>

    <div v-if="market5.series.length" class="space-y-1">
      <TerminalLineChart
        :x="market5.months"
        :series="market5.series"
        :format="(v) => `${count(v)}bp`"
        :x-label="monthYear"
        title="Median 5-year new-issue spread over Treasuries a month, by rating, every issuer’s term sheets"
      />
      <p class="text-xs text-muted">
        Every issuer’s term sheets on EDGAR, months with five deals or more in a rating.
      </p>
    </div>

    <TerminalTable
      caption="Every deal of the tracked companies, newest first, with each tranche’s spread"
      :columns="dealColumns"
      :rows="deals"
      :row-key="(r) => r.key"
      :group="(r) => r.company"
      align="top"
      nested
      stack
    >
      <template #cell-notes="{ row }">
        <span class="text-muted">{{ row.notes }}</span>
        <span v-if="row.derived" class="mt-1 block text-xs text-muted">
          Sold to institutions, no term sheet: ≈ is the coupon less the Treasury yield.
        </span>
        <span v-if="row.deal.campus" class="mt-1 block text-xs text-default">
          Funds {{ row.deal.campus.campus }}
          <NuxtLink
            v-if="row.deal.campus.sites.length"
            to="/power#campus-debt"
            class="ml-1 whitespace-nowrap text-primary underline underline-offset-2"
            >site debt</NuxtLink
          >
        </span>
      </template>
      <template #cell-source="{ row }">
        <TerminalProvenanceTag
          :source-url="row.deal.source_url"
          :fetched-at="row.deal.fetched_at"
        />
      </template>
    </TerminalTable>

    <TerminalGap v-for="g in data.gaps" :key="g.id" inline :title="g.title" :reason="g.reason" />
    <TerminalSources :caveats="[{ text: data.caveat, label: 'how to read this' }]">
      <span
        >Source: each company’s SEC filings. Treasury yields: U.S. Department of the Treasury.</span
      >
    </TerminalSources>
  </div>
</template>
