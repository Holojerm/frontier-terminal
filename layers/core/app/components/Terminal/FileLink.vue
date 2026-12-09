<script setup lang="ts">
// A link to one of the site's own files or raw routes: an export, an API route, the
// alerts feed (DESIGN.md › Link targets). It carries `data-format`, and its text ends
// with the format unless it names it already. Every such link goes through here
// (`bun run design:check` fails on one that doesn't), so none ships without its label.
// Classes and attributes land on the link.

const props = defineProps<{
  /** A path on this site: /export/prices_latest.csv, /api/probes, /alerts.xml. */
  to: string
  /** The link's text. Without it, the path. */
  label?: string
  /** Print it as a small link button, as the table list on /data does. */
  button?: boolean
}>()

const format = computed(() => {
  const found = fileFormat(props.to)
  if (!found) throw new Error(`TerminalFileLink: ${props.to} is a page. Link it with NuxtLink.`)
  return found
})
const text = computed(() => fileLinkText(props.label ?? props.to, format.value))
</script>

<template>
  <UButton
    v-if="button"
    :to="to"
    external
    size="xs"
    variant="link"
    color="neutral"
    :label="text"
    :data-format="format"
  />
  <NuxtLink v-else :to="to" external :data-format="format">{{ text }}</NuxtLink>
</template>
