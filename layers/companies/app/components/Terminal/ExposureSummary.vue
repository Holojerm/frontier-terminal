<script setup lang="ts">
// The five filers side by side: capex for the newest quarter all five have filed (the rule
// the home card shares, capexHeadline) and newest backlog, each against a year before, with
// the filing it came from and the five added up. The per-filer charts below hold the history.

import {
  capexHeadline,
  exposureSummary,
  exposureTotal,
  yearChange,
  type ExposureFigure,
} from '../../../shared/utils/exposure-summary'
import type { ExposureSeries, ExposureTicker } from '../../../shared/utils/terminal-exposure'

const props = defineProps<{ series: ExposureSeries[]; order: readonly ExposureTicker[] }>()

const figures = useFigures()
const stamps = useStamps()

const change = (v: number) => signedPercent(v * 100)

const columns: TableColumn[] = [
  { key: 'filer', label: 'Company' },
  { key: 'capex', label: 'Capex', numeric: true, hint: 'newest quarter' },
  { key: 'capexChange', label: 'vs a year before', numeric: true },
  { key: 'rpo', label: 'Backlog', numeric: true, hint: 'at quarter end' },
  { key: 'rpoChange', label: 'vs a year before', numeric: true },
  { key: 'filing', label: 'Filing', class: 'whitespace-nowrap text-muted', stack: 'inline' },
]

interface Row {
  key: string
  filer: string
  ticker: string | null
  capex: ExposureFigure | null
  rpo: ExposureFigure | null
  capexChange: Measured<string>
  rpoChange: Measured<string>
  total: boolean
}

const summary = computed(() => exposureSummary(props.series, props.order))
const head = computed(() => capexHeadline(props.series, props.order))
/** The filer's quarter in the shared capex quarter, so the rows add up to the total. */
const capexOf = (r: (typeof summary.value)[number]): ExposureFigure | null => {
  const h = head.value
  if (!h) return r.capex
  const point = h.quarter.filers.find((f) => f.ticker === r.ticker)?.point
  if (!point) return r.capex
  return { point, prior: h.prior?.filers.find((f) => f.ticker === r.ticker)?.point ?? null }
}
const capexTotal = computed(() =>
  head.value
    ? { value: head.value.quarter.value, change: head.value.change }
    : exposureTotal(summary.value.map((r) => r.capex)),
)
/** Filers whose own quarter ends before the calendar quarter's last day (Oracle's to Aug 31). */
const offCalendar = computed(() =>
  (head.value?.quarter.filers ?? []).filter((f) => f.point.end !== head.value!.quarter.end),
)
const rpoTotal = computed(() => exposureTotal(summary.value.map((r) => r.rpo)))
/** The total as a cell: the sum over the filers that tag the figure, or the gap with none. */
const rpoCell = computed(() =>
  companiesMeasured(exposureTotalGap(rpoTotal.value, 'backlog', 'value'), () =>
    figures.usd(rpoTotal.value!.value),
  ),
)
/**
 * 'of 4 filers' under a total that leaves a filer out, so the sum never reads as all of
 * them: Meta tags no backlog.
 */
const partial = (have: number) =>
  have < summary.value.length ? `of ${have} ${have === 1 ? 'filer' : 'filers'}` : null
const capexPartial = computed(() =>
  head.value ? null : partial(summary.value.filter((r) => r.capex).length),
)
const rpoPartial = computed(() => partial(summary.value.filter((r) => r.rpo).length))

const rows = computed<Row[]>(() => {
  const out: Row[] = summary.value.map((r) => ({
    key: r.ticker,
    filer: r.filer,
    ticker: r.ticker,
    capex: capexOf(r),
    rpo: r.rpo,
    capexChange: companiesMeasured(exposureChangeGap(capexOf(r), 'capex', r.filer), () =>
      change(yearChange(capexOf(r))!),
    ),
    rpoChange: companiesMeasured(exposureChangeGap(r.rpo, 'backlog', r.filer), () =>
      change(yearChange(r.rpo)!),
    ),
    total: false,
  }))
  if (out.length > 1 && capexTotal.value) {
    out.push({
      key: 'total',
      filer: `All ${out.length}`,
      ticker: null,
      capex: null,
      rpo: null,
      capexChange: companiesMeasured(exposureTotalGap(capexTotal.value, 'capex', 'change'), () =>
        change(capexTotal.value!.change!),
      ),
      rpoChange: companiesMeasured(exposureTotalGap(rpoTotal.value, 'backlog', 'change'), () =>
        change(rpoTotal.value!.change!),
      ),
      total: true,
    })
  }
  return out
})

/** The filing behind the row: the newer of the two figures'. */
const filingOf = (r: Row) => {
  const a = r.capex?.point
  const b = r.rpo?.point
  return a && b ? (b.filed > a.filed ? b : a) : (a ?? b ?? null)
}
</script>

<template>
  <p v-if="capexTotal && rows.length > 1" class="mb-3 text-sm text-muted">
    The {{ rows.length - 1 }} spent
    <span class="font-mono text-highlighted">{{ figures.usd(capexTotal.value) }}</span>
    on capex<template v-if="head">
      in the quarter to {{ stamps.day(head.quarter.end)
      }}<template v-for="f in offCalendar" :key="f.ticker">
        ({{ f.filer }}’s to {{ stamps.day(f.point.end) }})</template
      ></template
    ><template v-else> in their newest quarters</template
    >{{ capexTotal.change !== null ? `, ${change(capexTotal.change)} on a year before` : ''
    }}<template v-if="rpoTotal"
      >, and the {{ summary.filter((r) => r.rpo).length }} that tag backlog hold
      <span class="font-mono text-highlighted">{{ figures.usd(rpoTotal.value) }}</span> of
      it</template
    >.
  </p>
  <TerminalTable
    caption="Each filer’s newest quarter of capex and its backlog, each against a year before, and the five added up"
    :columns="columns"
    :rows="rows"
    :row-key="(r) => r.key"
    :row-class="(r) => (r.total ? 'font-medium' : undefined)"
    nested
    stack
  >
    <template #cell-filer="{ row: r }">
      {{ r.filer }}
      <span v-if="r.ticker" class="ml-1 font-mono text-highlighted">{{ r.ticker }}</span>
    </template>
    <template #cell-capex="{ row: r }">
      <template v-if="r.total">
        {{ figures.usd(capexTotal!.value) }}
        <span v-if="capexPartial" class="block text-xs text-muted">{{ capexPartial }}</span>
      </template>
      <template v-else-if="r.capex">
        {{ figures.usd(r.capex.point.value) }}
        <span class="block text-xs text-muted">to {{ stamps.day(r.capex.point.end) }}</span>
      </template>
      <TerminalMeasured
        v-else
        :of="{ value: null, gap: exposureFigureGap(null, 'capex', r.filer)! }"
      />
    </template>
    <template #cell-rpo="{ row: r }">
      <template v-if="r.total">
        <TerminalMeasured :of="rpoCell" />
        <span v-if="rpoTotal && rpoPartial" class="block text-xs text-muted">{{ rpoPartial }}</span>
      </template>
      <template v-else-if="r.rpo">
        {{ figures.usd(r.rpo.point.value) }}
        <span class="block text-xs text-muted">at {{ stamps.day(r.rpo.point.end) }}</span>
      </template>
      <TerminalMeasured
        v-else
        :of="{ value: null, gap: exposureFigureGap(null, 'backlog', r.filer)! }"
      />
    </template>
    <template #cell-capexChange="{ row: r }"><TerminalMeasured :of="r.capexChange" /></template>
    <template #cell-rpoChange="{ row: r }"><TerminalMeasured :of="r.rpoChange" /></template>
    <template #cell-filing="{ row: r }">
      <TerminalSourceLink
        v-if="filingOf(r)"
        :url="filingOf(r)!.filing_url"
        class="underline underline-offset-2 hover:text-default"
        >{{ filingOf(r)!.form }} {{ stamps.day(filingOf(r)!.filed) }}</TerminalSourceLink
      >
      <!-- A total, or a filer with neither figure, cites no one filing. -->
      <span v-else data-empty></span>
    </template>
  </TerminalTable>
</template>
