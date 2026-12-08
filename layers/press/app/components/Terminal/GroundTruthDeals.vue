<script setup lang="ts">
// Press reports of a deal's size against what the other company filed: the
// scored reports first, the rest behind a toggle with the reason none settles
// them. The filed figures a deal is held to are on /exposure.

import type { GroundTruthDeals } from '../../../shared/types/ground-truth'

const props = defineProps<{ deals: GroundTruthDeals }>()

const emptyReason = computed(() =>
  props.deals.unread
    ? `A model labels the deal sizes in headlines we store. ${props.deals.unread} stored ${props.deals.unread === 1 ? 'headline is' : 'headlines are'} waiting for that reading.`
    : 'No stored headline states a deal’s size as fact.',
)

const isScored = (d: GroundTruthDeal) => d.state === 'matched' || d.state === 'missed'
const scoredRows = computed(() => props.deals.reports.filter(isScored))
const otherRows = computed(() => props.deals.reports.filter((d) => !isScored(d)))
const unscoredCount = computed(() => props.deals.tally.reports - props.deals.tally.scored)
</script>

<template>
  <TerminalPanel
    id="deals"
    title="Deal sizes against filings"
    note="The size of a compute, investment or financing deal as a headline stated it, against the figure the other company filed. A positive error means the press was high."
    :more="{ label: 'Every filed figure on a lab', to: '/exposure' }"
  >
    <div class="space-y-3">
      <TerminalGap
        v-if="!deals.reports.length"
        title="No deal report to check yet."
        :reason="emptyReason"
      />
      <template v-else>
        <TerminalGroundTruthDealTable
          v-if="scoredRows.length"
          caption="Each press report of a deal’s size that a filed figure settles, with the result"
          :rows="scoredRows"
        />
        <p v-else class="text-sm text-default">No filed figure settles a deal report yet.</p>

        <TerminalExpand
          v-if="otherRows.length"
          :show="`Show ${grouped(unscoredCount)} unscored reports`"
          hide="Hide the unscored reports"
        >
          <p class="mb-2 max-w-2xl text-xs text-muted">
            We read the filings of Microsoft, Alphabet, Amazon, Meta and Oracle.
            <template v-if="otherRows.length < unscoredCount"
              >The newest {{ grouped(otherRows.length) }} are listed.</template
            >
          </p>
          <TerminalGroundTruthDealTable
            caption="Press reports of a deal’s size that no filed figure settles yet, with the reason"
            :rows="otherRows"
          />
        </TerminalExpand>
      </template>
    </div>
  </TerminalPanel>
</template>
