<script setup lang="ts">
// Status-page incidents per month as one line per lab: the Internet Archive's
// copies of its feed before our first read, our own reads since, with the seam
// marked. A month neither reaches whole is a break in the line, not a low count.
// Labs run in the site's lab order, like By lab above, and months read "Jan 2023"
// as everywhere.

import { count } from '#layers/core/shared/utils/terminal-format'
import type { IncidentMonthlyLab, IncidentMonthlyView } from '../../../shared/types/incidents'

const props = defineProps<{ monthly: IncidentMonthlyView }>()

const stamps = useStamps()

const charts = computed(() =>
  inLabOrder(props.monthly.labs, (l) => l.provider)
    .map((l) => ({ lab: l, values: l.counts.map((c, i) => (l.covered[i] === 1 ? c : null)) }))
    .filter((c) => c.values.filter((v) => v !== null).length > 1),
)

/** The month our own reads of a lab's feed began, when copies come before it on the chart. */
const seam = (l: IncidentMonthlyLab) => {
  const at = l.live_from?.slice(0, 7)
  return l.copies > 0 && at && props.monthly.months.includes(at)
    ? { at, label: 'Live reads' }
    : undefined
}
const reasons = computed(
  () => new Map(props.monthly.not_covered.map((n) => [n.provider, n.reason])),
)
const yMax = computed(() =>
  Math.max(1, ...charts.value.flatMap((c) => c.values.filter((v): v is number => v !== null))),
)

const columns: TableColumn[] = [
  { key: 'lab', label: 'Lab' },
  { key: 'span', label: 'Copies' },
  { key: 'incidents', label: 'Incidents', numeric: true },
  { key: 'source', label: 'Source', keep: true },
]
// A lab with no archived copies is a gap row here, with the reason: its months above
// come from our reads alone.
const rows = computed(() =>
  inLabOrder(props.monthly.labs, (l) => l.provider).map((l) => ({
    ...l,
    none:
      l.copies === 0 && reasons.value.has(l.provider)
        ? absent(
            'notCovered',
            reasons.value.get(l.provider)!,
            `Why ${l.display} has no archived incidents`,
          )
        : null,
  })),
)
</script>

<template>
  <div class="space-y-3">
    <div v-if="charts.length" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <TerminalCard
        v-for="c in charts"
        :id="`incidents-monthly-${c.lab.provider}`"
        :key="c.lab.provider"
        :title="c.lab.display"
      >
        <TerminalLineChart
          :gap-note="false"
          :tools="false"
          :x="monthly.months"
          :series="[{ id: 'count', label: 'Incidents', values: c.values }]"
          :format="(v) => count(v)"
          :x-label="monthYear"
          :point-label="monthYear"
          :y-max="yMax"
          :height="140"
          :mark="seam(c.lab)"
          :title="
            c.lab.copies
              ? `Status-page incidents ${c.lab.display} posted per month, from archived copies of its feed and then our own reads`
              : `Status-page incidents ${c.lab.display} posted per month, from our reads of its feed`
          "
        />
      </TerminalCard>
    </div>
    <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <TerminalGapNote :series="charts" />
      <TerminalChartTools
        class="ml-auto"
        :title="'Status-page incidents per month, from archived copies of each lab’s feed and our own reads'"
        :tables="[
          {
            x: monthly.months,
            series: charts.map((c) => ({ label: c.lab.display, values: c.values })),
          },
        ]"
      />
    </div>

    <TerminalExpand show="Archived copies of each feed" hide="Hide the archived copies">
      <TerminalTable
        caption="Archived copies of each lab’s status feed"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.provider"
        :gap="(r) => r.none !== null"
        align="top"
        flow
        stack
      >
        <template #cell-lab="{ row: r }">{{ r.display }}</template>
        <template #cell-span="{ row: r }">
          <span v-if="r.first_copy && r.last_copy" class="font-mono"
            >{{ stamps.day(r.first_copy) }} – {{ stamps.day(r.last_copy) }}</span
          >
          <span v-else class="text-muted">none</span>
        </template>
        <template #cell-incidents="{ row: r }">
          <template v-if="r.copies">{{ count(r.archived_incidents) }}</template>
          <span v-else data-empty />
        </template>
        <template #cell-source="{ row: r }">
          <ul v-if="r.feeds.length" class="space-y-1">
            <li v-for="f in r.feeds" :key="f.url">
              <TerminalSourceLink
                :url="f.archive_url"
                class="font-mono text-xs break-all underline underline-offset-2"
                >{{ f.url.replace(/^https:\/\//, '') }}</TerminalSourceLink
              >
            </li>
          </ul>
          <span v-else data-empty />
        </template>
        <template #gap="{ row: r }">
          <TerminalGap v-if="r.none" inline v-bind="r.none" />
        </template>
      </TerminalTable>
    </TerminalExpand>

    <p class="text-xs text-toned">
      Source: each lab’s status feed. Months before our first read come from copies in the
      <a
        href="https://web.archive.org/"
        target="_blank"
        rel="noopener noreferrer"
        class="py-1.5 underline underline-offset-2 hover:text-default"
        >Internet Archive</a
      >.
    </p>
  </div>
</template>
