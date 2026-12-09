<script setup lang="ts">
// GPU rental prices over time: per GPU, the median on-demand price and spot as a
// share of on-demand, on each day a provider's page changed (two scales, two
// charts). Below the quorum the spot chart draws each provider. A range is drawn
// at its lower end and printed in full in the table.
// The price chart runs the Internet Archive's weekly median up to the day the live
// record starts, then the live median, as two series on one axis: one history,
// with the change of method visible as a change of ink and a marked seam, since
// the live median counts a different set of providers.

import type { GpuArchiveView, GpuHistoryView } from '../../../shared/types/gpu-prices'
import type { Citation } from '#layers/core/app/types/terminal-ui'

const props = defineProps<{
  history: GpuHistoryView
  archived?: GpuArchiveView | null
  sources?: Citation[]
}>()

const stamps = useStamps()
const pct = (n: number) => sharePct(n)
const wholePct = (n: number) => `${Math.round(n * 100)}%`
const range = (s: SpotShare) =>
  pct(s.low) === pct(s.high) ? pct(s.low) : `${pct(s.low)}–${pct(s.high)}`

/** 'Google Cloud joined', 'Verda left': the providers behind the median changed that day. */
const setNote = (c: { joined: string[]; left: string[] }) =>
  [
    ...(c.joined.length ? [`${c.joined.join(', ')} joined`] : []),
    ...(c.left.length ? [`${c.left.join(', ')} left`] : []),
  ].join(', ')

/** A line needs two points; one read is a number in the table, not a chart. */
const drawable = (values: (number | null)[]) => values.filter((v) => v !== null).length > 1

// Undefined only with no dates, when no chart is drawn and no title needs them.
const first = computed(() => props.history.dates[0])
const last = computed(() => props.history.dates.at(-1))

// The archive ends the day before the live record by construction; the filter
// keeps a stale backfill from overlapping it all the same.
const archiveDates = computed(() =>
  (props.archived?.dates ?? []).filter((d) => !first.value || d < first.value),
)
const priceX = computed(() => [...archiveDates.value, ...props.history.dates])
const priceFirst = computed(() => priceX.value[0])
const nulls = (n: number) => Array.from({ length: n }, () => null)

/** Per GPU: the live median, and the archived weekly median before it when there is one. */
const priceSeries = (g: GpuHistoryView['gpus'][number]) => {
  const a = archiveDates.value.length
  const archived = props.archived?.gpus.find((x) => x.gpu === g.gpu)?.median.slice(0, a) ?? []
  if (!drawable(archived)) return [{ id: 'median', label: 'Median', values: g.median }]
  return [
    { id: 'live', label: 'Live median', values: [...nulls(a), ...g.median] },
    {
      id: 'archived',
      label: 'Internet Archive, weekly median',
      values: [...archived, ...nulls(g.median.length)],
    },
  ]
}

const charts = computed(() =>
  props.history.gpus.map((g) => {
    const combined = g.spot_combined.some((s) => s !== null)
    const spot = combined
      ? [
          {
            id: 'combined',
            label: 'Median',
            values: g.spot_combined.map((s) => s?.low ?? null),
          },
        ]
      : g.spot.map((p) => ({
          id: p.provider,
          label: p.provider_name,
          values: p.share.map((s) => s?.low ?? null),
        }))
    return {
      gpu: g.gpu,
      notes: g.provider_changes.map((c) => `${stamps.day(c.date)}: ${setNote(c)}`),
      price: priceSeries(g),
      spot: spot.filter((s) => drawable(s.values)),
      spotRead: g.spot.length > 0,
      spotOf: combined ? 'the median across providers' : spot.map((s) => s.label).join(', '),
    }
  }),
)

const columns: TableColumn[] = [
  { key: 'date', label: 'Date', class: 'whitespace-nowrap font-mono text-xs' },
  { key: 'gpu', label: 'GPU', stack: 'inline' },
  { key: 'median', label: 'Median $ per GPU-hour', numeric: true },
  { key: 'providers', label: 'Providers', numeric: true },
  { key: 'spot', label: 'Spot as % of on-demand' },
]

const rows = computed(() =>
  props.history.dates
    .map((date, i) =>
      props.history.gpus.map((g) => {
        const combined = g.spot_combined[i]
        const singles = g.spot
          .filter((p) => p.share[i])
          .map((p) => `${p.provider_name} ${range(p.share[i]!)}`)
        const change = g.provider_changes.find((c) => c.date === date)
        return {
          key: `${date}:${g.gpu}`,
          date,
          gpu: g.gpu,
          median: measured(historyMedianGap(g.median[i], g.gpu), () => gpuHour(g.median[i]!)),
          // One count per date: `providers` runs parallel to `dates`.
          providers: change ? `${g.providers[i]!} (${setNote(change)})` : `${g.providers[i]!}`,
          spot: combined
            ? `${range(combined)} across ${singles.length} providers`
            : singles.join(', ') || 'none printed',
        }
      }),
    )
    .reverse()
    .flat(),
)
</script>

<template>
  <div class="space-y-3">
    <TerminalGap
      v-if="history.dates.length < 2"
      title="One day of prices so far."
      reason="A line needs two. The table has the first read."
    />
    <div v-else class="grid gap-3 lg:grid-cols-2">
      <TerminalCard v-for="c in charts" :id="`gpu-history-${c.gpu}`" :key="c.gpu" :title="c.gpu">
        <div class="space-y-1">
          <h4 class="text-xs text-muted">Median on-demand price, $ per GPU-hour</h4>
          <TerminalLineChart
            :gap-note="false"
            :tools="false"
            :x="c.price.length > 1 ? priceX : history.dates"
            :series="c.price"
            :format="gpuHour"
            :x-label="c.price.length > 1 ? monthYear : dayLabel"
            :point-label="stamps.day"
            :mark="c.price.length > 1 ? { at: first!, label: 'Live reads' } : undefined"
            step
            :title="
              c.price.length > 1
                ? `Median on-demand ${c.gpu} list price per GPU-hour across providers: weekly from Internet Archive copies, ${stamps.day(priceFirst!)} to ${stamps.day(archiveDates.at(-1)!)}, then live, ${stamps.day(first!)} to ${stamps.day(last!)}`
                : `Median on-demand ${c.gpu} list price per GPU-hour across providers, ${stamps.day(first!)} to ${stamps.day(last!)}`
            "
          />
          <p v-if="c.notes.length" class="text-xs text-muted">
            Providers counted changed: {{ c.notes.join('. ') }}.
          </p>
        </div>
        <div class="space-y-1">
          <h4 class="text-xs text-muted">Spot price as % of on-demand</h4>
          <TerminalLineChart
            :gap-note="false"
            :tools="false"
            v-if="c.spot.length"
            :x="history.dates"
            :series="c.spot"
            :format="pct"
            :tick-format="wholePct"
            :y-max="1"
            :x-label="dayLabel"
            :point-label="stamps.day"
            step
            :title="`${c.gpu} spot price as a share of the on-demand price for ${c.spotOf}, ${stamps.day(first!)} to ${stamps.day(last!)}`"
          />
          <!-- design-check-ignore: a chart waiting on its second day, not a missing figure. -->
          <TerminalGap
            v-else-if="c.spotRead"
            inline
            title="One day of spot prices so far"
            reason="A line needs two. The table has the first read."
          />
          <TerminalGap
            v-else
            inline
            :title="EMPTY.notDisclosed"
            :reason="`No spot price yet: none of the provider pages we read has printed a spot price for the ${c.gpu}.`"
          />
        </div>
      </TerminalCard>
    </div>
    <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <TerminalGapNote :series="charts.flatMap((c) => [...c.price, ...c.spot])" />
      <TerminalChartTools
        class="ml-auto"
        :title="'On-demand price per GPU-hour and spot share'"
        :tables="[
          {
            x: history.dates,
            series: history.gpus.flatMap((g, i) => [
              { label: `${g.gpu} median $/GPU-hour`, values: g.median },
              ...charts[i]!.spot.map((s) => ({
                label: `${g.gpu} spot share, ${s.label}`,
                values: s.values,
              })),
            ]),
          },
          ...(archived && archiveDates.length
            ? [
                {
                  x: archiveDates,
                  series: archived.gpus.map((g) => ({
                    label: `${g.gpu} weekly median $/GPU-hour, Internet Archive`,
                    values: g.median.slice(0, archiveDates.length),
                  })),
                },
              ]
            : []),
        ]"
      />
    </div>

    <TerminalExpand show="Every date, as a table" hide="Hide the table">
      <TerminalTable
        caption="Median on-demand GPU price and spot price as a share of on-demand, per date and GPU, newest first"
        :columns="columns"
        :rows="rows"
        :row-key="(r) => r.key"
        nested
        stack
      >
        <template #cell-date="{ row: r }">{{ stamps.day(r.date) }}</template>
      </TerminalTable>
    </TerminalExpand>

    <TerminalSources :sources="sources" />
  </div>
</template>
