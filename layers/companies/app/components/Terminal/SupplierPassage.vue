<script setup lang="ts">
// One quoted passage from a supplier's filing: who it names, the quote, and
// any term the same document defines for it.

defineProps<{
  passage: {
    unnamed: boolean
    relation: string
    counterparty: string
    quote: string
    alias: { term: string; quote: string } | null
  }
}>()
</script>

<template>
  <div>
    <p class="text-default">
      <template v-if="passage.unnamed">Unnamed customer, “{{ passage.counterparty }}”</template>
      <template v-else>{{ passage.relation }} {{ passage.counterparty }}</template>
    </p>
    <p class="mt-1 text-muted">“{{ passage.quote }}”</p>
    <p v-if="passage.alias" class="mt-1 text-muted">
      The same document defines “{{ passage.alias.term }}”: “{{ passage.alias.quote }}”
    </p>
  </div>
</template>
