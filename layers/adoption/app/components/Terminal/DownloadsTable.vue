<script setup lang="ts">
// Package downloads per lab, the newest 28 days against the 28 before (npm, PyPI). A table:
// the registries count different things (npm every tarball, pypistats drops mirrors), so
// only each package's own change compares. That change rides on all-of-npm growth, so the
// adjusted change (npm only, ÷ the control basket) and each core SDK's share sit beside it.

import type { AdoptionData } from '../../../shared/utils/adoption-views'

const stamps = useStamps()

const figures = useFigures()

const props = defineProps<{
  downloads: AdoptionData['downloads']
  caveat: string
  /** 'sdk' or 'agent' to show one kind. */
  kind?: 'sdk' | 'agent'
  /** Link each lab's name to its page: on Demand, not on the lab's own page. */
  labLinks?: boolean
}>()

// On a phone a row is three lines: the package, with its registry and lab beside it as on
// the weekly charts (the two columns hide), then the figures, each behind its label.
const COLUMNS: TableColumn[] = [
  { key: 'package', label: 'Package' },
  { key: 'lab', label: 'Lab', stack: 'hide' },
  { key: 'registry', label: 'Registry', stack: 'hide' },
  { key: 'last', label: 'Last 28 days', numeric: true, stack: 'labelled' },
  { key: 'change', label: 'vs prior 28', numeric: true, stack: 'labelled' },
  {
    key: 'adjusted',
    label: 'Adjusted',
    hint: 'vs prior 28, against npm',
    numeric: true,
    stack: 'labelled',
  },
  { key: 'share', label: 'Share', hint: 'of tracked SDKs', numeric: true, stack: 'labelled' },
  { key: 'through', label: 'Through', keep: true, stack: 'labelled' },
]

// Labs in the site's order; each lab's packages by downloads.
const rows = computed(() =>
  inLabOrder(
    props.downloads
      .filter((d) => !props.kind || d.kind === props.kind)
      .sort((a, b) => (b.last_28d ?? -1) - (a.last_28d ?? -1)),
    (d) => d.lab,
  ).map((d) => {
    const figure = (gap: Gap | null, text: () => string): Measured =>
      gap ? { value: null, gap } : { value: text(), gap: null }
    return {
      ...d,
      lab: LAB_DISPLAY[d.lab],
      lab_to: `/labs/${d.lab}#downloads`,
      // A row with no full 28 days is a gap row (`gap` below): these cells are not drawn.
      last: d.last_28d === null ? null : figures.tokens(d.last_28d),
      change: figure(downloadChangeGap(d), () => pctLabel(pctChange(d.prior_28d, d.last_28d)!)),
      adjusted: figure(downloadAdjustedGap(d), () =>
        pctLabel(pctChange(d.normalized_prior_28d, d.normalized_last_28d)!),
      ),
      share: figure(downloadShareGap(d), () => sharePct(d.share_28d)),
    }
  }),
)
const FIGURES = ['change', 'adjusted', 'share'] as const
// A column that applies to no row is left out: the coding agents' table has no share, and a
// column of "not covered" repeated says less than its absence. A column we could not read
// stays, so the gap is stated.
const columns = computed(() =>
  COLUMNS.filter(
    (c) =>
      !(FIGURES as readonly string[]).includes(c.key) ||
      rows.value.some((r) => r[c.key as (typeof FIGURES)[number]].gap?.title !== EMPTY.notCovered),
  ),
)
const sources = computed(() =>
  props.downloads
    .flatMap((d) => (d.source && (!props.kind || d.kind === props.kind) ? [d.source] : []))
    .slice(0, 2),
)
</script>

<template>
  <div class="space-y-3">
    <TerminalTable
      :caption="
        kind === 'agent'
          ? 'Coding-agent package downloads, last 28 days'
          : 'SDK downloads per lab, last 28 days'
      "
      :columns="columns"
      :rows="rows"
      :row-key="(r) => r.recipe_id"
      :gap="(r) => r.last_28d === null"
      nested
      stack
    >
      <template #cell-package="{ row }">
        <TerminalSourceLink v-if="row.source" :url="row.source.source_url" class="font-mono">{{
          row.package
        }}</TerminalSourceLink>
        <span v-else class="font-mono">{{ row.package }}</span>
        <span class="text-toned sm:hidden">
          · {{ row.registry }} ·
          <NuxtLink v-if="labLinks" :to="row.lab_to" class="underline underline-offset-2">{{
            row.lab
          }}</NuxtLink>
          <template v-else>{{ row.lab }}</template>
        </span>
      </template>
      <template #cell-lab="{ row }">
        <NuxtLink v-if="labLinks" :to="row.lab_to" class="underline underline-offset-2">{{
          row.lab
        }}</NuxtLink>
        <template v-else>{{ row.lab }}</template>
      </template>
      <template v-for="key in FIGURES" :key="key" #[`cell-${key}`]="{ row }">
        <TerminalMeasured :of="row[key]" />
      </template>
      <template #cell-through="{ row }">
        <template v-if="row.through">{{ stamps.day(row.through) }}</template>
        <span v-else data-empty />
      </template>
      <template #gap>
        <TerminalGap inline :title="EMPTY.notReadable" reason="No full 28 days on record yet." />
      </template>
    </TerminalTable>
    <TerminalSources
      :sources="sources"
      :caveats="[{ text: caveat, label: 'downloads, not users' }]"
    />
  </div>
</template>
