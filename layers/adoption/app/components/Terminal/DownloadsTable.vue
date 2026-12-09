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
}>()

const columns: TableColumn[] = [
  { key: 'package', label: 'Package' },
  { key: 'lab', label: 'Lab' },
  { key: 'registry', label: 'Registry' },
  { key: 'last', label: 'Last 28 days', numeric: true },
  { key: 'change', label: 'vs prior 28', numeric: true },
  { key: 'adjusted', label: 'Adjusted', hint: 'vs prior 28, against npm', numeric: true },
  { key: 'share', label: 'Share', hint: 'of tracked SDKs', numeric: true },
  { key: 'through', label: 'Through', keep: true },
]

// Labs in the site's order; each lab's packages by downloads.
const rows = computed(() =>
  inLabOrder(
    props.downloads
      .filter((d) => !props.kind || d.kind === props.kind)
      .sort((a, b) => (b.last_28d ?? -1) - (a.last_28d ?? -1)),
    (d) => d.lab,
  ).map((d) => {
    const change = pctChange(d.prior_28d, d.last_28d)
    const adjusted = pctChange(d.normalized_prior_28d, d.normalized_last_28d)
    return {
      ...d,
      lab: LAB_DISPLAY[d.lab],
      last: d.last_28d === null ? '' : figures.tokens(d.last_28d),
      change: change === null ? '—' : pctLabel(change),
      adjusted: adjusted === null ? '—' : pctLabel(adjusted),
      share: sharePct(d.share_28d),
      through: d.through ? stamps.day(d.through) : '',
    }
  }),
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
    >
      <template #cell-package="{ row }">
        <TerminalSourceLink v-if="row.source" :url="row.source.source_url" class="font-mono">{{
          row.package
        }}</TerminalSourceLink>
        <span v-else class="font-mono">{{ row.package }}</span>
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
