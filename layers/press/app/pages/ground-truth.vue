<script setup lang="ts">
definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Ground truth',
    summary:
      'A scorecard of figures checked against the SEC filing that printed them later: what listed companies guided on their earnings calls, press reports of an AI lab’s revenue and of deal sizes, and capex guidance from earnings releases. Also how often our alerts came before the press.',
  },
})

const { data, error } = await useFetch<GroundTruthData>('/api/ground-truth')

useSeo({
  title: 'Ground truth: press reports and capex guidance against SEC filings',
  description:
    'Press reports of an AI lab’s revenue and deal sizes, and hyperscaler capex guidance, each checked against the SEC filing that printed the figure later.',
  dateModified: data.value?.as_of,
})
</script>

<template>
  <TerminalPage
    title="Ground truth"
    lede="When the press or a company states a figure, how often the SEC filing that prints it later agrees."
    :as-of="data?.as_of"
    :error="Boolean(error)"
    error-title="Ground truth didn’t load"
    error-body="Try reloading in a minute."
  >
    <TerminalGroundTruth v-if="data" :truth="data" />
  </TerminalPage>
</template>
