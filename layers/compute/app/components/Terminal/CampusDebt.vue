<script setup lang="ts">
// The filed debt behind Epoch's sites: one row per deal, newest first, with the sites it
// funds, the release's words on its proceeds, and the tenant and backstop the issuer's
// lease filing names. A deal behind several sites (Core Scientific's) is one row.

import type { DataCentersData, SiteDebt } from '../../../shared/utils/compute-views'

const stamps = useStamps()

const props = defineProps<{ data: DataCentersData }>()

// On a phone each deal stacks under its site; the issuer's and parties' quotes
// run unlabelled (each names itself). Each quote carries its own source, so no
// source column runs off the panel's edge beside two long quotes.
const columns: TableColumn[] = [
  { key: 'sites', label: 'Site' },
  { key: 'issuer', label: 'Issuer', class: 'min-w-56 max-sm:min-w-0', stack: 'inline' },
  { key: 'date', label: 'Priced', stack: 'labelled' },
  { key: 'size', label: 'Size', numeric: true, stack: 'labelled' },
  { key: 'notes', label: 'Notes', hint: '≈ coupon less Treasury', stack: 'labelled' },
  {
    key: 'parties',
    label: 'Tenant and backstop',
    class: 'min-w-56 max-sm:min-w-0',
    stack: 'inline',
  },
]

const note = (n: SiteDebt['notes'][number]) => {
  const price =
    n.price_to_public === null || n.price_to_public === 100 ? '' : ` at ${n.price_to_public}%`
  const spread =
    n.spread_bp === null ? '' : ` ${n.spread_basis === 'derived' ? '≈' : ''}T+${count(n.spread_bp)}`
  return `${n.label}${price}${spread}`
}

const rows = computed(() => {
  const deals = new Map<string, SiteDebt>()
  for (const s of props.data.site_list) for (const d of s.debt) deals.set(d.accession_no, d)
  return [...deals.values()]
    .sort((a, b) => b.trade_date.localeCompare(a.trade_date))
    .map((d) => ({
      key: d.accession_no,
      sites: d.sites.join(', '),
      date: stamps.day(d.trade_date),
      size: computeMeasured(siteDebtSizeGap(d), () => compactUsd(d.principal_usd!)),
      notes: d.notes.map(note).join('; '),
      deal: d,
    }))
})
</script>

<template>
  <div class="space-y-4">
    <TerminalTable
      caption="Notes a listed campus builder filed with the SEC whose release names the site’s campus, with the tenant and backstop its lease filing names"
      :columns="columns"
      :rows="rows"
      :row-key="(r) => r.key"
      align="top"
      nested
      stack
    >
      <template #cell-issuer="{ row }">
        <p class="text-default">
          {{ row.deal.issuer_entity }}
          <span class="ml-1 font-mono text-highlighted">{{ row.deal.ticker }}</span>
        </p>
        <p class="mt-1 text-muted">“{{ row.deal.quote }}”</p>
        <p class="mt-1 flex flex-wrap items-center gap-x-2">
          <TerminalProvenanceTag
            :source-url="row.deal.source_url"
            :fetched-at="row.deal.fetched_at"
          />
          <NuxtLink to="/credit#deals" class="text-xs text-primary underline underline-offset-2"
            >On Credit</NuxtLink
          >
        </p>
      </template>
      <template #cell-size="{ row }"><TerminalMeasured :of="row.size" /></template>
      <template #cell-notes="{ row }">
        <span class="text-muted">{{ row.notes }}</span>
      </template>
      <template #cell-parties="{ row }">
        <TerminalGap
          v-if="row.deal.parties.length === 0"
          inline
          :title="EMPTY.noneFiled"
          reason="No filing we read names a tenant or backstop for this deal."
        />
        <div v-for="p in row.deal.parties" :key="`${p.role}|${p.name}`" class="mb-2 last:mb-0">
          <p class="text-default">
            <span class="text-muted">{{ p.role === 'tenant' ? 'Tenant' : 'Backstop' }}:</span>
            {{ p.name }}
            <TerminalProvenanceTag :source-url="p.source_url" :fetched-at="p.fetched_at" />
          </p>
          <p class="mt-1 text-muted">“{{ p.quote }}”</p>
        </div>
      </template>
    </TerminalTable>
    <TerminalGap
      v-for="g in data.debt_gaps"
      :key="g.id"
      inline
      :title="g.title"
      :reason="g.reason"
    />
    <TerminalSources>
      <span>Source: each builder’s SEC filings.</span>
    </TerminalSources>
  </div>
</template>
