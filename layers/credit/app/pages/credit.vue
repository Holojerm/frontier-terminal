<script setup lang="ts">
// The credit layer: what the market charged the companies behind the AI build for new
// debt, deal by deal, from their own SEC filings (layers/credit/server/utils/terminal-credit.ts).

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Credit',
    summary:
      'What Oracle, Meta, Microsoft, Alphabet, Amazon, NVIDIA, Broadcom, AMD, the data-center landlords and the neoclouds paid to borrow, deal by deal since 2018: the spread over Treasuries at 5 and 10 years each pricing term sheet or 8-K states, the ratings the company printed on it, and the median spread of every issuer with the same rating that month.',
  },
})

const { data, error } = await useFetch<CreditData>('/api/credit')

useSeo({
  title: 'AI debt: new-issue bond spreads for Oracle, Meta, NVIDIA and CoreWeave',
  description:
    'The spread over Treasuries the AI build’s companies paid on each new bond, from their own SEC filings, with their ratings and the market median.',
  dateModified: data.value?.as_of ?? undefined,
})
</script>

<template>
  <TerminalPage
    title="Credit"
    lede="What the market charged the companies behind the AI build to borrow, deal by deal, from their own SEC filings."
    :as-of="data?.as_of"
    :error="Boolean(error)"
    error-title="Credit didn’t load"
    error-body="Try reloading in a minute."
  >
    <TerminalPanel
      v-if="data"
      id="credit"
      title="New-issue spreads"
      note="A spread is the extra yield over Treasuries the market asked the day a deal priced. Wider is a worse read of the company’s credit."
    >
      <TerminalCreditDeals :data="data" />
    </TerminalPanel>
  </TerminalPage>
</template>
