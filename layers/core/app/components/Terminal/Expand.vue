<script setup lang="ts">
// The full table behind a reading, one click away and closed by default: the
// daily series under a chart, the per-model join under a share. The content
// stays in the document when open, where find-in-page reaches it.
//
// `phone` folds on a phone only: from `sm` the content is always shown and the
// control is gone. For detail that sits beside its chart on a wide screen and
// would add a screen under it on a narrow one. The content is always in the
// document, so the server renders it either way.

defineProps<{ show: string; hide: string; phone?: boolean }>()

const open = ref(false)
const id = useId()
</script>

<template>
  <div v-if="phone" class="space-y-2">
    <UButton
      variant="link"
      color="neutral"
      size="sm"
      trailing-icon="i-lucide-chevron-down"
      class="px-0 text-muted sm:hidden"
      :aria-expanded="open"
      :aria-controls="id"
      @click="open = !open"
    >
      <span class="text-start">{{ open ? hide : show }}</span>
    </UButton>
    <div :id="id" :class="open ? undefined : 'max-sm:hidden'">
      <slot />
    </div>
  </div>
  <UCollapsible v-else v-model:open="open" class="space-y-2">
    <UButton
      variant="link"
      color="neutral"
      size="sm"
      trailing-icon="i-lucide-chevron-down"
      class="px-0 text-muted"
    >
      <!-- Wraps where the default label truncates: a nowrap label widens the page on a phone. -->
      <span class="text-start">{{ open ? hide : show }}</span>
    </UButton>
    <template #content>
      <slot />
    </template>
  </UCollapsible>
</template>
