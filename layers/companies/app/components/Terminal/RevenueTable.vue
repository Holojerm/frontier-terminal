<script setup lang="ts">
// Disclosed revenue as one row per lab: the newest reported period, its
// value, the filing it came from. The front page's reading; every period,
// restatements and the parent/issuer distinction in full are on /revenue.
// Labs with the same gap share one line after the figures.

import type { RevenueData } from '../../../shared/types/revenue'

const watchlist = useWatchlist()

const figures = useFigures()

defineProps<{ revenue: RevenueData }>()

const columns: TableColumn[] = [
  { key: 'display', label: 'Lab', class: 'whitespace-nowrap' },
  { key: 'period', label: 'Newest period', class: 'whitespace-nowrap text-xs' },
  { key: 'value', label: 'Revenue', numeric: true },
  { key: 'filing', label: 'Filing', class: 'whitespace-nowrap text-xs text-muted' },
  { key: 'source', label: 'Source', keep: true },
]

// Called only on rows with no period, where revenueGap always states one.
const gapOf = (p: RevenueProviderView): GapRef => revenueGap(p) ?? { title: EMPTY.notReadable }
const stamps = useStamps()

/** 'Alphabet Inc. (GOOGL)', or the ticker or CIK alone where the filer has no name on file. */
const filerName = (f: NonNullable<RevenueProviderView['filer']>) => {
  const id = f.ticker ?? `CIK ${f.cik}`
  return f.entity_name ? `${f.entity_name} (${id})` : id
}
</script>

<template>
  <TerminalTable
    caption="Newest SEC-reported revenue per lab, with the filing it came from"
    :columns="columns"
    :rows="watchlist.first(revenue.providers, (p) => p.provider)"
    :row-key="(p) => p.provider"
    :gap="(p) => !p.periods[0]"
    :fold-gaps="(p) => gapOf(p).title"
    stack
  >
    <template #cell-display="{ row: p }">
      {{ p.display }}
      <TerminalCaveatMark
        v-if="p.disclosure === 'parent' && p.filer"
        label="parent"
        :text="`${filerName(p.filer)}, consolidated. That’s the whole parent’s revenue, not ${p.display}’s.`"
        class="ml-1"
      />
    </template>
    <template #cell-period="{ row: p }">
      <time :datetime="p.periods[0]!.start">{{ stamps.day(p.periods[0]!.start) }}</time> →
      <time :datetime="p.periods[0]!.end">{{ stamps.day(p.periods[0]!.end) }}</time>
      <span class="block text-muted">{{ periodLabel(p.periods[0]!.days) }}</span>
    </template>
    <template #cell-value="{ row: p }">
      <span class="text-highlighted" :title="`USD ${count(p.periods[0]!.val)}`">
        {{ figures.usd(p.periods[0]!.val) }}
      </span>
    </template>
    <template #cell-filing="{ row: p }">
      <TerminalSourceLink
        :url="p.periods[0]!.filing_url"
        class="underline underline-offset-2 hover:text-default"
        :title="`Accession ${p.periods[0]!.accession_no} · tag ${p.periods[0]!.tag}`"
        >{{ p.periods[0]!.form }}</TerminalSourceLink
      >
      filed <time :datetime="p.periods[0]!.filed">{{ stamps.day(p.periods[0]!.filed) }}</time>
    </template>
    <template #cell-source="{ row: p }">
      <TerminalSources :sources="p.sources.slice(0, 1)" />
    </template>
    <template #gap="{ row: p, rows }">
      <TerminalGap v-if="rows" inline :title="gapOf(p).title" />
      <TerminalGap v-else inline v-bind="gapOf(p)" />
    </template>
    <template #fold-name="{ row: p }">
      {{ p.display
      }}<TerminalCaveatMark
        v-if="gapOf(p).reason"
        :name="`Why: ${p.display}`"
        :text="gapOf(p).reason!"
        class="-mr-1.5 align-middle"
      />
    </template>
  </TerminalTable>
</template>
