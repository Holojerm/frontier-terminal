<script setup lang="ts">
// The model-release timeline: every SKU first listed on an audited page
// after that page's baseline, newest first. A baseline is a watcher's
// first sight of a page, not a lab's announcement, so its rows are
// excluded and the count of them is stated. Below it, each lab model's
// score on Epoch's Capabilities Index against the closed frontier on its
// release day.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.8',
    title: 'Releases',
    summary:
      'Every model SKU first listed on the pricing pages of OpenAI, Anthropic, Google, xAI, Meta, Mistral, DeepSeek, Alibaba, or Moonshot AI since tracking began, newest first, with the price printed beside it and its source URL. Then each lab model’s Epoch Capabilities Index score and how far it sat from the closed frontier on its release day.',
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

const CAPABILITY_SHOWN = 25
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
    range
    title="Releases"
    lede="SKUs newly listed on a vendor’s pricing page, with the price shown beside them that day."
    :as-of="releases?.as_of"
    :error="Boolean(error)"
    error-title="Releases didn’t load"
    error-body="Try reloading in a minute."
  >
    <template v-if="releases">
      <TerminalGap
        v-if="releases.rows.length === 0"
        title="No new SKUs since tracking began."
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
        title="Listings"
        :note="`${releases.rows.length} listing${releases.rows.length === 1 ? '' : 's'}${releases.log_from ? ` since ${stamps.absolute(releases.log_from)}` : ''}, newest first.`"
        flush
      >
        <TerminalReleaseList :rows="releases.rows" flow />
        <template v-if="releases.excluded_baseline" #foot>
          We leave out {{ releases.excluded_baseline }} SKUs that were already listed when we first
          checked their page.
        </template>
      </TerminalPanel>
    </template>

    <TerminalPanel
      v-if="capability"
      id="capability"
      title="Capability at release"
      :note="
        capability.coverage
          ? `Epoch Capabilities Index, ${capability.coverage.models} models released ${stamps.date(capability.coverage.from)} to ${stamps.date(capability.coverage.to)}. Each lab model against the best closed model before it.`
          : undefined
      "
      :flush="capability.rows.length > 0"
    >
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
        <TerminalCapabilityTable
          :rows="capability.rows.slice(0, CAPABILITY_SHOWN)"
          caption="Each lab model’s Epoch Capabilities Index score against the closed frontier on its release day, newest first"
          flow
        />
        <div v-if="capability.rows.length > CAPABILITY_SHOWN" class="border-t border-default px-3">
          <TerminalExpand
            :show="`Show ${capability.rows.length - CAPABILITY_SHOWN} earlier models`"
            hide="Hide the earlier models"
          >
            <TerminalCapabilityTable
              :rows="capability.rows.slice(CAPABILITY_SHOWN)"
              caption="Earlier lab models on the Epoch Capabilities Index, newest first"
              flow
            />
          </TerminalExpand>
        </div>
      </template>
      <TerminalGap v-else title="No Epoch Capabilities Index file read yet." />
      <template #foot>
        <TerminalSources
          :sources="capability.source ? [capability.source] : []"
          :caveats="[
            { label: 'Method', text: capability.method },
            { label: 'Caveat', text: capability.caveat },
          ]"
        >
          <span>CC BY 4.0, Epoch AI</span>
        </TerminalSources>
      </template>
    </TerminalPanel>
  </TerminalPage>
</template>
