<script setup lang="ts">
definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Hyperscalers',
    summary:
      'Quarterly capex and remaining performance obligations for Microsoft, Alphabet, Amazon, Meta, and Oracle since 2020. Also every figure Microsoft tags on OpenAI and Amazon on Anthropic. All are read from each filing’s XBRL, with the filing linked. The filer’s numbers, never the lab’s.',
  },
})

const { data, error } = await useFetch<ExposureData>('/api/exposure')

const site = useSiteContext()

useSeo({
  title: 'Hyperscalers: capex, backlog, and AI lab stakes',
  description:
    'Quarterly capex and backlog for five hyperscalers since 2020, and what Microsoft and Amazon report about OpenAI and Anthropic, from SEC filings.',
  dateModified: data.value?.as_of,
  schema: [
    datasetSchema(site, {
      url: usePageUrl(),
      name: 'Hyperscaler capex, backlog, and AI lab stakes from SEC filings',
      description:
        'Quarterly capex and remaining performance obligations for five hyperscalers since 2020, and the figures Microsoft and Amazon tag on OpenAI and Anthropic, each value with the filing it came from.',
      dateModified: data.value?.as_of,
      variableMeasured: ['value', 'start', 'end', 'accession_no', 'filed'],
      distribution: exportDistribution(site, 'exposure_quarters', { fullHistory: true }),
    }),
  ],
})

const ORDER = EXPOSURE_ORDER

/** The series of one group, one entry per chart, in filer order. */
function charts(group: ExposureGroup): { id: string; series: ExposureSeries[] }[] {
  const out = new Map<string, ExposureSeries[]>()
  for (const s of data.value?.series ?? []) {
    if (s.group !== group) continue
    out.set(s.chart, [...(out.get(s.chart) ?? []), s])
  }
  return [...out.entries()]
    .map(([id, series]) => ({ id, series }))
    .sort((a, b) => ORDER.indexOf(a.series[0]!.ticker) - ORDER.indexOf(b.series[0]!.ticker))
}

const capex = computed(() => charts('capex'))
const rpo = computed(() => charts('rpo'))

// Capex cards share one y-axis top, so a $50B axis beside a $100B one doesn't
// read as equal spend. Backlog keeps its own: Oracle's would flatten the rest.
const capexMax = computed(() =>
  Math.max(
    0,
    ...capex.value.flatMap((c) =>
      c.series.flatMap((s) =>
        s.points.filter((p) => p.months === null || p.months === 3).map((p) => p.value),
      ),
    ),
  ),
)

const OPENAI_CHART = 'us-gaap:NonoperatingIncomeExpense'
const openai = computed(() => (data.value?.series ?? []).filter((s) => s.group === 'openai'))
const openaiChart = computed(() => openai.value.filter((s) => s.concept === OPENAI_CHART))
const openaiFacts = computed(() => openai.value.filter((s) => s.concept !== OPENAI_CHART))
const anthropic = computed(() => (data.value?.series ?? []).filter((s) => s.group === 'anthropic'))
const gaps = (group: ExposureGroup) => (data.value?.gaps ?? []).filter((g) => g.group === group)

// Two questions, a tab each: what the hyperscalers spend and have sold forward, and what
// Microsoft and Amazon report about the two labs they hold stakes in.
const TABS = [
  { value: 'spend', label: 'Capex and backlog' },
  { value: 'labs', label: 'On OpenAI and Anthropic' },
]

const titleOf = (series: ExposureSeries[]) => {
  const s = series[0]!
  return s.group === 'capex' ? `${s.filer} capex` : `${s.filer} backlog`
}
</script>

<template>
  <TerminalPage
    range
    title="Hyperscalers"
    lede="What the hyperscalers spend and have sold forward, and what Microsoft and Amazon report about OpenAI and Anthropic."
    :as-of="data?.as_of"
    method="exposure"
    :error="Boolean(error)"
    error-title="Exposure didn’t load"
    error-body="Try reloading in a minute."
  >
    <TerminalTabs v-if="data" :tabs="TABS">
      <template #spend>
        <TerminalPanel
          id="summary"
          title="Newest quarter"
          note="Capex is cash spent on property and equipment. Backlog is contracted revenue not yet recognized."
        >
          <TerminalExposureSummary :series="data.series" :order="ORDER" />
          <template #foot>
            <TerminalSources>
              <span>Source: each company’s 10-Q and 10-K on SEC EDGAR.</span>
            </TerminalSources>
          </template>
        </TerminalPanel>

        <TerminalPanel id="capex" title="Capex per quarter">
          <div class="grid gap-3 lg:grid-cols-2">
            <TerminalExposureCard
              v-for="c in capex"
              :id="`chart-${c.id}`"
              :key="c.id"
              :title="titleOf(c.series)"
              :series="c.series"
              :y-max="capexMax"
            />
          </div>
        </TerminalPanel>

        <TerminalPanel
          id="backlog"
          title="Backlog"
          note="Remaining performance obligations at each quarter end, and the cloud figure where the filer tags one."
        >
          <div class="grid gap-3 lg:grid-cols-2">
            <TerminalExposureCard
              v-for="c in rpo"
              :id="`chart-${c.id}`"
              :key="c.id"
              :title="titleOf(c.series)"
              :series="c.series"
            />
          </div>
          <TerminalGap v-for="g in gaps('rpo')" :key="g.id" :title="g.title" :reason="g.reason" />
        </TerminalPanel>
      </template>

      <template #labs>
        <TerminalPanel
          id="openai"
          title="Microsoft on OpenAI"
          note="Microsoft’s numbers. They aren’t OpenAI’s results."
        >
          <TerminalExposureCard
            v-if="openaiChart.length"
            id="chart-msft-openai"
            title="Gain or loss Microsoft recognized on OpenAI"
            :series="openaiChart"
          />
          <TerminalExposureFacts
            v-if="openaiFacts.length"
            id="facts-msft-openai"
            title="Microsoft’s other OpenAI figures"
            :series="openaiFacts"
          />
          <TerminalGap
            v-if="!openai.length"
            title="Nothing read yet"
            reason="We read Microsoft’s filings every 30 minutes. The figures show up after the next read."
          />
        </TerminalPanel>

        <TerminalPanel
          id="anthropic"
          title="Amazon on Anthropic"
          note="Amazon’s numbers. They aren’t Anthropic’s valuation."
        >
          <TerminalExposureFacts
            v-if="anthropic.length"
            id="facts-amzn-anthropic"
            title="Amazon’s Anthropic figures"
            :series="anthropic"
          />
          <TerminalGap
            v-for="g in gaps('anthropic')"
            :key="g.id"
            :title="g.title"
            :reason="g.reason"
          />
        </TerminalPanel>
      </template>
    </TerminalTabs>

    <p class="text-sm">
      <NuxtLink
        to="/export/exposure_quarters.csv"
        external
        data-format="CSV"
        class="text-primary underline underline-offset-2"
        >Download the quarters (CSV)</NuxtLink
      >
      ·
      <NuxtLink to="/credit" class="text-primary underline underline-offset-2"
        >What the same companies pay to borrow</NuxtLink
      >
      ·
      <NuxtLink to="/dependencies#listed" class="text-primary underline underline-offset-2"
        >Every ticker tied to the labs</NuxtLink
      >
    </p>
  </TerminalPage>
</template>
