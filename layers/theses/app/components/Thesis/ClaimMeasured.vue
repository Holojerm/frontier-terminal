<script setup lang="ts">
// A measured claim: the newest reading with its provenance, the series behind
// it, and the same numbers as a table (the chart never gates a value).

import type { ClaimView } from '../../../shared/utils/thesis-types'

const props = defineProps<{ claim: ClaimView }>()
const stamps = useStamps()

const latest = computed(() => props.claim.latest)
const kind = computed(() => valueKind(latest.value?.detail, props.claim.format))
const format = (v: number) => formatValue(kind.value, v)
const tick = (v: number) => formatTick(kind.value, v)
const context = computed(() => detailRows(latest.value?.detail))

const series = computed(() => props.claim.series)
const chart = computed(() => ({
  x: series.value.map((p) => p.date),
  series: [
    {
      id: props.claim.id,
      // Empty: one series needs no legend, and an end label would clip.
      label: '',
      values: series.value.map((p) => p.value),
    },
  ],
}))
// The level the claim dies at, drawn on its chart: without it the line has no meaning.
const killRule = computed(() =>
  typeof props.claim.kill_line === 'number'
    ? { value: props.claim.kill_line, label: `Kill line ${format(props.claim.kill_line)}` }
    : undefined,
)
// The newest step in what the reading counts, marked so it isn't read as a move in demand.
const basisMark = computed(() => {
  const p = series.value.findLast((x) => x.basis)
  return p?.basis ? { at: p.date, label: p.basis } : undefined
})
const newestFirst = computed(() => [...series.value].reverse())
const hasNotes = computed(() => series.value.some((p) => p.note))
const columns = computed(() => [
  { key: 'date', label: 'Date', class: 'font-mono' },
  { key: 'value', label: 'Value', numeric: true },
  ...(hasNotes.value ? [{ key: 'note', label: 'Note' }] : []),
])
</script>

<template>
  <div class="space-y-3">
    <TerminalGap
      v-if="!latest"
      title="No reading yet."
      reason="We don’t have a number for this claim yet. Its status stays unresolved until we do."
    />

    <!-- From lg the reading sits beside its series: stacked, a claim was a
         tall narrow column with the chart a screen below its number. -->
    <div v-else class="grid gap-x-6 gap-y-3 lg:grid-cols-3">
      <div class="space-y-3">
        <dl>
          <TerminalFigure
            label="Latest reading"
            :value="format(latest.value)"
            :sub="`for ${stamps.day(latest.date)}`"
            :source="latest"
          />
        </dl>
        <!-- On a phone the definition and the inputs wait behind one control: the reading and
             its chart are what a claim is read by. -->
        <TerminalExpand phone show="Show how it’s measured" hide="Hide how it’s measured">
          <p class="text-sm text-highlighted sm:hidden">{{ claim.signal_label }}</p>
          <TerminalFacts
            v-if="context.length"
            layout="list"
            :items="
              context.map((row) => ({
                key: row.label,
                label: row.label,
                value: row.value,
                mono: true,
              }))
            "
          >
            <template v-for="row in context.filter((r) => r.reason)" #[row.label]>
              {{ row.value
              }}<TerminalCaveatMark
                :name="`Why: ${row.label}`"
                :text="row.reason!"
                class="ml-1 align-middle"
              />
            </template>
          </TerminalFacts>
        </TerminalExpand>
      </div>

      <div class="space-y-3 lg:col-span-2">
        <TerminalLineChart
          v-if="series.length > 1"
          :x="chart.x"
          :series="chart.series"
          :format="format"
          :tick-format="tick"
          :x-label="dayLabel"
          :point-label="stamps.day"
          :rule="killRule"
          :mark="basisMark"
          :height="180"
          :title="`${claim.signal_label}, ${series.length} readings from ${stamps.day(chart.x[0]!)} to ${stamps.day(chart.x.at(-1)!)}${killRule ? `, against a kill line of ${format(killRule.value)}` : ''}`"
        />
        <p v-else class="text-sm text-muted">One reading so far. A trend needs at least two.</p>

        <TerminalExpand v-if="series.length > 1" show="Show the readings" hide="Hide the readings">
          <TerminalTable
            :caption="`${claim.signal_label}, newest first`"
            :columns="columns"
            :rows="newestFirst"
            :row-key="(p) => p.date"
            nested
          >
            <template #cell-date="{ row: p }">
              <TerminalStamp :at="p.date" format="day" />
            </template>
            <template #cell-value="{ row: p }">{{ format(p.value) }}</template>
            <template #cell-note="{ row: p }">
              <template v-if="p.note">{{ p.note }}</template>
              <span v-else data-empty></span>
            </template>
          </TerminalTable>
        </TerminalExpand>
      </div>
    </div>
  </div>
</template>
