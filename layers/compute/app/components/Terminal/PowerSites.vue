<script setup lang="ts">
// Who supplies power to Epoch's lab sites: listed companies with their sites, then
// one row per page read. Sites with no company read share one line per gap label
// after the table, instead of a gap row each. A site's
// power sits on its own rows only: summed per company it would read as what the
// company supplies, which no page says.

import { LAB_DISPLAY } from '#layers/core/shared/utils/lab-names'
import { type PowerSitesData } from '../../../shared/utils/power-sites'

const stamps = useStamps()

const props = defineProps<{ data: PowerSitesData }>()

const mw = (v: number) => `${count(Math.round(v))} MW`
const labs = (ids: readonly string[]) =>
  ids.map((l) => (LAB_DISPLAY as Record<string, string>)[l] ?? l).join(', ')

// On a phone both tables stack, so "Where" and the source get the row's width
// instead of a sliver of it. The site count drops there: "Where" lists them.
const tickerColumns: TableColumn[] = [
  { key: 'ticker', label: 'Ticker' },
  { key: 'company', label: 'Company', stack: 'inline' },
  { key: 'roles', label: 'Role', stack: 'inline', class: 'max-sm:text-muted' },
  { key: 'labs', label: 'Labs', stack: 'labelled' },
  { key: 'n', label: 'Sites', numeric: true, stack: 'hide' },
  { key: 'sites', label: 'Where', stack: 'labelled' },
]
const tickers = computed(() =>
  props.data.tickers.map((t) => ({
    ticker: t.ticker,
    company: t.company,
    roles: t.roles.map((r) => POWER_ROLE_LABEL[r]).join(', '),
    labs: labs(t.labs),
    n: count(t.sites.length),
    sites: t.sites.join(', '),
  })),
)

// One heading per site (its labs and power), its companies beneath: a site with seven
// suppliers no longer repeats its name and megawatts seven times.
const linkColumns: TableColumn[] = [
  { key: 'role', label: 'Role' },
  { key: 'company', label: 'Company', class: 'min-w-64 max-sm:min-w-0', stack: 'inline' },
  { key: 'stated', label: 'Stated', numeric: true, hint: 'by the page', stack: 'labelled' },
  { key: 'source', label: 'Source', stack: 'inline' },
]
const siteCells = (s: {
  name: string
  labs: readonly string[]
  mw_now: number
  mw_planned: number | null
  planned_date: string | null
}) => ({
  site: s.name,
  heading: [
    s.name,
    labs(s.labs),
    `${mw(s.mw_now)} now`,
    ...(s.mw_planned === null
      ? []
      : [
          `${mw(s.mw_planned)} planned${s.planned_date ? ` by ${stamps.day(s.planned_date)}` : ''}`,
        ]),
  ].join(' · '),
})

const links = computed(() =>
  props.data.sites
    .map((s) => {
      const site = siteCells(s)
      const rows = [
        ...(s.grid
          ? [
              {
                ...site,
                key: `${s.name}|grid`,
                role: 'Grid',
                company: s.grid.name,
                ticker: null as string | null,
                note: null as string | null,
                stated: '',
                stated_meaning: null as string | null,
                quote: s.grid.quote,
                source_url: s.grid.source_url as string | null,
                fetched_at: s.grid.fetched_at as string | null,
              },
            ]
          : []),
        ...s.links.map((l, i) => ({
          ...site,
          key: `${s.name}|${i}`,
          role: POWER_ROLE_LABEL[l.role],
          company: l.parent ? `${l.company} (${l.parent})` : l.company,
          ticker: l.ticker,
          note: l.unlisted,
          stated: l.mw === null ? '' : mw(l.mw),
          stated_meaning: l.mw_meaning,
          quote: l.quote,
          source_url: l.source_url as string | null,
          fetched_at: l.fetched_at as string | null,
        })),
      ]
      return { mw_now: s.mw_now, rows }
    })
    .sort((a, b) => b.mw_now - a.mw_now)
    .flatMap((s) => s.rows),
)

// The sites with no power company read, largest first, one line per gap: an SEC filing
// that names the site and waits to be read (Not readable), or no page we read names one
// (Not disclosed).
const unread = computed(() => {
  const waiting = props.data.uncovered.filter((u) => u.pending > 0)
  const unnamed = props.data.uncovered.filter((u) => u.pending === 0)
  return [
    {
      title: EMPTY.notReadable,
      sites: waiting,
      reason: `SEC filings name these sites and wait to be read: ${waiting
        .map((u) => `${u.name} (${u.pending})`)
        .join(', ')}.`,
    },
    {
      title: EMPTY.notDisclosed,
      sites: unnamed,
      reason:
        'No filing, regulator’s page or company page we have read names their utility, generator or host yet.',
    },
  ].filter((g) => g.sites.length > 0)
})

/** A phone stacks each company to about 140px, so a page of 20 is about 2,800px there. */
const TIE_PAGE_SIZE = 20
</script>

<template>
  <div class="space-y-4">
    <TerminalTable
      caption="Listed companies tied to the power of data-center sites used by a frontier lab"
      :columns="tickerColumns"
      :rows="tickers"
      :row-key="(t) => t.ticker"
      nested
      stack
    />
    <div id="site-ties">
      <TerminalPager
        v-slot="{ rows: page }"
        :rows="links"
        :size="TIE_PAGE_SIZE"
        param="ties"
        hash="#site-ties"
        label="Site power company pages"
      >
        <TerminalTable
          caption="Each utility, generator, equipment maker and site host read for a lab’s data-center site, with the page and the quote it rests on"
          :columns="linkColumns"
          :rows="page"
          :row-key="(l) => l.key"
          :group="(l) => l.heading"
          align="top"
          nested
          stack
        >
          <template #cell-company="{ row }">
            <p class="text-default">
              {{ row.company }}
              <span v-if="row.ticker" class="ml-1 font-mono text-highlighted">{{
                row.ticker
              }}</span>
              <span v-if="row.note" class="ml-1 text-muted">({{ row.note }})</span>
            </p>
            <p class="mt-1 text-muted">“{{ row.quote }}”</p>
          </template>
          <template #cell-stated="{ row }">
            <span v-if="row.stated" :title="row.stated_meaning ?? undefined">{{ row.stated }}</span>
            <!-- Most pages state no megawatts for the company: the cell stays empty, and a
                 phone drops its label. -->
            <span v-else data-empty></span>
            <span v-if="row.stated_meaning" class="sr-only">{{ row.stated_meaning }}</span>
          </template>
          <template #cell-source="{ row }">
            <TerminalProvenanceTag
              v-if="row.source_url && row.fetched_at"
              :source-url="row.source_url"
              :fetched-at="row.fetched_at"
            />
          </template>
        </TerminalTable>
      </TerminalPager>
    </div>
    <div v-if="unread.length" class="space-y-1 text-xs">
      <p v-for="g in unread" :key="g.title">
        <span class="text-default"
          >{{ count(g.sites.length) }} more lab {{ g.sites.length === 1 ? 'site' : 'sites' }}:</span
        >
        <TerminalGap
          inline
          :title="g.title"
          :reason="g.reason"
          :name="`Why ${g.sites.length} lab sites have no power company: ${g.title}`"
        />
        <span class="block text-muted">{{ g.sites.map((u) => u.name).join(', ') }}</span>
      </p>
    </div>
    <TerminalSources
      :sources="data.source ? [data.source] : []"
      :caveats="[{ text: data.caveat, label: 'how to read this' }]"
    >
      <span>Sites and power: CC BY 4.0, Epoch AI</span>
    </TerminalSources>
  </div>
</template>
