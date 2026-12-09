<script setup lang="ts">
// The in/out price pair, $ per million tokens, as every surface prints it. A side the page
// lists no price for is left out (an embedding model has no output price). A SKU with
// neither states its gap instead (skuPriceGap): the caller checks before drawing this.

defineProps<{ input: number | null; output: number | null }>()
</script>

<template>
  <span class="whitespace-nowrap font-mono">
    <template v-if="input !== null">
      <span class="text-highlighted">{{ money(input) }}</span>
      <span class="text-xs text-muted"> in </span>
    </template>
    <template v-if="output !== null">
      <span class="text-default">{{ money(output) }}</span>
      <span class="text-xs text-muted"> out</span>
    </template>
  </span>
</template>
