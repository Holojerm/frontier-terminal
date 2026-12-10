<script setup lang="ts">
// One field value in a cited change: the value, linked when it names a filing, a lab or a
// department (fieldLink), and an empty mark where the record had no value.

import type { RecordLink } from '../../../shared/utils/record-links'

defineProps<{ value: string | null; link: RecordLink | null }>()
</script>

<template>
  <span v-if="value === null">∅</span>
  <NuxtLink
    v-else-if="link"
    :to="link.to"
    :target="link.external ? '_blank' : undefined"
    :title="link.label"
    class="underline underline-offset-2 hover:text-primary"
    >{{ value }}</NuxtLink
  >
  <template v-else>{{ value }}</template>
</template>
