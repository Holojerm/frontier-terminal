<script setup lang="ts">
import { type ThesisCardView } from '../../../shared/utils/thesis-format'

const props = defineProps<{ thesis: ThesisCardView }>()

const counts = computed(() => statusCounts(props.thesis.claims))
</script>

<template>
  <TerminalCard :id="`thesis-${thesis.id}`" :level="2">
    <template #title>
      <NuxtLink
        :to="thesisPath(thesis.id)"
        class="py-1.5 text-base hover:underline hover:underline-offset-2"
        >{{ thesis.title }}</NuxtLink
      >
      <span v-if="thesis.ticker" class="ml-2 font-mono text-muted">{{ thesis.ticker }}</span>
    </template>
    <template #meta>
      {{ thesis.claims.length }} {{ thesis.claims.length === 1 ? 'claim' : 'claims' }}
    </template>

    <p class="max-w-2xl text-sm text-default">{{ thesis.statement }}</p>

    <ThesisMeta :thesis="thesis" />

    <ul class="flex flex-wrap gap-2" aria-label="Claims by status">
      <li v-for="c in counts" :key="c.status">
        <ThesisStatusBadge :status="c.status" :count="c.n" size="sm" />
      </li>
    </ul>

    <p v-if="thesis.data.length" class="flex flex-wrap gap-x-4 text-sm">
      <span class="py-1.5 text-muted">Built on:</span>
      <NuxtLink
        v-for="l in thesis.data"
        :key="l.to"
        :to="l.to"
        class="py-1.5 text-default underline underline-offset-2 hover:text-highlighted"
        >{{ l.label }}</NuxtLink
      >
    </p>

    <UButton
      :to="thesisPath(thesis.id)"
      color="neutral"
      variant="outline"
      size="sm"
      trailing-icon="i-lucide-arrow-right"
      :aria-label="`Read the thesis: ${thesis.title}`"
    >
      Read the thesis
    </UButton>
  </TerminalCard>
</template>
