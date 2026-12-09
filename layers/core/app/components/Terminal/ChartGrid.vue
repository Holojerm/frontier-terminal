<script setup lang="ts" generic="T">
// Small multiples in a grid (DESIGN.md › Terminal primitives): one chart per item, each on
// its own axis. From `sm` every chart shows, two and three to a row. On a phone the grid is
// one column and a dozen charts are three screens of the length budget, so the first
// `phone` show and one control opens the rest. Every chart is server-rendered and stays in
// the document, so the chart tools and a crawler reach it either way.

const props = withDefaults(
  defineProps<{
    items: T[]
    itemKey: (item: T) => string
    /** How many show on a phone before the fold. */
    phone?: number
    /** What one item is, for the control: "Show 10 more packages". */
    noun?: string
  }>(),
  { phone: 3, noun: 'chart' },
)

defineSlots<{ default: (p: { item: T }) => unknown }>()

const open = ref(false)
const more = computed(() => Math.max(0, props.items.length - props.phone))
</script>

<template>
  <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
    <div
      v-for="(item, i) in items"
      :key="itemKey(item)"
      class="min-w-0"
      :class="i >= phone && !open ? 'max-sm:hidden' : undefined"
    >
      <slot :item="item" />
    </div>
    <UButton
      v-if="more"
      variant="link"
      color="neutral"
      size="sm"
      trailing-icon="i-lucide-chevron-down"
      class="justify-self-start px-0 text-muted sm:hidden"
      :aria-expanded="open"
      @click="open = !open"
    >
      {{
        open ? `Show the first ${phone} only` : `Show ${more} more ${noun}${more === 1 ? '' : 's'}`
      }}
    </UButton>
  </div>
</template>
