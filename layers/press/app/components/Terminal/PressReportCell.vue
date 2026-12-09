<script setup lang="ts">
// One press report in a table cell: its headline linked to the article, and
// the outlet under it with how many others ran the story. `stamp` prints the
// publish time and links the outlet under it, with the headline on hover: a
// time alone is never link text (DESIGN.md › Link text). A stamp, or
// `firstOutlet`, names the outlet alone.

const props = defineProps<{
  report: { url: string; title: string; outlet: string; published_at: string; outlets?: number }
  stamp?: boolean
  firstOutlet?: boolean
}>()

const stamps = useStamps()
const more = computed(() =>
  !props.stamp && !props.firstOutlet && props.report.outlets && props.report.outlets > 1
    ? ` and ${props.report.outlets - 1} more`
    : '',
)
</script>

<template>
  <template v-if="stamp">
    <time :datetime="report.published_at">{{ stamps.absolute(report.published_at) }}</time>
    <span class="block text-xs">
      <a
        :href="report.url"
        target="_blank"
        rel="noopener noreferrer"
        :title="report.title"
        class="inline-block leading-6 text-toned underline underline-offset-2 hover:text-primary"
        >{{ report.outlet }}</a
      >
    </span>
  </template>
  <template v-else>
    <a
      :href="report.url"
      target="_blank"
      rel="noopener noreferrer"
      class="underline underline-offset-2 hover:text-primary"
      >{{ report.title }}</a
    >
    <span class="block text-xs text-muted">{{ report.outlet }}{{ more }}</span>
  </template>
</template>
