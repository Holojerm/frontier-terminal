<script setup lang="ts" generic="T">
// A long list a page at a time, in the browser: the slot gets the page's rows.
// For a list inside a panel, where a page in the URL would name the page, not the list.

const props = withDefaults(defineProps<{ rows: T[]; size?: number; label: string }>(), {
  size: 20,
})

const page = ref(1)
watch(
  () => props.rows,
  () => (page.value = 1),
)
const first = computed(() => (page.value - 1) * props.size)
const shown = computed(() => props.rows.slice(first.value, first.value + props.size))
</script>

<template>
  <div class="space-y-2">
    <slot :rows="shown" />
    <div v-if="rows.length > size" class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <UPagination
        v-model:page="page"
        :total="rows.length"
        :items-per-page="size"
        :sibling-count="1"
        show-edges
        size="sm"
        :aria-label="label"
        :ui="{ first: 'hidden', last: 'hidden' }"
      />
      <span class="text-xs text-muted" aria-live="polite">
        {{ grouped(first + 1) }}–{{ grouped(Math.min(first + size, rows.length)) }} of
        {{ grouped(rows.length) }}
      </span>
    </div>
  </div>
</template>
