<script setup lang="ts">
// One lab across every axis: the readout, then one tab per section (components/Lab/). The
// tear sheet renders the same sections compact, from the same reads (useLabData), so
// everything the sheet prints is here too.

// Inert for a dynamic route: the collecting hook skips paths with a parameter, and
// sitemap.xml / llms.txt append the lab pages from
// layers/terminal/shared/utils/terminal-lab-summary.ts. Declared anyway: the seo gate's
// invariant is per-page.
definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.9',
    title: 'Lab',
    summary:
      'One frontier lab across everything we track: the listed companies tied to it, with their hiring and earnings-call guidance, disclosed revenue and press reports scored against it, OpenRouter demand and implied spend share, Ramp adoption and package downloads, API prices, new SKUs and capability at release, open roles and posted pay, status-page incidents, measured latency, misalignment disclosures, rate limits, data-center power, and the alerts that cite it.',
  },
})

const route = useRoute()
const labParam = String(route.params.lab ?? '')
if (!isLab(labParam)) {
  throw createError({ statusCode: 404, statusMessage: 'No such lab', fatal: true })
}
const lab = labParam

const data = await useLabData(lab)
const summary = data.summary
const display = summary.value.display
// The header figures once more as sentences, the form an answer engine quotes.
const lede = computed(() => labLede(summary.value) ?? undefined)
const thesis = computed(() => data.sheet.value.thesis)

const fmt = useFigures()
const stamps = useStamps()
const figures = computed(() =>
  readoutCells(summary.value, data.rankings.data.value?.provenance, fmt.usd, stamps.day),
)
// Which tickers move with the lab: the first thing the page answers.
const listed = computed(() => data.listed.data.value)
const tickersCell = computed<ReadoutCell>(() => {
  const companies = listed.value?.companies ?? []
  return {
    label: 'Tied tickers',
    value: companies.length ? String(companies.length) : null,
    delta: null,
    sub: companies.length
      ? `${companies
          .slice(0, 5)
          .map((c) => c.ticker)
          .join(' ')}${companies.length > 5 ? ' …' : ''}`
      : null,
    to: `${labPath(lab)}#companies`,
    source: null,
    gap: companies.length
      ? null
      : {
          title: EMPTY.noneFiled,
          reason: `No filing or cited page we read ties a listed company to ${display} by name.`,
          name: `Why ${display} has no tied tickers`,
        },
  }
})
// The readout as two groups. A lab with no SEC revenue gives that slot to its tickers, so
// no top-row tile is a dead "None filed"; power has no axis of its own, so it joins here.
const readoutGroups = computed(() => {
  const noRevenue = summary.value.revenue.view?.disclosure === 'none'
  return READOUT_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    cells:
      g.id === 'economics'
        ? [
            tickersCell.value,
            ...g.axes.filter((a) => !(noRevenue && a === 'revenue')).map((a) => figures.value[a]),
            powerCell(lab, display, data.power.data.value),
          ]
        : g.axes.map((a) => figures.value[a]),
  }))
})

// Five economics tiles need the full width; four share it with the operations group.
const wideReadout = computed(() => readoutGroups.value.some((g) => g.cells.length > 4))

useSeo({
  image: ogCardPath(route.path),
  // The words an analyst types ("Anthropic API pricing", "xAI revenue"), not
  // the bare lab name, which matches every page on the web about the lab.
  title: `${display}: API pricing, revenue, hiring, outages`,
  description: `${display} at a glance: listed companies tied to it, SEC revenue against the press, demand, API prices, hiring, incidents, and alerts.`,
  about: labOrganizationSchema({ name: display, url: LAB_SITE[lab] }),
  breadcrumb: [{ name: display, path: `/labs/${lab}` }],
  dateModified: data.alerts.data.value?.as_of,
})

const pairs = COMPARE_PAIRS.filter((pair) => pair.includes(lab))
const listedCount = computed(() => listed.value?.counts.companies ?? 0)
const alertCount = computed(() => data.alerts.data.value?.total ?? 0)

// Badges count the rows a tab lists, nothing else.
const tabs = computed(() => [
  { value: 'companies', label: 'Companies', badge: listedCount.value || undefined },
  { value: 'revenue', label: 'Revenue' },
  { value: 'demand', label: 'Demand' },
  { value: 'prices', label: 'Prices' },
  { value: 'hiring', label: 'Hiring' },
  { value: 'operations', label: 'Operations' },
  { value: 'alerts', label: 'Alerts', badge: alertCount.value || undefined },
])
// A bare URL opens the first tab whose headline the lab has: Mistral, tied to no listed
// company and filing nothing, opens on Demand or Prices rather than on two gaps.
const homeTab = computed(() => {
  const s = data.sheet.value
  const has: Record<string, boolean> = {
    companies: listedCount.value > 0,
    revenue: s.revenue.lines.length > 0,
    demand: s.demand.value !== null,
    prices: (data.prices.data.value?.lab_skus ?? 0) > 0,
    hiring: s.hiring.value !== null,
    operations: s.incidents.value !== null,
    alerts: alertCount.value > 0,
  }
  return tabs.value.find((t) => has[t.value])?.value
})
</script>

<template>
  <TerminalPage
    :title="display"
    :lede="lede"
    :as-of="data.alerts.data.value?.as_of"
    :error="data.failed.value"
    method="labs"
  >
    <template #header>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
        <UButton
          :to="tearSheetPath(lab)"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-file-text"
        >
          Tear sheet
        </UButton>
        <p v-if="thesis" class="text-sm text-muted">
          Thesis:
          <NuxtLink
            :to="thesis.path"
            class="text-default underline underline-offset-2 hover:text-highlighted"
            >{{ thesis.title }}</NuxtLink
          >
          ({{ thesis.stance.toLowerCase() }}, {{ thesis.claims }} claims).
        </p>
      </div>
      <!-- With four economics tiles, that group sits beside the operations one from 2xl (at xl a
           column is too narrow for a price pair on one line); with five, the groups stack. -->
      <div class="grid gap-3" :class="wideReadout ? undefined : '2xl:grid-cols-3'">
        <section
          v-for="g in readoutGroups"
          :key="g.id"
          :aria-labelledby="`readout-${g.id}`"
          class="min-w-0 space-y-3 rounded border border-default p-3"
          :class="!wideReadout && g.cells.length > 2 ? '2xl:col-span-2' : undefined"
        >
          <h2 :id="`readout-${g.id}`" class="text-sm text-highlighted">{{ g.label }}</h2>
          <dl
            class="grid grid-cols-2 gap-x-6 gap-y-4"
            :class="
              g.cells.length > 4
                ? 'lg:grid-cols-3 xl:grid-cols-5'
                : g.cells.length > 2
                  ? 'lg:grid-cols-4'
                  : undefined
            "
          >
            <TerminalFigure
              v-for="c in g.cells"
              :key="c.label"
              :label="c.label"
              :value="c.value"
              :delta="c.delta"
              :sub="c.sub"
              :to="c.to"
              :source="c.source"
              :gap="c.gap"
            />
          </dl>
        </section>
      </div>
    </template>

    <TerminalTabs :tabs="tabs" :home="homeTab">
      <template #companies
        ><div class="grid gap-6"><LabCompanies :data="data" /></div
      ></template>
      <template #revenue
        ><div class="grid gap-6"><LabRevenue :data="data" /></div
      ></template>
      <template #demand
        ><div class="grid gap-6"><LabDemand :data="data" /></div
      ></template>
      <template #prices
        ><div class="grid gap-6"><LabPrices :data="data" /></div
      ></template>
      <template #hiring
        ><div class="grid gap-6"><LabHiring :data="data" /></div
      ></template>
      <template #operations
        ><div class="grid gap-6"><LabOperations :data="data" /></div
      ></template>
      <template #alerts
        ><div class="grid gap-6"><LabAlerts :data="data" /></div
      ></template>
    </TerminalTabs>

    <TerminalPanel
      id="compare"
      title="Compare"
      :note="`${display} side by side with each other lab.`"
    >
      <ul class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <li v-for="pair in pairs" :key="comparePath(pair)">
          <NuxtLink
            :to="comparePath(pair)"
            class="py-1.5 text-default underline underline-offset-2 hover:text-highlighted"
            >{{ pairTitle(pair) }}</NuxtLink
          >
        </li>
      </ul>
    </TerminalPanel>
  </TerminalPage>
</template>
