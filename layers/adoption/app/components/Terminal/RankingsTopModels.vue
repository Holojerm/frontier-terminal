<script setup lang="ts">
// Each lab's most-routed models in the share window. The slug is OpenRouter's
// permaslug verbatim — a variant ranks as its own row there, so it does here. A slug the
// spend join matched to a priced catalog SKU links to that SKU's price history.

import type { ProviderTopModels } from '../../../shared/types/rankings'
import type { SpendData } from '../../../shared/types/spend'

const watchlist = useWatchlist()

const figures = useFigures()

const props = defineProps<{ providers: ProviderTopModels[]; spend?: SpendData | null }>()

const skuOf = computed(
  () =>
    new Map(
      (props.spend?.providers ?? []).flatMap((p) =>
        p.models.flatMap((m) =>
          m.matched_key && !m.reason ? [[m.model_permaslug, m.matched_key] as const] : [],
        ),
      ),
    ),
)

// From `sm` a long slug truncates, with the whole of it in its title. A phone has no
// hover, so there it wraps and the table still fits the card.
const COLUMNS: TableColumn[] = [
  { key: 'model_permaslug', label: 'Model', class: 'max-sm:wrap-anywhere sm:max-w-64 sm:truncate' },
  { key: 'tokens', label: 'Tokens', numeric: true },
  { key: 'share', label: 'Of lab', numeric: true, class: 'text-muted' },
]
</script>

<template>
  <!-- Tiled by the panel's width, not the screen's: the same cards sit in a
       full-width panel on Demand and a narrow one on a lab page. -->
  <div class="@container">
    <div
      class="grid gap-3"
      :class="providers.length > 1 ? '@2xl:grid-cols-2 @5xl:grid-cols-3' : undefined"
    >
      <TerminalCard
        v-for="p in watchlist.first(providers, (p) => p.provider)"
        :id="`top-${p.provider}`"
        :key="p.provider"
        :title="p.display"
        :sources="p.models[0] ? [p.models[0]] : []"
      >
        <TerminalGap
          v-if="p.models.length === 0"
          inline
          :title="BELOW_CUT_GAP.title"
          :reason="BELOW_CUT_GAP.reason"
          :name="`Why ${p.display} has no models this week`"
        />
        <TerminalTable
          v-else
          :caption="`${p.display} most-routed models, tokens and share of the lab’s own total`"
          :columns="COLUMNS"
          :rows="p.models"
          :row-key="(m) => m.model_permaslug"
          nested
        >
          <template #cell-model_permaslug="{ row: m }">
            <NuxtLink
              v-if="skuOf.get(m.model_permaslug)"
              :to="`/prices/${skuOf.get(m.model_permaslug)}`"
              class="font-mono text-default underline underline-offset-2 hover:text-highlighted"
              :title="m.model_permaslug"
              >{{ m.model_permaslug }}</NuxtLink
            >
            <span v-else class="font-mono text-default" :title="m.model_permaslug">{{
              m.model_permaslug
            }}</span>
          </template>
          <template #cell-tokens="{ row: m }">
            <span class="text-highlighted">{{ figures.tokens(m.tokens) }}</span>
          </template>
          <template #cell-share="{ row: m }">
            <TerminalMeasured
              :of="
                measured(modelShareGap(m.share_of_provider, m.model_permaslug), () =>
                  sharePct(m.share_of_provider!),
                )
              "
            />
          </template>
        </TerminalTable>
      </TerminalCard>
    </div>
  </div>
</template>
