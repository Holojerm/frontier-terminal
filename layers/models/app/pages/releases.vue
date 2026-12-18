<script setup lang="ts">
// The model-release timeline: every model first listed on an audited page
// after that page's baseline, newest first, one row per model with its tiers
// folded under it and its Epoch score joined on. A baseline is a watcher's
// first sight of a page, not a lab's announcement, so its rows are left out.
// Below it, the closed and open frontier lines the scores are read against, and what a
// score costs: each scored model at its list price.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Releases',
    summary:
      'Every model first listed on the pricing pages of OpenAI, Anthropic, Google, xAI, Meta, Mistral, DeepSeek, Alibaba, or Moonshot AI since tracking began, newest first. Each row has its price when first seen, its Epoch Capabilities Index score against the closed frontier on its release day, and its source URL.',
  },
})

const [{ data: releases, error }, { data: capability }] = await Promise.all([
  useFetch<ReleasesData>('/api/releases'),
  useFetch<CapabilityData>('/api/capability'),
])

// The price rows the scores join to (price_key), cut to what the cost chart reads: the whole
// catalog is half a megabyte and the page needs about a hundred rows of it.
const priceKeys = new Set(capability.value?.rows.flatMap((r) => r.price_key ?? []))
const { data: prices } = await useFetch('/api/prices', {
  transform: (d: PricesData): CostPrice[] =>
    d.rows
      .filter((r) => priceKeys.has(r.entity_key))
      .map((r) => ({
        entity_key: r.entity_key,
        input_per_mtok: r.input_per_mtok,
        output_per_mtok: r.output_per_mtok,
        removed: r.removed,
        source_url: r.source_url,
        fetched_at: r.fetched_at,
      })),
})

useSeo({
  title: 'Releases: new AI model SKUs and their launch prices',
  description:
    'New model SKUs from the frontier labs’ own pricing pages with launch prices, and each model’s capability against the closed frontier at release.',
  dateModified: releases.value?.as_of,
})

const stamps = useStamps()

const MODELS_SHOWN = 20
const models = computed(() =>
  releases.value
    ? releaseModels(releases.value.rows, capability.value?.rows ?? [], stamps.day)
    : [],
)

const cost = computed(() => costPoints(capability.value?.rows ?? [], prices.value ?? []))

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
        :note="`${models.length} models${releases.log_from ? ` first listed since ${stamps.day(releases.log_from)}` : ''}, newest first.`"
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
          ? `Epoch Capabilities Index, ${capability.coverage.models} models released ${stamps.day(capability.coverage.from)} to ${stamps.day(capability.coverage.to)}.`
          : undefined
      "
      :flush="capability.rows.length > 0"
    >
      <template v-if="capability.rows.length">
        <div class="space-y-2 px-3 pt-3">
          <TerminalRangePicker />
          <TerminalLineChart
            :x="capability.series.map((p) => p.date)"
            :series="frontierSeries"
            step
            :format="score"
            :x-label="stamps.day"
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

    <TerminalPanel
      v-if="capability && cost.length >= COST_MIN_MODELS"
      id="cost"
      title="Best score at each price"
      :note="`${cost.length} models with an Epoch score and a list price.`"
      :more="{ label: 'How a price is matched', to: '/data#method-releases-cost' }"
    >
      <TerminalCapabilityCost
        :points="cost"
        :today="(capability.as_of ?? capability.computed_at).slice(0, 10)"
      />
      <template #foot>
        <TerminalSources :sources="capability.source ? [capability.source] : []">
          <span>CC BY 4.0, Epoch AI</span>
        </TerminalSources>
      </template>
    </TerminalPanel>
  </TerminalPage>
</template>
