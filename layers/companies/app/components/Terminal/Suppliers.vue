<script setup lang="ts">
// The chip, hardware and compute-rental companies whose own filings name a lab
// or a cloud: one row per company with its largest shares, then one quoted
// passage per company, the rest behind a toggle on its row.

import { type SuppliersData } from '../../../shared/utils/suppliers'

const stamps = useStamps()

const props = defineProps<{ data: SuppliersData }>()

const figures = useFigures()

// A company none of whose filings puts a share on one customer has an empty cell: the
// column is the filing's own figure, so there is none to state a reason for.
const share = (s: SupplierShare | null) => (s ? `${s.pct}%` : null)

// On a phone both tables stack, so the shares sit under the company instead of
// off the right edge, and a filed passage runs unlabelled under its company.
const companyColumns: TableColumn[] = [
  { key: 'ticker', label: 'Ticker' },
  { key: 'company', label: 'Company', stack: 'inline' },
  { key: 'layer', label: 'Sells', stack: 'inline', class: 'max-sm:text-muted' },
  {
    key: 'named',
    label: 'Names in its filings',
    class: 'min-w-48 max-sm:min-w-0 max-sm:basis-full!',
    stack: 'labelled',
  },
  {
    key: 'namedShare',
    label: 'Largest named customer',
    numeric: true,
    hint: 'share of revenue',
    stack: 'labelled',
  },
  {
    key: 'unnamedShare',
    label: 'Largest unnamed share',
    numeric: true,
    hint: 'share of revenue',
    stack: 'labelled',
  },
]
const companies = computed(() =>
  props.data.companies.map((c) => ({
    ticker: c.ticker,
    company: c.company,
    layer: SUPPLIER_LAYER_LABEL[c.layer],
    named: c.named.map((n) => n.name).join(', '),
    namedShare: share(c.top_named_share),
    namedWho: c.top_named_share?.counterparty,
    unnamedShare: share(c.top_unnamed_share),
    unnamedWho: c.top_unnamed_share?.counterparty,
  })),
)

const rowColumns: TableColumn[] = [
  { key: 'company', label: 'Company' },
  {
    key: 'says',
    label: 'What the filing says',
    class: 'w-1/2 min-w-72 max-sm:w-full max-sm:min-w-0',
    stack: 'inline',
  },
  { key: 'figures', label: 'Figures', numeric: true },
  { key: 'filing', label: 'Filing', class: 'min-w-36 max-sm:min-w-0' },
]

/** A phone stacks each passage to about 300px, so a page of 10 is about 3,000px there. */
const PASSAGE_PAGE_SIZE = 10
const passages = computed(() =>
  props.data.rows.map((r, i) => ({
    key: `${r.ticker}|${i}`,
    ticker: r.ticker,
    company: r.company,
    relation: SUPPLIER_RELATION_LABEL[r.relation],
    counterparty: r.counterparty,
    unnamed: r.relation === 'concentration',
    quote: r.quote,
    alias: r.alias,
    figures: r.figures.map((f) => ({
      text: supplierFigureText(f, figures.usd),
      meaning: f.meaning,
    })),
    filing: `${r.form}, filed ${stamps.day(r.filed)}`,
    period: r.period,
    source_url: r.source_url,
    fetched_at: r.fetched_at,
  })),
)
type Passage = (typeof passages.value)[number]

/** The first passage of each company is its row; the rest open under it. */
const rows = computed(() => {
  const byTicker = new Map<string, Passage[]>()
  for (const p of passages.value) {
    const list = byTicker.get(p.ticker)
    if (list) list.push(p)
    else byTicker.set(p.ticker, [p])
  }
  return [...byTicker.values()].map(([first, ...rest]) => ({ ...first!, rest }))
})
</script>

<template>
  <TerminalPanel
    id="suppliers"
    title="Chip and compute suppliers"
    note="Listed companies whose own SEC filings tie them to a lab or a cloud. A share is the filing’s figure for one customer."
  >
    <div class="space-y-4">
      <TerminalTable
        caption="Listed chip, hardware and compute-rental companies, the counterparties their filings name, and the largest share of revenue a filing puts on one customer"
        :columns="companyColumns"
        :rows="companies"
        :row-key="(c) => c.ticker"
        nested
        stack
      >
        <template #cell-ticker="{ row }">
          <span class="font-mono text-highlighted">{{ row.ticker }}</span>
        </template>
        <template #cell-namedShare="{ row }">
          <template v-if="row.namedShare">
            {{ row.namedShare }}
            <span class="font-sans text-xs text-muted max-sm:ml-1 sm:block">{{
              row.namedWho
            }}</span>
          </template>
        </template>
        <template #cell-unnamedShare="{ row }">
          <template v-if="row.unnamedShare">
            {{ row.unnamedShare }}
            <span class="font-sans text-xs text-muted max-sm:ml-1 sm:block">{{
              row.unnamedWho
            }}</span>
          </template>
        </template>
      </TerminalTable>

      <div id="passages">
        <TerminalPager
          v-slot="{ rows: page }"
          :rows="rows"
          :size="PASSAGE_PAGE_SIZE"
          param="passages"
          hash="#passages"
          label="Supplier passage pages"
        >
          <TerminalTable
            caption="One filed passage per supplier that ties it to a lab, a cloud or an unnamed large customer, with its figures and the document it is in. The company’s other passages open under it."
            :columns="rowColumns"
            :rows="page"
            :row-key="(r) => r.ticker"
            align="top"
            nested
            stack
          >
            <template #cell-company="{ row }">
              {{ row.company }}
              <span class="ml-1 font-mono text-highlighted">{{ row.ticker }}</span>
            </template>
            <template #cell-says="{ row }">
              <TerminalSupplierPassage :passage="row" />
              <TerminalExpand
                v-if="row.rest.length"
                :show="`${row.rest.length} more ${row.rest.length === 1 ? 'passage' : 'passages'}`"
                hide="Hide the other passages"
              >
                <div class="space-y-3">
                  <div v-for="p in row.rest" :key="p.key" class="space-y-1">
                    <TerminalSupplierPassage :passage="p" />
                    <p class="text-xs text-muted">
                      <span v-for="f in p.figures" :key="f.text + f.meaning" class="mr-2"
                        >{{ f.text }} ({{ f.meaning }})</span
                      >{{ p.filing }}<template v-if="p.period">, {{ p.period }}</template>
                      <TerminalProvenanceTag
                        :source-url="p.source_url"
                        :fetched-at="p.fetched_at"
                      />
                    </p>
                  </div>
                </div>
              </TerminalExpand>
            </template>
            <template #cell-figures="{ row }">
              <!-- A passage with no figure in it is a real none, not a missing one. -->
              <span v-if="!row.figures.length" class="font-sans text-xs text-muted">none</span>
              <span v-for="f in row.figures" :key="f.text + f.meaning" class="block">
                {{ f.text }}
                <span class="block font-sans text-xs text-muted">{{ f.meaning }}</span>
              </span>
            </template>
            <template #cell-filing="{ row }">
              {{ row.filing }}
              <span v-if="row.period" class="block text-xs text-muted">{{ row.period }}</span>
              <TerminalProvenanceTag :source-url="row.source_url" :fetched-at="row.fetched_at" />
            </template>
          </TerminalTable>
        </TerminalPager>
      </div>
    </div>
  </TerminalPanel>
</template>
