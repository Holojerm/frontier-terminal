<script setup lang="ts">
// One labelled reading (DESIGN.md › Terminal primitives): the label, the
// value in the data face, its delta as a visible sign, an optional trend, a
// sub-line, and the citation. A figure with nothing to show states the gap in its place.
// Renders a dt/dd pair, so it sits inside a parent `<dl>`. A figure summed over many sources
// credits them all ('9 labs’ price pages · newest read 46m ago'), never one of them.

const props = defineProps<{
  label: string
  value?: string | null
  delta?: string | null
  /** Oldest first; the sparkline is decorative, the value carries the reading. */
  spark?: (number | null)[]
  sub?: string | null
  /** The fuller reading this figure summarizes. */
  to?: string
  source?: {
    source_url: string
    fetched_at: string
    label?: string
    failing_since?: string
  } | null
  /** Many sources: how many, the newest read among them, and where the page lists them. */
  sources?: {
    count: number
    noun: readonly [string, string]
    newest: string
    to: string
  } | null
  /** Which of the four gaps applies when there is no value (empty-states.ts). */
  gap?: Gap | null
  /**
   * Below `sm`, drop the sub-line and the sparkline: a front-page card sits two to a
   * row on a phone. The citation stays.
   */
  brief?: boolean
}>()

const stamps = useStamps()
// A gap wins over a value; a figure with neither prints its label alone.
const measured = computed<Measured | null>(() =>
  props.gap
    ? { value: null, gap: props.gap }
    : props.value
      ? { value: props.value, gap: null }
      : null,
)
const sourcesText = computed(() => {
  const s = props.sources
  return s ? `${count(s.count)} ${s.count === 1 ? s.noun[0] : s.noun[1]}` : ''
})
</script>

<template>
  <!-- `data-reading`: with a value this is data to the page rules (test/lib/page-rules.ts ›
       DATA_MARKS), which hold the first of it to the first phone screen. A gap is not. -->
  <div class="min-w-0 space-y-1" :data-reading="value && !gap ? '' : undefined">
    <dt class="text-xs text-muted">{{ label }}</dt>
    <dd class="space-y-1">
      <TerminalMeasured v-if="measured" v-slot="{ value: shown }" :of="measured">
        <p class="flex flex-wrap items-baseline gap-x-2">
          <NuxtLink
            v-if="to"
            :to="to"
            class="min-w-6 font-mono text-lg text-highlighted sm:text-xl hover:underline hover:underline-offset-2"
          >
            {{ shown }}
          </NuxtLink>
          <span v-else class="font-mono text-lg text-highlighted sm:text-xl">{{ shown }}</span>
          <span v-if="delta" class="font-mono text-xs text-muted">{{ delta }}</span>
          <TerminalSparkline
            v-if="spark && spark.filter((v) => v !== null).length > 1"
            :values="spark"
            class="self-center"
            :class="brief ? 'max-sm:hidden' : undefined"
          />
        </p>
      </TerminalMeasured>
      <p v-if="sub" class="text-xs text-muted" :class="brief ? 'max-sm:hidden' : undefined">
        {{ sub }}
      </p>
      <TerminalProvenanceTag
        v-if="source"
        :label="source.label"
        :source-url="source.source_url"
        :fetched-at="source.fetched_at"
        :failing-since="source.failing_since"
      />
      <p v-else-if="sources" class="text-xs leading-6 text-toned">
        <NuxtLink :to="sources.to" class="underline underline-offset-2 hover:text-default">{{
          sourcesText
        }}</NuxtLink>
        · newest read
        <time :datetime="sources.newest" :title="`fetched ${exactStamp(sources.newest)}`">{{
          stamps.relative(sources.newest)
        }}</time>
      </p>
    </dd>
  </div>
</template>
