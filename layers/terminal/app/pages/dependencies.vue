<script setup lang="ts">
// Dependencies: the labs and the public companies around them as a graph.
// A circle is a company, sized by a figure from its own filing. A line is a
// figure one company's filing puts on another. The series behind every
// figure are on /exposure and /revenue.

definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.7',
    title: 'Who’s tied to whom',
    summary:
      'A graph of the AI labs and the public companies they buy from and are funded by. Each company is a circle sized by its own filed backlog, obligations, or capex. Each line is a figure one company’s SEC filing puts on another: OpenAI’s backlog at Amazon, Microsoft’s funding commitment to OpenAI, Anthropic’s commitment to Amazon. Every figure links to its filing. Two more tabs: every listed company the site ties to a lab, and the chip, hardware and compute-rental companies. Each supplier row quotes the passage in its filing that names a lab or a cloud.',
  },
})

const [{ data, error }, { data: suppliers }, { data: listed }] = await Promise.all([
  useFetch<DependenciesData>('/api/dependencies'),
  useFetch<SuppliersData>('/api/suppliers'),
  useFetch<ListedData>('/api/listed'),
])

// Three questions, a tab each: which listed companies are tied to a lab, who buys from and
// funds whom, and what the suppliers' own filings say. On one page they ran 30 phone screens.
const tabs = computed(() => [
  ...(listed.value?.companies.length
    ? [{ value: 'listed', label: 'Listed companies', badge: listed.value.companies.length }]
    : []),
  ...(data.value ? [{ value: 'graph', label: 'Graph' }] : []),
  ...(suppliers.value?.rows.length
    ? [{ value: 'suppliers', label: 'Suppliers', badge: suppliers.value.companies.length }]
    : []),
])

useSeo({
  title: 'Who’s tied to whom: who the AI labs buy from and who funds them, from SEC filings',
  description:
    'A graph of the AI labs and the cloud companies around them. Each line is a figure one company’s SEC filing puts on another, linked to the filing.',
  dateModified: data.value?.as_of,
})
</script>

<template>
  <TerminalPage
    title="Who’s tied to whom"
    lede="Who the labs buy compute from and who funds them, from each company’s SEC filings."
    :as-of="data?.as_of"
    :error="Boolean(error)"
    error-title="Dependencies didn’t load"
    error-body="Try reloading in a minute."
  >
    <TerminalTabs :tabs="tabs">
      <template #listed>
        <TerminalListed v-if="listed?.companies.length" :data="listed" />
      </template>
      <template #graph>
        <TerminalDependencies v-if="data" :graph="data" />
      </template>
      <template #suppliers>
        <TerminalSuppliers v-if="suppliers?.rows.length" :data="suppliers" />
      </template>
    </TerminalTabs>
  </TerminalPage>
</template>
