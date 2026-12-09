<script setup lang="ts">
// Implied spend share: demand-share tokens joined to each vendor's list prices, as a range
// per lab (all tokens at input price to all at output price) beside the token share, with
// the join's coverage per row and unpriced labs named rather than shown at zero.
// Third-party channel, list price: /data#method-rankings says so.

import type { SpendData } from '../../../shared/types/spend'

const watchlist = useWatchlist()

const figures = useFigures()

const props = defineProps<{
  spend: SpendData
  /** On the landing page: the rows only, no per-model join or coverage column. */
  compact?: boolean
}>()

// Dollars are ordered by construction (input ≤ output price); a share is not (a lab with
// cheap output can hold a larger slice at the input bound), so both ends are sorted.
const range = (a: number, b: number, f: (n: number) => string) => {
  const [low, high] = a <= b ? [a, b] : [b, a]
  return f(low) === f(high) ? f(low) : `${f(low)}–${f(high)}`
}

// The bars' scale: the widest share among the labs that have one.
const widest = computed(() =>
  Math.max(
    0,
    ...props.spend.providers.flatMap((p) => (p.share_high === null ? [] : [p.share_high])),
  ),
)

const priced = (p: SpendProviderView) => p.priced_tokens > 0

/** Why a lab has no dollar share: out of OpenRouter's list, an unreadable price page, or no price. */
const gap = (p: SpendProviderView) => spendGap(p, props.spend.excluded)

// A lab below OpenRouter's cut has no tokens, so none of its four figures: one gap for the row.
const belowCutRow = (p: SpendProviderView) => p.tokens === 0

/** A matched SKU's two prices: the vendor may list one side only. */
const side = (m: SpendModel, which: 'input' | 'output'): Measured<number> => {
  const v = which === 'input' ? m.input_per_mtok : m.output_per_mtok
  return measured(v === null ? priceSideGap(which, m.model_permaslug) : null, () => v!)
}

// Below this much of a lab's tokens priced, its dollar share undercounts it: say so beside it.
const FULLY_PRICED = 0.9
const partly = (p: SpendProviderView) =>
  priced(p) && p.coverage !== null && p.coverage < FULLY_PRICED

const columns = computed<TableColumn[]>(() => [
  { key: 'display', label: 'Lab' },
  { key: 'share', label: 'Spend share' },
  // On a phone the figures under the bar share lines, each behind its label.
  { key: 'dollars', label: 'Implied $', numeric: true, stack: 'labelled' },
  { key: 'tokens', label: 'Token share', numeric: true, class: 'text-muted', stack: 'labelled' },
  ...(props.compact
    ? []
    : [
        {
          key: 'coverage',
          label: 'Priced',
          numeric: true,
          class: 'text-muted',
          stack: 'labelled' as const,
        },
      ]),
])

const JOIN_COLUMNS: TableColumn[] = [
  { key: 'model_permaslug', label: 'OpenRouter model', class: 'font-mono' },
  { key: 'tokens', label: 'Tokens', numeric: true },
  { key: 'sku', label: 'Catalog SKU' },
  { key: 'prices', label: 'In / out $/Mtok', numeric: true },
  { key: 'implied', label: 'Implied $', numeric: true },
]

const joined = computed(() =>
  watchlist.first(
    props.spend.providers.filter((p) => p.models.length),
    (p) => p.provider,
  ),
)

const stamps = useStamps()
</script>

<template>
  <div class="space-y-3">
    <TerminalGap
      v-if="spend.status === 'not_configured'"
      title="Not configured."
      reason="This needs the OpenRouter rankings, which need NUXT_OPENROUTER_API_KEY. We don’t fetch them without one."
    />
    <TerminalGap
      v-else-if="spend.status === 'no_rows'"
      title="No rankings data yet."
      reason="We haven’t fetched the rankings successfully yet."
    />

    <template v-else>
      <p v-if="spend.window" class="text-xs text-muted">
        {{ stamps.day(spend.window.from) }} → {{ stamps.day(spend.window.to) }} · estimated at list
        prices
      </p>

      <TerminalTable
        caption="Each lab’s implied spend through OpenRouter as a range and as a share of the priced labs’ total. Also its share of every tracked lab’s tokens and how much of it we could price."
        :columns="columns"
        :rows="watchlist.first(spend.providers, (p) => p.provider)"
        :row-key="(p) => p.provider"
        :gap="belowCutRow"
        :edge="false"
        stack
      >
        <template #cell-display="{ row: p }">
          <span class="text-default">{{ p.display }}</span>
        </template>
        <template #cell-share="{ row: p }">
          <!-- The Priced column says how much is priced; only the compact rows, which drop it,
               say so here. Repeated, it pushed the columns past a half-width panel. -->
          <span
            v-if="priced(p) && p.share_low !== null && p.share_high !== null"
            class="flex items-center gap-2"
          >
            <span class="w-16 shrink-0"><TerminalBar :value="p.share_high" :max="widest" /></span>
            <span class="whitespace-nowrap font-mono text-highlighted">
              {{ range(p.share_low, p.share_high, sharePct) }}
            </span>
            <span v-if="compact && partly(p)" class="whitespace-nowrap text-xs text-muted"
              >{{ sharePct(p.coverage!) }} priced</span
            >
          </span>
          <TerminalGap v-else-if="gap(p)" inline v-bind="gap(p)!" />
          <span v-else data-empty />
        </template>
        <template #cell-dollars="{ row: p }">
          <!-- The share beside it states why there is no estimate: once per row. -->
          <span v-if="gap(p)" data-empty />
          <template v-else>{{ range(p.spend_low, p.spend_high, figures.usd) }}</template>
        </template>
        <template #cell-tokens="{ row: p }">
          <!-- A gap row (no tokens) draws neither cell; a lab with tokens has both figures. -->
          {{ sharePct(p.token_share!) }} · {{ figures.tokens(p.tokens) }}
        </template>
        <template #cell-coverage="{ row: p }">{{ sharePct(p.coverage!) }}</template>
        <template #gap="{ row: p }">
          <TerminalGap v-if="gap(p)" inline v-bind="gap(p)!" />
        </template>
      </TerminalTable>

      <!-- The two shares have different universes; say which, or a reader divides one by the other. -->
      <p class="text-xs text-muted">
        Spend share is of the labs we could price. Token share is of the nine labs’ tokens, so it
        runs higher than the 7-day share, which counts every OpenRouter token.
      </p>

      <p
        v-if="spend.excluded.length"
        class="flex flex-wrap items-center gap-x-1 text-xs text-muted"
      >
        Not priced:
        {{ spend.excluded.map((e) => e.display).join(', ') }}
        <TerminalCaveatMark
          name="Why some labs are left out of the dollar share"
          :text="spend.excluded.map((e) => `${e.display}: ${e.reason}.`).join(' ')"
        />
      </p>

      <p class="text-xs text-muted">
        {{ figures.tokens(spend.totals.other_tokens) }} of
        {{ figures.tokens(spend.totals.tokens) }} tokens went to models outside the labs we track.
      </p>

      <TerminalExpand
        v-if="!compact && joined.length"
        show="Show the per-model breakdown"
        hide="Hide the per-model breakdown"
      >
        <div class="space-y-4">
          <div v-for="p in joined" :key="p.provider" class="space-y-1">
            <h3 class="text-sm text-highlighted">{{ p.display }}</h3>
            <TerminalTable
              :caption="`${p.display} ranked models matched to catalog SKUs`"
              :columns="JOIN_COLUMNS"
              :rows="p.models"
              :row-key="(m) => m.model_permaslug"
              :gap="(m) => m.reason !== null"
              :gap-columns="['sku', 'prices', 'implied']"
              nested
              stack
            >
              <template #cell-tokens="{ row: m }">{{ figures.tokens(m.tokens) }}</template>
              <template #cell-sku="{ row: m }">
                <NuxtLink
                  v-if="m.matched_key"
                  :to="`/prices/${encodeURIComponent(m.matched_key)}`"
                  class="font-mono underline underline-offset-2 hover:text-highlighted"
                  >{{ m.matched_key }}</NuxtLink
                >
              </template>
              <template #cell-prices="{ row: m }">
                <TerminalMeasured :of="side(m, 'input')" /> /
                <TerminalMeasured :of="side(m, 'output')" />
              </template>
              <template #cell-implied="{ row: m }">
                <template v-if="m.spend_low !== null && m.spend_high !== null">{{
                  range(m.spend_low, m.spend_high, figures.usd)
                }}</template>
                <template v-else-if="m.spend_low !== null || m.spend_high !== null"
                  >{{ m.spend_low === null ? 'up to' : 'from' }}
                  {{ figures.usd((m.spend_low ?? m.spend_high)!) }}</template
                >
                <span v-else data-empty />
              </template>
              <template #gap="{ row: m }">
                <TerminalGap inline v-bind="spendModelGap(m, p.provider)!" />
              </template>
            </TerminalTable>
          </div>
        </div>
      </TerminalExpand>
    </template>

    <!-- Citation, provenance and the method link ship in every state. -->
    <TerminalSources
      :sources="[
        ...(spend.rankings.provenance
          ? [{ label: spend.rankings.source.label, ...spend.rankings.provenance }]
          : []),
        ...spend.price_sources,
      ]"
    >
      <a
        v-if="spend.rankings.meta.citation"
        href="https://openrouter.ai/rankings"
        target="_blank"
        rel="noopener noreferrer"
        class="leading-6 underline underline-offset-2 hover:text-default"
        :title="spend.rankings.meta.citation"
        >CC BY 4.0</a
      >
      <NuxtLink
        :to="methodPath('rankings')"
        class="leading-6 underline underline-offset-2 hover:text-default"
        >Method</NuxtLink
      >
    </TerminalSources>
  </div>
</template>
