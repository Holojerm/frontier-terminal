<script setup lang="ts">
// Epoch AI's owner or user names, each with its confidence tag as a small badge rather
// than the raw "#confident" text.

defineProps<{ names: { name: string; tag: string | null }[] }>()
</script>

<template>
  <span v-if="names.length" class="flex flex-wrap gap-x-2 gap-y-0.5">
    <span v-for="n in names" :key="`${n.name}|${n.tag}`" class="whitespace-nowrap">
      {{ n.name }}
      <span
        v-if="n.tag"
        class="ml-0.5 rounded-sm border border-default px-1 text-xs text-muted"
        :title="`Epoch AI tags this name ${n.tag}`"
        >{{ n.tag }}</span
      >
    </span>
  </span>
  <span v-else class="text-muted">—</span>
</template>
