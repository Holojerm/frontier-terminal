<script setup lang="ts">
definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Credit',
    summary:
      'What Oracle, Meta, Microsoft, Alphabet, Amazon, SpaceX, NVIDIA, Broadcom, AMD, the data-center landlords and the neoclouds paid to borrow since 2018. Each deal has its spread over Treasuries and its ratings. Also every raise since 2024, and what they have signed for but keep off their balance sheets.',
  },
})

const [
  { data, error },
  { data: raises, error: raisesError },
  { data: obligations, error: obligationsError },
] = await Promise.all([
  useFetch<CreditData>('/api/credit'),
  useFetch<RaisesData>('/api/credit/raises'),
  useFetch<ObligationsData>('/api/credit/obligations'),
])

// One failure state for the three requests: the page's alert names what is missing.
const missing = computed(() =>
  [
    error.value ? 'new-issue spreads' : null,
    raisesError.value ? 'raises' : null,
    obligationsError.value ? 'off-balance-sheet figures' : null,
  ].filter((part) => part !== null),
)
const errorTitle = computed(() =>
  missing.value.length === 3
    ? 'Credit didn’t load'
    : `The ${missing.value.join(' and ')} didn’t load`,
)

useSeo({
  title: 'Credit: AI debt, new-issue bond spreads for Oracle, Meta, NVIDIA and CoreWeave',
  description:
    'The spread over Treasuries the AI build’s companies paid on each new bond, from their own SEC filings, with their ratings and the market median.',
  dateModified: data.value?.as_of ?? undefined,
})
</script>

<template>
  <TerminalPage
    range
    title="Credit"
    lede="What the market charged the companies behind the AI build to borrow, deal by deal, from their own SEC filings."
    :as-of="data?.as_of"
    method="credit"
    :error="missing.length > 0"
    :error-title="errorTitle"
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
    <TerminalPanel
      v-if="raises"
      id="raises"
      title="Money raised"
      note="Every raise since 2024 its 8-Ks and prospectus supplements report: notes, convertibles, preferred, shares, warrants, private sales, at-the-market programs and loans."
    >
      <TerminalCreditRaises :data="raises" />
    </TerminalPanel>
    <TerminalPanel
      v-if="obligations"
      id="off-balance-sheet"
      title="Off the balance sheet"
      note="What each company has signed for but keeps off its balance sheet, from its own 10-Qs and 10-Ks."
    >
      <TerminalCreditObligations :data="obligations" />
    </TerminalPanel>

    <p class="text-sm">
      <NuxtLink to="/exposure" class="text-primary underline underline-offset-2"
        >What the same companies spend and have booked</NuxtLink
      >
      ·
      <NuxtLink to="/power#campus-debt" class="text-primary underline underline-offset-2"
        >The sites the campus notes fund</NuxtLink
      >
    </p>
  </TerminalPage>
</template>
