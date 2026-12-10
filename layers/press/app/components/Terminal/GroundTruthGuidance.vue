<script setup lang="ts">
import type { GroundTruthGuidanceData } from '../../../../companies/shared/types/guidance'

const props = defineProps<{ guidance: GroundTruthGuidanceData; tolerancePct: number }>()

const guided = (g: GroundTruthGuidance) =>
  g.low === g.high ? roundBillions(g.low) : `${roundBillions(g.low)} to ${roundBillions(g.high)}`

const pct = (n: number) => `${grouped(Math.abs(n), 1)}%`

const resultText = (g: GroundTruthGuidance) => {
  const single = g.low === g.high
  switch (g.state) {
    case 'met':
      return single ? `Within ${props.tolerancePct}%` : 'Inside the range'
    case 'above':
      return single ? `${pct(g.error_pct!)} above` : `${pct(g.error_pct!)} above the range`
    case 'below':
      return single ? `${pct(g.error_pct!)} below` : `${pct(g.error_pct!)} below the range`
    case 'open':
      return 'Year not filed yet'
    default:
      return 'Not scored'
  }
}

const partsText = (g: GroundTruthGuidance) =>
  g.actual && g.actual.parts.length > 1
    ? g.actual.parts.map((p) => `${p.label}, ${roundBillions(p.value)}`).join('. ')
    : ''

// On a phone both tables stack: the figures share lines behind their labels, and a quoted
// sentence runs unlabelled under the row.
const columns: TableColumn[] = [
  { key: 'filer', label: 'Filer' },
  { key: 'period', label: 'Year', stack: 'inline' },
  { key: 'guided', label: 'Guided capex', numeric: true, stack: 'labelled' },
  { key: 'release', label: 'Release', class: 'whitespace-nowrap', stack: 'labelled' },
  {
    key: 'sentence',
    label: 'What the release says',
    class: 'min-w-64 max-sm:min-w-0',
    stack: 'inline',
  },
  { key: 'actual', label: 'Filed capex', numeric: true, stack: 'labelled' },
  { key: 'result', label: 'Result', stack: 'labelled' },
  { key: 'lead', label: 'Days early', numeric: true, stack: 'labelled' },
]

/** A phone stacks each release to about 190px, so a page of 8 is under two screens there. */
const PAGE_SIZE = 8

const filerColumns: TableColumn[] = [
  { key: 'filer', label: 'Filer' },
  { key: 'read', label: 'Releases read', numeric: true },
  { key: 'with', label: 'With a capex figure', numeric: true },
  {
    key: 'how',
    label: 'What we compare it with',
    class: 'min-w-64 max-sm:min-w-0',
    stack: 'inline',
  },
]

const rowKey = (g: GroundTruthGuidance) => `${g.accession_no}|${g.fiscal_year}`
const filerKey = (f: GroundTruthGuidanceFiler) => f.ticker
const stamps = useStamps()
</script>

<template>
  <TerminalPanel
    id="guidance"
    title="Capex guidance against filings"
    note="What an earnings release said a filer would spend on capex in a year, against the capex its annual report filed for that year."
    :more="{ label: 'Every filed capex quarter', to: '/exposure' }"
  >
    <div class="space-y-4">
      <TerminalPager
        v-if="guidance.rows.length"
        v-slot="{ rows }"
        :rows="guidance.rows"
        :size="PAGE_SIZE"
        param="guidance"
        hash="#guidance"
        label="Capex guidance pages"
      >
        <TerminalTable
          caption="Each capex figure an earnings release printed for a fiscal year, with the capex later filed for that year"
          :columns="columns"
          :rows="rows"
          :row-key="rowKey"
          align="top"
          nested
          stack
        >
          <template #cell-filer="{ row }">{{ row.filer }}</template>
          <template #cell-period="{ row }">{{ row.period }}</template>
          <!-- Linked to the release that printed it, as the filed figure is to its filing. -->
          <template #cell-guided="{ row }">
            <TerminalSourceLink
              :url="row.source_url"
              page-only
              class="underline underline-offset-2 hover:text-primary"
              >{{ guided(row) }}</TerminalSourceLink
            >
          </template>
          <template #cell-release="{ row }">
            <TerminalSourceLink
              :url="row.source_url"
              class="underline underline-offset-2 hover:text-primary"
            >
              8-K <time :datetime="row.filed">{{ stamps.day(row.filed) }}</time>
            </TerminalSourceLink>
            <span class="text-xs text-muted max-sm:ml-1 sm:block">exhibit 99.1</span>
          </template>
          <template #cell-sentence="{ row }">
            <span class="text-muted">“{{ row.sentence }}”</span>
          </template>
          <template #cell-actual="{ row }">
            <template v-if="row.actual">
              <TerminalSourceLink
                :url="row.actual.filing_url"
                class="underline underline-offset-2 hover:text-primary"
                >{{ roundBillions(row.actual.value) }}</TerminalSourceLink
              ><TerminalCaveatMark
                v-if="partsText(row)"
                :name="`How ${row.filer}’s ${row.period} figure is added up`"
                :text="partsText(row)"
                class="ml-1 align-middle"
              />
              <span class="font-sans text-xs text-muted max-sm:ml-1 sm:block"
                >{{ row.actual.form }}, {{ stamps.day(row.actual.first_filed) }}</span
              >
            </template>
            <!-- With no filed figure the cell stays empty and a phone drops its label: the
                 result beside it says why. -->
            <span v-else data-empty></span>
          </template>
          <template #cell-result="{ row }">{{ resultText(row) }}</template>
          <template #cell-lead="{ row }">
            <template v-if="row.lead_days !== null">{{ row.lead_days }}</template>
            <span v-else data-empty></span>
          </template>
        </TerminalTable>
      </TerminalPager>
      <TerminalGap
        v-else
        title="No guidance read yet."
        :reason="`We read each earnings release filed since ${stamps.day(guidance.since)}. None is stored yet.`"
      />

      <TerminalExpand show="What each filer’s releases print" hide="Hide the filers">
        <TerminalTable
          caption="For each filer, how many earnings releases we read, how many print a capex figure, and what that figure is compared with"
          :columns="filerColumns"
          :rows="guidance.filers"
          :row-key="filerKey"
          align="top"
          nested
          stack
        >
          <template #cell-filer="{ row }">{{ row.filer }}</template>
          <template #cell-read="{ row }">{{ row.releases_read }}</template>
          <template #cell-with="{ row }">{{ row.releases_with_figure }}</template>
          <template #cell-how="{ row }">{{ row.gap ?? row.compared_with }}</template>
        </TerminalTable>
      </TerminalExpand>
    </div>
  </TerminalPanel>
</template>
