<script setup lang="ts">
// The page's answer on one screen: the registered cells that hold at their
// wave's bar, the counts against both bars, the five series closest to
// clearing, and where the forward calls stand. Each part links down to its detail.

import type { SignalFamilyCell, SignalsData } from '../../../shared/utils/signals'

const props = defineProps<{ data: SignalsData }>()

const stamps = useStamps()
const card = computed(() => signalScorecard(props.data))
const byId = computed(() => new Map(props.data.series.map((s) => [s.id, s])))
const current = computed(() => props.data.families.filter((f) => !f.superseded_by))

const fmtP = (p: number | null) =>
  p === null ? '' : p < 0.001 ? 'p < 0.001' : `p ${grouped(p, 3)}`

const fmtEstimate = (s: SignalSeriesView | undefined, stat: SignalStat) => {
  if (stat.estimate === null) return ''
  return s?.test === 'event' ? signedPercent(stat.estimate * 100) : `r ${grouped(stat.estimate, 2)}`
}

const tickerLabel = (t: string) => (t === POOLED_TICKER ? 'all companies pooled' : t)
const horizonLabel = (h: number) => `${h} trading day${h === 1 ? '' : 's'}`

/** The shuffled-signs placebo for a pooled cell, when the run has one. */
const placebo = (c: SignalFamilyCell) => {
  const run = byId.value.get(c.series)?.permutation
  const p = run?.cells.find((x) => x.horizon === c.horizon)?.out ?? null
  if (!run || p === null) return ''
  const least = 1 / (run.draws + 1)
  return p <= least * 1.0001 ? `p < ${trimmed(least, 4)}` : `p ${grouped(p, 3)}`
}

const holding = computed(() =>
  current.value.flatMap((f) =>
    f.cells
      .filter((c) => signalFamilyCellHolds(c, f.bonferroni_p))
      .map((c) => ({ family: f, c, series: byId.value.get(c.series) })),
  ),
)

const allTestsHolds = computed(
  () =>
    props.data.series.flatMap((s) =>
      s.cells.filter((c) => signalCellHolds(c, props.data.bonferroni_p)),
    ).length,
)

const registered = computed(() => registeredHolds(props.data))

const tiles = computed(() => [
  {
    label: 'Registered cells',
    value: grouped(props.data.tests),
    sub: `${grouped(props.data.results)} with a held-out result`,
  },
  {
    label: 'Clear the all-tests bar',
    value: grouped(allTestsHolds.value),
    sub:
      props.data.bonferroni_p === null
        ? undefined
        : `p < ${props.data.bonferroni_p.toPrecision(2)}`,
  },
  {
    label: 'Registered cells that hold',
    value: grouped(registered.value.holds),
    sub: `of ${grouped(registered.value.cells)}, at their wave’s bar`,
    to: '#waves',
  },
  {
    label: 'Series waiting on history',
    value: grouped(card.value.counts.waiting),
    sub: `of ${grouped(card.value.counts.total)}`,
    to: '#scorecard',
  },
])

const closest = computed(() => card.value.tested.slice(0, 5))

const forward = computed(() => {
  const calls = props.data.forward_calls
  const open = calls.filter((c) => !c.actual)
  const next = [...open].sort((a, b) => a.period.end.localeCompare(b.period.end))[0]
  return { total: calls.length, settled: calls.length - open.length, next }
})
</script>

<template>
  <div class="space-y-4">
    <div class="space-y-2">
      <h3 class="text-xs text-muted">
        {{ holding.length === 1 ? 'The result that holds' : 'Results that hold' }}
      </h3>
      <TerminalGap
        v-if="!holding.length"
        title="No registered cell holds yet."
        reason="Each wave’s cells were written down before they ran."
      />
      <ul v-else class="space-y-2">
        <li v-for="h in holding" :key="`${h.family.id}|${h.c.series}|${h.c.ticker}|${h.c.horizon}`">
          <p class="flex flex-wrap items-baseline gap-x-3">
            <span class="font-mono text-xl text-highlighted">{{
              fmtEstimate(h.series, h.c.cell!.out)
            }}</span>
            <span class="text-sm text-highlighted">{{ h.series?.label ?? h.c.series }}</span>
          </p>
          <p class="text-xs text-muted">
            {{ tickerLabel(h.c.ticker) }}, {{ horizonLabel(h.c.horizon) }},
            {{ fmtP(h.c.cell!.out.p_value) }} on {{ grouped(h.c.cell!.out.n) }} held-out
            {{ h.series?.test === 'event' ? 'events' : 'periods'
            }}<template v-if="placebo(h.c)">. Signs shuffled: {{ placebo(h.c) }}</template>. From
            <a
              :href="`#${h.family.id}`"
              class="underline underline-offset-2 hover:text-highlighted"
              >{{ h.family.label }}</a
            >, registered {{ stamps.day(h.family.registered) }}.
          </p>
        </li>
      </ul>
    </div>

    <dl class="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-default pt-3 sm:grid-cols-4">
      <TerminalFigure
        v-for="t in tiles"
        :key="t.label"
        :label="t.label"
        :value="t.value"
        :sub="t.sub"
        :to="t.to"
      />
    </dl>

    <TerminalSignalPValues :data="data" class="border-t border-default pt-3" />

    <div v-if="closest.length" class="space-y-2 border-t border-default pt-3">
      <h3 class="text-xs text-muted">Closest to clearing, held out</h3>
      <ol class="space-y-1 text-sm">
        <li
          v-for="r in closest"
          :key="r.id"
          class="flex flex-wrap items-baseline justify-between gap-x-4"
        >
          <a
            :href="`#${r.id}`"
            class="min-w-0 underline underline-offset-2 hover:text-highlighted"
            >{{ r.label }}</a
          >
          <span v-if="r.best" class="font-mono text-xs text-muted">
            {{ r.best.ticker === POOLED_TICKER ? 'pooled' : r.best.ticker }} {{ r.best.horizon }}d
            {{ fmtEstimate(r, r.best.out) }}, {{ fmtP(r.best.out.p_value) }}
          </span>
        </li>
      </ol>
    </div>

    <p class="border-t border-default pt-3 text-sm text-default">
      <a href="#forward-calls" class="underline underline-offset-2 hover:text-highlighted"
        >Forward calls</a
      >: {{ grouped(forward.total) }} recorded, {{ grouped(forward.settled) }} settled.
      <template v-if="forward.next">
        Next to settle: {{ callTitle(forward.next) }} ({{ forward.next.ticker }}), period ending
        {{ stamps.day(forward.next.period.end) }}.
      </template>
    </p>
  </div>
</template>
