<script setup lang="ts">
// Copies an alert's permalink: the citable URL, never its internal id. The button's label
// says when it worked, and a polite live region says so to a screen reader too, since a
// label change on a focused button is not always announced.

const props = defineProps<{ url: string }>()

const { copy, copied } = useClipboard({ copiedDuring: 2000, legacy: true })
const failed = ref(false)

async function onCopy() {
  failed.value = false
  try {
    await copy(props.url)
  } catch {
    failed.value = true
  }
}

const status = computed(() =>
  copied.value
    ? 'Link copied'
    : failed.value
      ? 'Couldn’t copy. The link is in the address bar.'
      : '',
)
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <UButton
      variant="link"
      color="neutral"
      size="sm"
      class="min-touch px-0 text-toned hover:text-default"
      :icon="copied ? 'i-lucide-check' : 'i-lucide-link'"
      :label="copied ? 'Link copied' : 'Copy link'"
      @click="onCopy"
    />
    <span role="status" class="sr-only">{{ status }}</span>
    <span v-if="failed" aria-hidden="true" class="text-warning">Couldn’t copy</span>
  </span>
</template>
