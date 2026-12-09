<script setup lang="ts">
// The hardware layer: Taiwan's monthly prints and Korea's chip exports
// (layers/compute/shared/utils/prints.ts), then MLPerf speeds round over round. The
// chip and hardware suppliers' filed ties are on /dependencies, beside every other ticker.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Chips & servers',
    summary:
      'The monthly revenue of TSMC and the Taiwan server, networking and power makers as first printed, with each revision, Korea’s chip exports for the first 10 and 20 days and the whole month, Korea’s HS 8542 integrated-circuit exports since 2013 from UN Comtrade, the quoted ties naming who each company builds for, and MLPerf Inference tokens per second per accelerator in each round we hold, each with its source page.',
  },
})

// The suppliers table moved to /dependencies; a fragment never reaches the server.
const route = useRoute()
onMounted(() => {
  if (route.hash === '#suppliers') navigateTo('/dependencies#suppliers', { replace: true })
})

const [{ data: prints, error }, { data: rounds }] = await Promise.all([
  useFetch<PrintsData>('/api/prints'),
  // Only the MLPerf rounds ride in the page payload.
  useFetch('/api/utilization', {
    transform: (d: UtilizationData) => d.benchmark_rounds,
  }),
])

useSeo({
  title: 'Chips & servers: TSMC and Taiwan AI server revenue, Korea chip exports, MLPerf speeds',
  description:
    'Monthly revenue of TSMC and the Taiwan server and component makers as first printed, Korea’s chip exports, and MLPerf Inference speeds round over round.',
  dateModified: prints.value?.as_of,
})
</script>

<template>
  <TerminalPage
    title="Chips & servers"
    lede="What the foundry and the server builders bill each month, and how fast each chip runs the MLPerf benchmarks."
    :as-of="prints?.as_of"
    :error="Boolean(error)"
    error-title="Hardware prints didn’t load"
    error-body="Try reloading in a minute."
  >
    <TerminalPanel
      v-if="prints"
      id="prints"
      title="Hardware prints"
      note="Monthly revenue of the foundry, the server builders and their suppliers in Taiwan, and Korea’s chip exports, as each was first printed."
      :more="{ label: 'Where each figure comes from', to: '/data#method-hardware-prints' }"
    >
      <TerminalHardwarePrints :data="prints" />
    </TerminalPanel>

    <TerminalPanel
      v-if="rounds"
      id="benchmark-rounds"
      title="Benchmark speed, round over round"
      note="MLPerf Inference tokens per second per accelerator."
    >
      <TerminalBenchmarkRounds :rounds="rounds" />
    </TerminalPanel>

    <p class="text-sm">
      The chip and hardware makers whose filings name a lab are in
      <NuxtLink to="/dependencies#suppliers" class="text-primary underline underline-offset-2"
        >Who’s tied to whom</NuxtLink
      >, with every other listed company.
    </p>
  </TerminalPage>
</template>
