<script setup lang="ts">
// One block of a lab section, written once for both pages: a ruled sheet section on the tear
// sheet, a panel on the lab page. On the page its footnote numbers turn into the panel's
// source credit, since there is no numbered list to point at.

import type { Citation } from '#layers/core/app/types/terminal-ui'

const props = defineProps<{
  id: string
  title: string
  note?: string | null
  compact?: boolean
  /** The dataset page this block is a slice of. */
  more?: { label: string; to: string }
  /** The sheet's footnote numbers this block cites; the page prints them as its sources. */
  refs?: readonly (number | null)[]
  sources?: readonly SheetSource[]
  /** Runs the sheet's full width. */
  wide?: boolean
  flush?: boolean
}>()

provide(SHEET_REFS, props.compact)

const credits = computed<Citation[]>(() => {
  if (props.compact || !props.sources) return []
  const seen = [...new Set(props.refs ?? [])].filter((n): n is number => n !== null)
  return seen.flatMap((n) => {
    const s = props.sources![n - 1]
    return s ? [{ source_url: s.url, fetched_at: s.fetched_at, label: s.label }] : []
  })
})
</script>

<template>
  <TearSheetSection
    v-if="compact"
    :id="id"
    :title="title"
    :note="note"
    :class="wide ? 'sm:col-span-2 print:col-span-2' : undefined"
  >
    <slot />
  </TearSheetSection>
  <TerminalPanel
    v-else
    :id="id"
    :title="title"
    :note="note ?? undefined"
    :more="more"
    :flush="flush"
  >
    <slot />
    <template v-if="credits.length" #foot>
      <TerminalSources :sources="credits" />
    </template>
  </TerminalPanel>
</template>
