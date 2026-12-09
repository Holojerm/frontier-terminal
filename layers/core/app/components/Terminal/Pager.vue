<script setup lang="ts" generic="T">
// A long list a page at a time: the slot gets the page's rows. Two forms.
//
// In the browser (the default), for a list inside a panel, where a page in the URL would
// name the page, not the list.
//
// In the URL (`param`), for a page's primary table of hundreds of rows (DESIGN.md ›
// Component behavior › Scroll): the page is a query parameter and the controls are links,
// so every page of rows is server-rendered and a crawler can walk them. One control prints
// every row for find-in-page.

const props = withDefaults(
  defineProps<{
    rows: T[]
    size?: number
    label: string
    /** The query parameter that holds the page; without one the page is kept in the browser. */
    param?: string
    /** Where a new page starts reading: the list's own anchor, so it opens at its first row. */
    hash?: string
    /** A row's anchor. With `param`, a link to a row on another page opens that page. */
    rowId?: (row: T) => string | undefined
  }>(),
  { size: 20 },
)

const route = useRoute()

/** Open the page that holds the row the hash names. The hash is the browser's, so it runs there. */
async function followHash() {
  const id = decodeURIComponent(route.hash.slice(1))
  if (!id || !props.param || !props.rowId || showAll.value) return
  const at = props.rows.findIndex((row) => props.rowId!(row) === id)
  if (at < 0) return
  const to = Math.floor(at / props.size) + 1
  if (to === page.value) return
  await navigateTo(
    { query: { ...route.query, [props.param]: to > 1 ? String(to) : undefined }, hash: route.hash },
    { replace: true },
  )
  // The router scrolled before the row existed.
  await nextTick()
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView())
}
onMounted(followHash)
watch(() => route.hash, followHash)

const local = ref(1)
watch(
  () => props.rows,
  () => (local.value = 1),
)
const showAll = ref(false)

const pages = computed(() => Math.max(1, Math.ceil(props.rows.length / props.size)))
/** The page printed: the one asked for, or the nearest that exists. */
const page = computed(() => {
  const asked = props.param ? Number(route.query[props.param]) : local.value
  return Math.min(Math.max(1, Math.trunc(asked) || 1), pages.value)
})
const first = computed(() => (page.value - 1) * props.size)
const shown = computed(() =>
  showAll.value ? props.rows : props.rows.slice(first.value, first.value + props.size),
)

const pageLink = (to: number) => ({
  query: { ...route.query, [props.param!]: to > 1 ? String(to) : undefined },
  hash: props.hash,
})
</script>

<template>
  <div class="space-y-2">
    <slot :rows="shown" />
    <div v-if="rows.length > size" class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <UPagination
        v-if="!showAll"
        :page="page"
        :to="param ? pageLink : undefined"
        :total="rows.length"
        :items-per-page="size"
        :sibling-count="1"
        show-edges
        size="sm"
        :aria-label="label"
        :ui="{ first: 'hidden', last: 'hidden' }"
        @update:page="(to: number) => (local = to)"
      />
      <span v-if="!showAll" class="text-xs text-muted" aria-live="polite">
        {{ grouped(first + 1) }}–{{ grouped(Math.min(first + size, rows.length)) }} of
        {{ grouped(rows.length) }}
      </span>
      <UButton
        v-if="param"
        variant="link"
        color="neutral"
        size="sm"
        class="px-0 text-muted"
        :label="showAll ? `Show ${size} a page` : `Show all ${grouped(rows.length)}`"
        @click="showAll = !showAll"
      />
    </div>
  </div>
</template>
