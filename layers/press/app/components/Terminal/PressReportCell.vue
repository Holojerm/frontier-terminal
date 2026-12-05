<script setup lang="ts">
// One press report in a table cell: its headline linked to the article, and
// the outlet under it with how many others ran the story. `stamp` links the
// publish time instead, with the headline on hover. A stamp, or `firstOutlet`,
// names the outlet alone.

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
  <a
    :href="report.url"
    target="_blank"
    rel="noopener noreferrer"
    :title="stamp ? report.title : undefined"
    class="underline underline-offset-2 hover:text-primary"
  >
    <time v-if="stamp" :datetime="report.published_at">{{
      stamps.absolute(report.published_at)
    }}</time>
    <template v-else>{{ report.title }}</template>
  </a>
  <span class="block text-xs text-muted">{{ report.outlet }}{{ more }}</span>
</template>
