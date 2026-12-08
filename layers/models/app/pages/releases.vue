<script setup lang="ts">
// The model-release timeline: every model first listed on an audited page
// after that page's baseline, newest first, one row per model with its tiers
// folded under it and its Epoch score joined on. A baseline is a watcher's
// first sight of a page, not a lab's announcement, so its rows are left out.
// Below it, the closed and open frontier lines the scores are read against.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Releases',
    summary:
      'Every model first listed on the pricing pages of OpenAI, Anthropic, Google, xAI, Meta, Mistral, DeepSeek, Alibaba, or Moonshot AI since tracking began, newest first, one row per model with its price when first seen, its other price tiers, its Epoch Capabilities Index score and where that sat against the closed frontier on its release day, and its source URL.',
  },
})

const [{ data: releases, error }, { data: capability }] = await Promise.all([
  useFetch<ReleasesData>('/api/releases'),
  useFetch<CapabilityData>('/api/capability'),
])

useSeo({
  title: 'New AI model releases and launch prices',
  description:
    'New model SKUs from the frontier labs’ own pricing pages with launch prices, and each model’s capability against the closed frontier at release.',
  dateModified: releases.value?.as_of,
})

const stamps = useStamps()

const MODELS_SHOWN = 20
const models = computed(() =>
  releases.value
    ? releaseModels(releases.value.rows, capability.value?.rows ?? [], stamps.date)
    : [],
)

const score = (v: number) => grouped(v)
const frontierSeries = computed(() =>
  capability.value
    ? [
        { id: 'closed', label: 'Closed', values: capability.value.series.map((p) => p.closed) },
        { id: 'open', label: 'Open', values: capability.value.series.map((p) => p.open) },
      ]
    : [],
)
</script>

<template>
  <TerminalPage
    title="Releases"
    lede="Each new model on a lab’s price list, with its price and its Epoch Capabilities Index score at release."
    :as-of="releases?.as_of"
    :error="Boolean(error)"
    error-title="Releases didn’t load"
    error-body="Try reloading in a minute."
  >
    <template v-if="releases">
      <TerminalGap
        v-if="models.length === 0"
        title="No new models since tracking began."
        :reason="
          releases.log_from
            ? `We’ve tracked these pages since ${stamps.absolute(releases.log_from)}. Our first check recorded what was already listed, and nothing new has appeared since.`
            : 'We haven’t checked any pricing page yet. The first check records what’s already listed. Later checks record new listings.'
        "
        :action="{ label: 'See the full catalog', to: '/prices' }"
      />
      <TerminalPanel
        v-else
        id="listings"
        title="New models"
        :note="`${models.length} models${releases.log_from ? ` first listed since ${stamps.date(releases.log_from)}` : ''}, newest first.`"
        :more="{ label: 'How we date a release', to: '/data#method-releases' }"
        flush
      >
        <TerminalReleaseModels
          :models="models.slice(0, MODELS_SHOWN)"
          caption="Each model newly listed on a lab’s price list, newest first, with its price and Epoch score at release"
          flow
        />
        <div v-if="models.length > MODELS_SHOWN" class="border-t border-default px-3">
          <TerminalExpand
            :show="`Show ${models.length - MODELS_SHOWN} earlier models`"
            hide="Hide the earlier models"
          >
            <TerminalReleaseModels
              :models="models.slice(MODELS_SHOWN)"
              caption="Earlier models newly listed on a lab’s price list, newest first"
              flow
            />
          </TerminalExpand>
        </div>
      </TerminalPanel>
    </template>

    <TerminalPanel
      v-if="capability"
      id="capability"
      title="Best score to date, closed and open models"
      :note="
        capability.coverage
          ? `Epoch Capabilities Index, ${capability.coverage.models} models released ${stamps.date(capability.coverage.from)} to ${stamps.date(capability.coverage.to)}.`
          : undefined
      "
      :flush="capability.rows.length > 0"
    >
      <template #meta>
        <TerminalRangePicker />
      </template>
      <template v-if="capability.rows.length">
        <div class="px-3 pt-3">
          <TerminalLineChart
            :x="capability.series.map((p) => p.date)"
            :series="frontierSeries"
            step
            :format="score"
            :x-label="stamps.date"
            title="Best Epoch Capabilities Index score to date, closed-weight and open-weight models, by release date"
            credit="Epoch AI, Epoch Capabilities Index (epoch.ai/data), licensed under CC BY 4.0"
          />
        </div>
        <div class="border-t border-default px-3">
          <TerminalExpand
            :show="`Every lab model Epoch scores (${capability.rows.length})`"
            hide="Hide the scored models"
          >
            <TerminalCapabilityTable
              :rows="capability.rows"
              caption="Each lab model’s Epoch Capabilities Index score against the closed frontier on its release day, newest first"
              flow
            />
          </TerminalExpand>
        </div>
      </template>
      <TerminalGap v-else title="No Epoch Capabilities Index file read yet." />
      <template #foot>
        <TerminalSources :sources="capability.source ? [capability.source] : []">
          <span>CC BY 4.0, Epoch AI</span>
        </TerminalSources>
      </template>
    </TerminalPanel>
  </TerminalPage>
</template>
