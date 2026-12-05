<script setup lang="ts">
// A timestamp in the reader's chosen form, with the stored value on hover.

withDefaults(defineProps<{ at: string; format?: 'absolute' | 'relative' | 'day' | 'date' }>(), {
  format: 'absolute',
})

const stamps = useStamps()
</script>

<template>
  <time :datetime="at" :title="at">{{ stamps[format](at) }}</time>
</template>
