<script setup lang="ts">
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

const YEAR_MS = 365 * 86_400_000
/** A deal priced more than two years before the page's data says little about credit now. */
const stale = (d: CreditDeal | null) =>
  d !== null &&
  Date.parse(`${d.trade_date}T00:00:00Z`) < Date.parse(props.data.as_of ?? '') - 2 * YEAR_MS

/** Why a deal shows no spread over Treasuries. */
const noSpreadReason = (d: CreditDeal) =>
  d.tranches.every((t) => /floating/i.test(t.label))
    ? 'Floating-rate notes price over SOFR, not Treasuries.'
    : 'The filing states no spread over Treasuries, and none could be worked out from the coupon.'

const issuerGap = (ticker: string) => props.data.gaps.find((g) => g.id === `issuer:${ticker}`)
/** The gaps the folded "None filed" line doesn't already name. */
const otherGaps = computed(() => props.data.gaps.filter((g) => !g.id.startsWith('issuer:')))

// On a phone both tables stack, so the spreads sit under the company instead of off
// the right edge. A company is a few short lines: its figures share lines, each behind
// its label, since eighteen companies at a line a figure ran four screens.
const summaryColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  { key: 'role', label: 'Role', stack: 'inline', class: 'max-sm:basis-full! max-sm:text-muted' },
  { key: 'date', label: 'Last priced', hint: 'over Treasuries', stack: 'labelled' },
  { key: 'rating', label: 'Rating', hint: 'composite', stack: 'labelled' },
  { key: 's5', label: '5-year', numeric: true, hint: 'over Treasuries', stack: 'labelled' },
  { key: 's10', label: '10-year', numeric: true, hint: 'over Treasuries', stack: 'labelled' },
  {
    key: 'change',
    label: 'Change',
    numeric: true,
    hint: '5-year, vs deal before',
    stack: 'labelled',
  },
  {
    key: 'market',
    label: 'vs market',
    numeric: true,
    hint: '5-year, same rating',
    stack: 'labelled',
  },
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
      date: d ? stamps.day(d.trade_date) : '',
      rating: d?.composite ?? '—',
      grade: d?.grade ?? null,
      s5: d ? bp(d.spread_5y) : '',
      s10: d ? bp(d.spread_10y) : '',
      change: signedBp(i.change_5y),
      market:
        d && d.spread_5y !== null && d.market_5y !== null
          ? signedBp(Math.round((d.spread_5y - d.market_5y) * 10) / 10)
          : '—',
      median: d?.market_5y ?? null,
      noSpread: d !== null && d.spread_5y === null && d.spread_10y === null,
      stale: stale(d),
      derived: d ? derived(d) : false,
      deal: d,
    }
  }),
)

// The answer the table holds: the newest deal priced furthest over its rating's market, in the last year.
const widest = computed(() => {
  const yearAgo = Date.parse(props.data.as_of ?? '') - YEAR_MS
  return (
    summary.value
      .filter(
        (r) =>
          r.deal?.spread_5y != null &&
          r.deal.market_5y != null &&
          Date.parse(`${r.deal.trade_date}T00:00:00Z`) >= yearAgo,
      )
      .map((r) => ({ r, over: r.deal!.spread_5y! - r.deal!.market_5y! }))
      .sort((a, b) => b.over - a.over)[0] ?? null
  )
})

// The company heads each group, so a row is named by its date.
const dealColumns: TableColumn[] = [
  { key: 'date', label: 'Priced', class: 'whitespace-nowrap' },
  { key: 'ratings', label: 'Ratings printed', hint: 'Moody’s / S&P / Fitch', stack: 'labelled' },
  { key: 's5', label: '5-year', numeric: true, stack: 'labelled' },
  { key: 's10', label: '10-year', numeric: true, stack: 'labelled' },
  { key: 'size', label: 'Size', numeric: true, hint: 'USD tranches', stack: 'labelled' },
  { key: 'notes', label: 'Tranches', class: 'min-w-48 max-sm:min-w-0', stack: 'inline' },
]
const deals = computed(() =>
  props.data.issuers.flatMap((i) =>
    [...i.deals].reverse().map((d) => ({
      key: d.offering_id,
      company: i.name,
      date: stamps.day(d.trade_date),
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
      stale: stale(d),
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
    <p v-if="widest" class="text-sm text-muted">
      Widest against its rating in the last year:
      <span class="text-highlighted">{{ widest.r.company }}</span>, 5-year at
      <span class="font-mono text-highlighted">{{ bp(widest.r.deal!.spread_5y) }}</span> on
      {{ widest.r.date }}, against a {{ widest.r.rating }} median of
      {{ bp(widest.r.deal!.market_5y) }}.
    </p>
    <TerminalTable
      caption="Each tracked company’s newest debt deal: its composite rating and its spread over Treasuries at 5 and 10 years the day it priced"
      :columns="summaryColumns"
      :rows="summary"
      :row-key="(r) => r.key"
      :gap="(r) => r.deal === null"
      :fold-gaps="() => 'no-deal'"
      :row-name="(r) => r.company"
      :row-class="(r) => (r.stale ? 'text-muted' : undefined)"
      nested
      stack
    >
      <template #cell-date="{ row }">
        <span
          :title="row.stale ? 'No deal read in the two years since' : undefined"
          :class="row.stale ? 'text-muted' : undefined"
          >{{ row.date }}</span
        >
      </template>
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
        <!-- design-check-ignore: a floating-rate note has no spread to Treasuries; not a gap. -->
        <TerminalGap
          v-if="row.noSpread"
          inline
          title="No Treasury spread"
          :reason="noSpreadReason(row.deal!)"
          :name="`Why ${row.company} shows no spread`"
        />
        <span
          v-else
          :title="row.derived ? 'No term sheet: the coupon less the Treasury yield' : undefined"
          >{{ row.derived && row.deal?.spread_5y !== null ? '≈' : '' }}{{ row.s5 }}</span
        >
      </template>
      <template #cell-s10="{ row }">
        <span v-if="!row.noSpread">{{ row.s10 }}</span>
      </template>
      <template #cell-market="{ row }">
        <span>{{ row.market }}</span>
        <span v-if="row.median !== null" class="text-xs text-muted max-sm:ml-1.5 sm:block"
          >{{ row.rating }} median {{ bp(row.median) }}</span
        >
      </template>
      <template #gap="{ row, rows }">
        <TerminalGap v-if="rows" inline :title="EMPTY.noneFiled" />
        <TerminalGap
          v-else
          inline
          :title="EMPTY.noneFiled"
          :reason="issuerGap(row.ticker)?.reason"
          :name="`Why: no deal read for ${row.company}`"
        />
      </template>
      <template #fold-name="{ row }">
        {{ row.company
        }}<TerminalCaveatMark
          v-if="issuerGap(row.ticker)"
          :name="`Why: no deal read for ${row.company}`"
          :text="issuerGap(row.ticker)!.reason"
          class="-mr-1.5 align-middle"
        />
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
        heading="Median 5-year spread by rating"
        title="Median 5-year new-issue spread over Treasuries a month, by rating, every issuer’s term sheets"
      />
    </div>

    <!-- The table above is each company's newest deal, so the full list opens on request:
         102 deals stacked ran 23 phone screens. -->
    <div id="deals">
      <TerminalExpand
        :show="`All ${grouped(deals.length)} deals, by company`"
        hide="Hide the deals"
      >
        <TerminalTable
          caption="Every deal of the tracked companies, newest first, with each tranche’s spread"
          :columns="dealColumns"
          :rows="deals"
          :row-key="(r) => r.key"
          :group="(r) => r.company"
          :row-class="(r) => (r.stale ? 'text-muted' : undefined)"
          align="top"
          nested
          stack
        >
          <template #cell-date="{ row }">
            {{ row.date }}
            <span class="block">
              <TerminalProvenanceTag
                :source-url="row.deal.source_url"
                :fetched-at="row.deal.fetched_at"
              />
            </span>
          </template>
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
        </TerminalTable>
      </TerminalExpand>
    </div>

    <TerminalGap v-for="g in otherGaps" :key="g.id" inline :title="g.title" :reason="g.reason" />
    <TerminalSources :caveats="[{ text: data.caveat, label: 'how to read this' }]">
      <span
        >Source: each company’s SEC filings. Treasury yields: U.S. Department of the Treasury.</span
      >
    </TerminalSources>
  </div>
</template>
