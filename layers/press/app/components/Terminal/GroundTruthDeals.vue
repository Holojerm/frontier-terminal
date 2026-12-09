<script setup lang="ts">
// Press reports of a deal's size against what the other company filed: one row
// per filed figure first, then the scored reports and the rest behind toggles, a
// page at a time. The filed figures a deal is held to are on /exposure.

import type { GroundTruthDeals } from '../../../shared/types/ground-truth'

const props = defineProps<{ deals: GroundTruthDeals; tolerancePct: number }>()

const stamps = useStamps()
const readable = (label: string) => label.replace(/\d{4}-\d\d-\d\d/g, (d) => stamps.day(d))

const emptyReason = computed(() =>
  props.deals.unread
    ? `A model labels the deal sizes in headlines we store. ${props.deals.unread} stored ${props.deals.unread === 1 ? 'headline is' : 'headlines are'} waiting for that reading.`
    : 'No stored headline states a deal’s size as fact.',
)

const isScored = (d: GroundTruthDeal) => d.state === 'matched' || d.state === 'missed'
const scoredRows = computed(() => props.deals.reports.filter(isScored))
const otherRows = computed(() => props.deals.reports.filter((d) => !isScored(d)))
const unscoredCount = computed(() => props.deals.tally.reports - props.deals.tally.scored)
const coverage = computed(() => dealCoverageText(props.deals.tally, props.tolerancePct))

interface FiledGroup {
  key: string
  filed: GroundTruthDealFiled
  reports: number
  within: number
  median: number
  low: number
  high: number
}

// One row per filed figure, as the tally counts deals.
const groups = computed((): FiledGroup[] => {
  const by = new Map<string, GroundTruthDeal[]>()
  for (const d of scoredRows.value) {
    const key = filedDealKey(d.filed!)
    by.set(key, [...(by.get(key) ?? []), d])
  }
  return [...by].map(([key, rows]) => {
    const errors = rows.map((r) => r.error_pct!)
    const first = [...rows].sort((a, b) =>
      a.filed!.first_filed.localeCompare(b.filed!.first_filed),
    )[0]!
    return {
      key,
      filed: first.filed!,
      reports: rows.length,
      within: rows.filter((r) => r.state === 'matched').length,
      median: middle(errors.map(Math.abs)),
      low: Math.min(...errors),
      high: Math.max(...errors),
    }
  })
})

const columns: TableColumn[] = [
  { key: 'figure', label: 'Filed figure', class: 'min-w-64 max-sm:min-w-0' },
  { key: 'reports', label: 'Reports', numeric: true },
  { key: 'within', label: `Within ${props.tolerancePct}%`, numeric: true },
  { key: 'median', label: 'Median off', numeric: true },
  { key: 'range', label: 'Range', numeric: true },
]
const groupKey = (g: FiledGroup) => g.key
const range = (g: FiledGroup) =>
  g.low === g.high ? signedPercent(g.low) : `${signedPercent(g.low)} to ${signedPercent(g.high)}`

// Why the rest go unscored, counted once rather than read down a column.
const reasons = computed(() => {
  const n = (f: (d: GroundTruthDeal) => boolean) => otherRows.value.filter(f).length
  return [
    [n((d) => d.state === 'restated'), 'repeat a figure already filed'],
    [n((d) => d.reason === 'different-measure'), 'state another measure or date'],
    [n((d) => d.reason === 'not-filed'), 'have no filed figure'],
    [n((d) => d.reason === 'undated'), 'match a figure we read only in a later filing'],
    [n((d) => d.reason === 'no-filer'), 'name a company whose filings we don’t read'],
    [n((d) => d.state === 'open'), 'wait for a filing'],
  ]
    .filter(([count]) => count)
    .map(([count, what]) => `${grouped(count as number)} ${what}`)
    .join(' · ')
})
</script>

<template>
  <TerminalPanel
    id="deals"
    title="Deal sizes against filings"
    note="The size of a compute, investment or financing deal as a headline stated it, against the same measure the other company filed for the same date. A positive error means the press was high."
    :more="{ label: 'Every filed figure on a lab', to: '/exposure' }"
  >
    <div class="space-y-3">
      <TerminalGap
        v-if="!deals.reports.length"
        title="No deal report to check yet."
        :reason="emptyReason"
      />
      <template v-else>
        <p class="flex flex-wrap gap-x-1 text-sm text-default tabular-nums">
          <span class="font-medium text-highlighted">{{
            coverage ? `${coverage}.` : 'No filed figure settles a deal report yet.'
          }}</span>
          <span v-if="deals.tally.unsettled" class="text-muted"
            >{{ dealUnsettledText(deals.tally) }}.</span
          >
        </p>
        <template v-if="groups.length">
          <TerminalTable
            caption="Each filed figure that settles press reports of a deal’s size, with how close the reports came"
            :columns="columns"
            :rows="groups"
            :row-key="groupKey"
            align="top"
            nested
            stack
          >
            <template #cell-figure="{ row }">
              {{ row.filed.label }}: {{ roundBillions(row.filed.value) }}
              <span class="block text-xs text-muted">
                {{ row.filed.filer }} {{ row.filed.form }}, {{ readable(row.filed.period) }}, filed
                {{ stamps.day(row.filed.first_filed) }}.
                <a
                  :href="row.filed.filing_url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="underline underline-offset-2 hover:text-primary"
                  >Filing</a
                >
              </span>
            </template>
            <template #cell-reports="{ row }">{{ grouped(row.reports) }}</template>
            <template #cell-within="{ row }">{{ grouped(row.within) }}</template>
            <template #cell-median="{ row }">{{ percent(row.median) }}</template>
            <template #cell-range="{ row }">{{ range(row) }}</template>
          </TerminalTable>
          <TerminalExpand
            :show="`Show the ${grouped(scoredRows.length)} scored ${scoredRows.length === 1 ? 'report' : 'reports'}`"
            hide="Hide the scored reports"
          >
            <TerminalPager v-slot="{ rows }" :rows="scoredRows" label="Scored deal report pages">
              <TerminalGroundTruthDealTable
                caption="Each press report of a deal’s size that a filed figure settles, with the result"
                :rows="rows"
              />
            </TerminalPager>
          </TerminalExpand>
        </template>

        <TerminalExpand
          v-if="otherRows.length"
          :show="`Show the ${grouped(unscoredCount)} deal reports no filing settles`"
          hide="Hide the reports no filing settles"
        >
          <p class="mb-2 max-w-2xl text-xs text-muted">
            We read the filings of Microsoft, Alphabet, Amazon, Meta and Oracle.
            <template v-if="otherRows.length < unscoredCount"
              >The newest {{ grouped(otherRows.length) }} are listed.</template
            >
            <template v-if="reasons"> Of those: {{ reasons }}.</template>
          </p>
          <TerminalPager v-slot="{ rows }" :rows="otherRows" label="Unscored deal report pages">
            <TerminalGroundTruthDealTable
              caption="Press reports of a deal’s size that no filed figure settles, with the reason"
              :rows="rows"
            />
          </TerminalPager>
        </TerminalExpand>
      </template>
    </div>
  </TerminalPanel>
</template>
