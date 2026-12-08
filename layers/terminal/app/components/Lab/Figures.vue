<script setup lang="ts">
// A section's headline figures, from the tear sheet's builder. On the sheet they print with
// footnote numbers; on the lab page each is a readout figure with its source credit, and a
// figure the lab has no source for is left to the section's "Not covered" line.

const props = defineProps<{
  figures: SheetFigure[]
  sources: SheetSource[]
  compact?: boolean
  wide?: boolean
}>()

const shown = computed(() => props.figures.filter((f) => !isNotCovered(f)))

const sourceOf = (f: SheetFigure) => {
  const n = f.ref ?? f.refs?.[0] ?? null
  const s = n === null ? null : props.sources[n - 1]
  return s ? { source_url: s.url, fetched_at: s.fetched_at, label: s.label } : null
}
</script>

<template>
  <TearSheetFigures v-if="compact" :figures="figures" :wide="wide" />
  <dl
    v-else-if="shown.length"
    class="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4"
  >
    <TerminalFigure
      v-for="f in shown"
      :key="f.label"
      :label="f.label"
      :value="f.value"
      :delta="f.delta"
      :sub="f.lines.join(' ') || null"
      :source="sourceOf(f)"
      :gap="f.gap ? { title: f.gap.title, reason: f.gap.reason ?? undefined } : null"
    />
  </dl>
</template>
