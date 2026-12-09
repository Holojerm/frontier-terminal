<script setup lang="ts">
import type { ListedHiringData } from '../../../shared/utils/listed-hiring'

const props = defineProps<{ data: ListedHiringData }>()
const stamps = useStamps()

const columns: TableColumn[] = [
  { key: 'ticker', label: 'Ticker' },
  { key: 'company', label: 'Company' },
  { key: 'total', label: 'Open roles', numeric: true },
  { key: 'datacenter', label: 'Data-center', numeric: true },
  { key: 'dc_change', label: 'Δ week', numeric: true },
  { key: 'infrastructure', label: 'Infra', numeric: true },
  { key: 'source', label: 'Source', keep: true },
]

// A board with no successful read is a gap row (listedBoardGap). One read for its
// data-center roles only has no total and no infrastructure count, and says so.
const rows = computed(() =>
  props.data.boards.map((b) => {
    const figure = (n: number | null | undefined, gap: () => Gap): Measured =>
      n === null || n === undefined ? { value: null, gap: gap() } : { value: count(n), gap: null }
    const change = b.weeks.at(-1)?.datacenter_change
    return {
      ...b,
      unread: listedBoardGap(b),
      total: figure(b.latest?.total, () => listedScopeGap(b.company, 'total')),
      datacenter: b.latest ? count(b.latest.datacenter) : null,
      dc_change:
        change === null || change === undefined
          ? { value: null, gap: listedFirstWeekGap(b.company) }
          : { value: signed(change), gap: null },
      infrastructure: figure(b.latest?.infrastructure, () =>
        listedScopeGap(b.company, 'infrastructure count'),
      ),
    }
  }),
)
const FIGURES = ['total', 'dc_change', 'infrastructure'] as const

const weeks = computed(() =>
  [...new Set(props.data.boards.flatMap((b) => b.weeks.map((w) => w.week)))].sort(),
)

const chart = computed(() => ({
  x: weeks.value,
  series: props.data.boards
    .filter((b) => b.host && b.weeks.length > 0)
    .map((b) => {
      const at = new Map(b.weeks.map((w) => [w.week, w.datacenter]))
      return { id: b.ticker, label: b.ticker, values: weeks.value.map((w) => at.get(w) ?? null) }
    }),
}))
</script>

<template>
  <div class="space-y-3">
    <TerminalLineChart
      v-if="chart.series.length && chart.x.length > 1"
      :x="chart.x"
      :series="chart.series"
      :format="count"
      :x-label="dayLabel"
      :point-label="stamps.day"
      :title="`Open data-center roles per week at ${chart.series.map((s) => s.label).join(', ')} from ${stamps.day(chart.x[0]!)} to ${stamps.day(chart.x.at(-1)!)}`"
    />
    <TerminalTable
      caption="Open roles on each listed company’s job board at its newest read, with data-center and infrastructure roles"
      :columns="columns"
      :rows="rows"
      :row-key="(r) => r.id"
      :gap="(r) => r.unread !== null"
      nested
    >
      <template #cell-ticker="{ row: r }">
        <span :id="`listed-${r.ticker}`" class="font-mono text-highlighted">{{ r.ticker }}</span>
      </template>
      <template #cell-company="{ row: r }">
        {{ r.company }}
        <TerminalCaveatMark v-if="r.caveat" label="about this board" :text="r.caveat" />
      </template>
      <template v-for="key in FIGURES" :key="key" #[`cell-${key}`]="{ row: r }">
        <TerminalMeasured :of="r[key]" />
      </template>
      <template #cell-datacenter="{ row: r }">
        <span :class="r.host ? 'text-highlighted' : 'text-muted'">{{ r.datacenter }}</span>
      </template>
      <template #cell-source="{ row: r }">
        <TerminalProvenanceTag
          v-if="r.latest"
          :source-url="r.latest.source_url"
          :fetched-at="r.latest.fetched_at"
          label="Board"
        />
        <span v-else data-empty />
      </template>
      <template #gap="{ row: r }">
        <TerminalGap v-if="r.unread" inline v-bind="r.unread" />
      </template>
    </TerminalTable>
    <p class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
      <TerminalCaveatMark label="how roles are classed" :text="data.rule" />
      <span>A chip or connectivity maker’s data-center roles mostly sell to data centers.</span>
    </p>
    <TerminalExpand v-if="data.cut.length" show="Boards we don’t read" hide="Hide">
      <ul class="space-y-1 text-xs">
        <li v-for="c in data.cut" :key="c.ticker">
          <span class="mr-1 font-mono text-default">{{ c.ticker }}</span>
          <span class="text-muted">{{ c.reason }}</span>
        </li>
      </ul>
    </TerminalExpand>
  </div>
</template>
