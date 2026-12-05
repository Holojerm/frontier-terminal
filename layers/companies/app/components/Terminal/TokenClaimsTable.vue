<script setup lang="ts">
// Token volumes companies stated in their own words, newest first, each with its quote and
// where it was said (layers/companies/server/utils/terminal-token-claims.ts).

import type { TokenClaimRow } from '../../../shared/types/token-claims'

defineProps<{
  rows: TokenClaimRow[]
  caption: string
  /** The page's primary table: it runs with the page instead of its own scroll box. */
  flow?: boolean
  /** Leave out the company name, on a page that is already one lab's. */
  scoped?: boolean
}>()

const columns: TableColumn[] = [
  {
    key: 'stated_on',
    label: 'Stated',
    class: 'whitespace-nowrap font-mono text-xs text-muted',
    stack: 'inline',
  },
  { key: 'company', label: 'Company' },
  { key: 'figure', label: 'Figure' },
  { key: 'per_day', label: 'Per day', numeric: true, stack: 'inline' },
  { key: 'quote', label: 'In their words', stack: 'hide' },
]

const stamps = useStamps()
</script>

<template>
  <TerminalTable
    :caption="caption"
    :columns="columns"
    :rows="rows"
    :row-key="(r) => r.id"
    row-header="company"
    :flow="flow"
    stack
  >
    <template #cell-stated_on="{ row: r }">
      <time :datetime="r.stated_on">{{ stamps.date(r.stated_on) }}</time>
    </template>
    <template #cell-company="{ row: r }">
      <span v-if="!scoped" class="text-highlighted">{{ r.company }}</span>
      <span class="block text-xs text-muted">
        <a
          :href="r.source_url"
          class="underline underline-offset-2"
          target="_blank"
          rel="noopener noreferrer"
          >{{ r.origin === 'call' ? 'Earnings call' : 'Own site' }}</a
        >
      </span>
    </template>
    <template #cell-figure="{ row: r }">
      <span class="text-highlighted">{{ tokenClaimText(r) }}</span>
      <span v-if="r.scope" class="block text-xs text-muted">{{ r.scope }}</span>
    </template>
    <template #cell-per_day="{ row: r }">
      <span v-if="r.per_day !== null">{{ compactTokens(r.per_day) }}</span>
      <span v-else class="text-muted">Running total</span>
    </template>
    <template #cell-quote="{ row: r }">
      <q class="text-sm">{{ r.quote }}</q>
    </template>
  </TerminalTable>
</template>
