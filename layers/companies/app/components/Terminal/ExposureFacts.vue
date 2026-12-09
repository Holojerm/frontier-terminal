<script setup lang="ts">
// For the lines on /exposure too short or too irregular to chart (a stake, a commitment,
// a nine-month mark).

import type { ExposureSeries } from '../../../shared/utils/terminal-exposure'

const figures = useFigures()

const props = defineProps<{ id: string; title: string; series: ExposureSeries[] }>()

/** What a line is about, so the newest values read as a few groups rather than one list. */
const KINDS = ['Stake and funding', 'Financing', 'Revenue and backlog'] as const
const kindOf = (s: ExposureSeries): (typeof KINDS)[number] =>
  /RemainingPerformanceObligation|RevenueFromContract|AccountsReceivable/.test(s.concept)
    ? 'Revenue and backlog'
    : /LineOfCredit/.test(s.concept)
      ? 'Financing'
      : 'Stake and funding'

const localName = (concept: string) => concept.slice(concept.indexOf(':') + 1)
const sameFigure = (a: ExposureSeries, b: ExposureSeries) => {
  const x = localName(a.concept)
  const y = localName(b.concept)
  return a.unit === b.unit && (x.endsWith(y) || y.endsWith(x))
}
/**
 * A figure the filer gave for a date after its period end, once a later filing states the
 * same line for a newer date (Microsoft's 27% at Oct 28, 2025 beside its 24% at Sep 30, 2026).
 */
const overtaken = (s: ExposureSeries) => {
  if (!s.dims.includes('SubsequentEvent')) return false
  const end = s.points.at(-1)?.end ?? ''
  return props.series.some(
    (o) =>
      o !== s &&
      !o.dims.includes('SubsequentEvent') &&
      sameFigure(o, s) &&
      (o.points.at(-1)?.end ?? '') >= end,
  )
}

const fmt = (s: ExposureSeries, v: number) =>
  s.unit === 'USD'
    ? figures.usd(v)
    : s.unit === 'pure'
      ? `${Math.round(v * 1000) / 10}%`
      : `${count(v)}${s.unit === 'shares' ? ' shares' : ''}`

const period = (p: ExposurePoint) =>
  p.months === null
    ? `at ${stamps.day(p.end)}`
    : p.months === 3
      ? `quarter to ${stamps.day(p.end)}`
      : `${p.months} months to ${stamps.day(p.end)}`

// On a phone each line stacks under its name, so the figure isn't off the right edge.
const columns: TableColumn[] = [
  { key: 'label', label: 'Line' },
  { key: 'period', label: 'Period', class: 'sm:whitespace-nowrap' },
  { key: 'value', label: 'As filed', numeric: true },
  { key: 'filing', label: 'Filing', class: 'whitespace-nowrap text-muted', stack: 'inline' },
]

const rowOf = (s: ExposureSeries, p: ExposurePoint) => ({
  key: `${s.id}|${p.start ?? ''}|${p.end}`,
  kind: kindOf(s),
  note: s.note,
  label: s.label,
  period: period(p),
  value: fmt(s, p.value),
  derived: p.derived,
  filing: p,
})

// Grouped by kind, newest first inside each.
const ordered = <R extends { kind: (typeof KINDS)[number]; filing: ExposurePoint }>(rows: R[]) =>
  rows.sort(
    (a, b) =>
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.filing.end.localeCompare(a.filing.end),
  )
const latest = computed(() =>
  ordered(
    props.series
      .filter((s) => s.points.length && !overtaken(s))
      .map((s) => rowOf(s, s.points.at(-1)!)),
  ),
)
const every = computed(() =>
  ordered(props.series.flatMap((s) => [...s.points].reverse().map((p) => rowOf(s, p)))),
)

const sources = computed<Citation[]>(() => {
  const seen = new Map<string, Citation>()
  for (const s of props.series) {
    const p = s.points.at(-1)
    if (p)
      seen.set(p.source_url, {
        source_url: p.source_url,
        fetched_at: p.fetched_at,
        label: `${p.form} XBRL`,
      })
  }
  return [...seen.values()]
})

const stamps = useStamps()
</script>

<template>
  <TerminalCard :id="id" :title="title" :sources="sources">
    <TerminalTable
      :caption="`${title}: each line’s newest value`"
      :columns="columns"
      :rows="latest"
      :row-key="(r) => r.key"
      :group="(r) => r.kind"
      nested
      stack
    >
      <template #cell-label="{ row: r }">
        {{ r.label
        }}<TerminalCaveatMark
          v-if="r.note"
          :name="`About ${r.label}`"
          :text="r.note"
          class="ml-1 align-middle"
        />
      </template>
      <template #cell-period="{ row: r }">
        {{ r.period }}<span v-if="r.derived" class="text-muted"> · derived</span>
      </template>
      <template #cell-filing="{ row: r }">
        <a
          :href="r.filing.filing_url"
          target="_blank"
          rel="noopener noreferrer"
          class="underline underline-offset-2 hover:text-default"
          >{{ r.filing.form }} {{ stamps.day(r.filing.filed) }}</a
        >
      </template>
    </TerminalTable>

    <TerminalExpand
      v-if="every.length > latest.length"
      show="Every value, with its filing"
      hide="Hide the history"
    >
      <TerminalTable
        :caption="`${title}: every value, newest first`"
        :columns="columns"
        :rows="every"
        :row-key="(r) => r.key"
        :group="(r) => r.kind"
        nested
        stack
      >
        <template #cell-period="{ row: r }">
          {{ r.period }}<span v-if="r.derived" class="text-muted"> · derived</span>
        </template>
        <template #cell-filing="{ row: r }">
          <a
            :href="r.filing.filing_url"
            target="_blank"
            rel="noopener noreferrer"
            class="underline underline-offset-2 hover:text-default"
            >{{ r.filing.form }} {{ stamps.day(r.filing.filed) }}</a
          >
        </template>
      </TerminalTable>
    </TerminalExpand>
  </TerminalCard>
</template>
