<script setup lang="ts">
// The signals page, answer first: the result that holds, the counts against
// both bars, the closest series and the forward calls on one screen, then the
// registered waves (each a row that opens onto its cells), every series, and
// every forward call. Method detail is on /data and in the API's `method`.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Signal tests',
    summary:
      'Every series we track (package downloads, the Ramp AI Index, OpenRouter share, GPU prices, probe strain, open roles at the labs and the listed companies, launches, price cuts, filed revenue, call guidance against filings, Taiwan monthly revenue, Korea chip exports, grid load) tested against the stocks it should lead: correlation with forward returns less SPY at 1, 5, 20 and 60 trading days, and event studies, with the newest third held out. Also dated forward calls, scored when the filing prints. Research, not investment advice.',
  },
})

const { data, error } = await useFetch<SignalsData>('/api/signals')

useSeo({
  title: 'Signal tests: AI lab data tested against the stocks it should lead',
  description:
    'Each Frontier Terminal series tested against forward returns of the listed companies tied to it, with a held-out sample and forward calls.',
  dateModified: data.value?.as_of,
})

const stamps = useStamps()

const callsNote = computed(() => {
  const calls = data.value?.forward_calls ?? []
  const settled = calls.filter((c) => c.actual).length
  return `${calls.length} calls, ${settled} settled. Each is scored when the filing for its period prints.`
})

const seriesNote = computed(() => {
  const d = data.value
  if (!d) return ''
  const parts = [`${d.series.length} series against every ticker and horizon`]
  if (d.prices_through) parts.push(`closes through ${stamps.day(d.prices_through)}`)
  return `${parts.join(', ')}.`
})
</script>

<template>
  <TerminalPage
    title="Signal tests"
    lede="Does any of this data lead the stocks tied to the labs? Every series tested against forward returns, with the newest third held out."
    :as-of="data?.as_of"
    :error="Boolean(error)"
    error-title="Signals didn’t load"
    error-body="Try reloading in a minute."
  >
    <template v-if="data">
      <TerminalGap
        v-if="!data.run"
        title="No run yet."
        reason="The scorecard is computed once a day after the US close."
      />
      <TerminalPanel
        id="summary"
        title="What holds"
        note="A cell holds when its held-out p clears the bar with the sign predicted, and the same sign in sample."
        :more="{ label: 'How we test it', to: '/data#method-signals' }"
      >
        <TerminalSignalSummary :data="data" />
        <template #foot>
          <p>{{ data.credit }} Research, not investment advice.</p>
        </template>
      </TerminalPanel>
      <TerminalPanel
        v-if="data.families.length"
        id="waves"
        title="Registered waves"
        note="Each wave’s cells were written down before they were run."
        flush
      >
        <TerminalSignalWaves :data="data" />
      </TerminalPanel>
      <TerminalPanel
        id="scorecard"
        title="Every series"
        :note="seriesNote"
        :more="{ label: 'Download', to: '/data#signal_results' }"
        flush
      >
        <TerminalSignalScorecard :data="data" />
      </TerminalPanel>
      <TerminalPanel
        id="forward-calls"
        title="Forward calls"
        :note="callsNote"
        :more="{ label: 'Download', to: '/data#forward_calls' }"
      >
        <TerminalForwardScoreboard :scoreboard="data.forward_scoreboard" />
        <TerminalForwardCalls :calls="data.forward_calls" />
      </TerminalPanel>
    </template>
  </TerminalPage>
</template>
