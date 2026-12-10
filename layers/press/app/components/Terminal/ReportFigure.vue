<script setup lang="ts">
// A reported figure linked to the article that reported it, its headline on hover, as a
// filed figure links to its filing. The outlet and time beside it stay their own cell.

defineProps<{ report: { url: string; title: string; outlet: string } }>()
</script>

<template>
  <a
    :href="report.url"
    target="_blank"
    rel="noopener noreferrer"
    :title="`${report.title} (${report.outlet})`"
    class="underline underline-offset-2 hover:text-primary"
    ><slot
  /></a>
</template>
