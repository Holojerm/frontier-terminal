<script setup lang="ts">
// One dataset on the front page: its nav name as a visible link, then the figures it
// leads with. A request that failed says so rather than showing nothing.

import type { FundamentalFigure } from '../../utils/home-fundamentals'

const props = defineProps<{
  link: SiteLink
  figures: (FundamentalFigure | null | undefined)[]
}>()

const id = computed(() => `dataset-${props.link.to.slice(1)}`)
</script>

<template>
  <TerminalCard :id="id">
    <template #title>
      <NuxtLink
        :to="link.to"
        class="inline-flex min-h-6 items-center gap-1 underline decoration-1 underline-offset-2 hover:text-primary"
      >
        {{ link.label }}
        <UIcon name="i-lucide-arrow-right" class="size-3.5" aria-hidden="true" />
      </NuxtLink>
    </template>
    <dl v-if="figures.every(Boolean)" class="space-y-3">
      <TerminalFigure
        v-for="figure in figures as FundamentalFigure[]"
        :key="figure.label"
        :label="figure.label"
        :value="figure.value"
        :delta="figure.delta"
        :spark="figure.spark"
        :sub="figure.sub"
        :source="figure.source"
        :sources="figure.sources"
        :gap="figure.gap"
        brief
      />
    </dl>
    <TerminalGap v-else inline :title="EMPTY.notReadable" reason="The figure didn’t load." />
  </TerminalCard>
</template>
