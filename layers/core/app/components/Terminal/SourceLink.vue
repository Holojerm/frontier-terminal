<script setup lang="ts">
// A link to a source (DESIGN.md › Link targets). The link opens the page a person
// can read. When that isn't the URL we fetched (JSON, a feed, an API endpoint), the
// fetched URL follows as a second link whose text is its format, so the citation
// keeps both. Classes and attributes on the component land on the first link.

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  /** The source URL as the datum carries it. */
  url: string
  /** Print only the first link, where the fetched URL is linked beside it already. */
  pageOnly?: boolean
}>()

const link = computed(() => sourceLink(props.url))
const href = computed(() => link.value.page ?? props.url)
</script>

<template>
  <!-- No readable page is known: the one link says what it opens. -->
  <a
    v-if="link.page === null"
    v-bind="$attrs"
    :href="url"
    :data-format="link.format"
    target="_blank"
    rel="noopener noreferrer"
    ><slot :href="href">{{ hostOf(href) }}</slot> ({{ link.format }})</a
  >
  <template v-else>
    <a v-bind="$attrs" :href="href" target="_blank" rel="noopener noreferrer"
      ><slot :href="href">{{ hostOf(href) }}</slot></a
    >
    <!-- min-w-6 and min-h-6: a three-letter label alone is under the 24px target floor.
         min-h-6 also keeps a TerminalTable from giving it the inline-link padding and
         negative margin, which would close the gap to the first link. text-toned: muted
         is 4.17:1 on a tinted notice (the cross-check alert on /prices). -->
    <a
      v-if="link.format && !pageOnly"
      :href="url"
      :data-format="link.format"
      :title="url"
      :aria-label="`${link.format}, ${hostOf(url)}`"
      target="_blank"
      rel="noopener noreferrer"
      class="ml-2 inline-block min-h-6 min-w-6 text-center font-sans text-xs leading-6 font-normal text-toned underline underline-offset-2 hover:text-default"
      >{{ link.format }}</a
    >
  </template>
</template>
