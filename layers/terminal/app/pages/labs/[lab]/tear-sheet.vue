<script setup lang="ts">
// One lab on one printed page (US Letter or A4): the lab page's sections (components/Lab/)
// in their compact form, from the same reads (useLabData), with every figure footnoted to
// one numbered source list.
//
// Print: the layout hides the site header and footer, this page hides its own controls,
// and the sheet resets the colour tokens to black on white so dark mode prints the same as
// light. Links print their short URL beside them.

// Inert for a dynamic route, as on the lab page: sitemap.xml and llms.txt list
// the sheets from TEAR_SHEET_PAGES (terminal-lab-summary.ts).
definePageMeta({
  publicPage: {
    changefreq: 'daily',
    priority: '0.6',
    title: 'Lab tear sheet',
    summary:
      'One frontier lab on one printable page, in the lab page’s order: the listed companies tied to it, hyperscaler filings, their hiring and earnings-call guidance, and data-center power; disclosed revenue and press reports scored against it; OpenRouter demand, implied spend share, Ramp adoption and package downloads; API prices with the last change, new SKUs and capability at release; open roles and posted pay; incidents, measured latency strain, misalignment disclosures and published rate limits; the newest alerts; and every source with its fetch time.',
  },
})

const route = useRoute()
const labParam = String(route.params.lab ?? '')
if (!isLab(labParam)) {
  throw createError({ statusCode: 404, statusMessage: 'No such lab', fatal: true })
}
const lab = labParam

const data = await useLabData(lab)
const sheet = data.sheet
const fold = data.fold
const display = data.display
const appUrl = data.siteUrl
const attribution = attributionLine(useRuntimeConfig().public.appName, appUrl)
const absolute = (path: string) => `${appUrl}${path}`
// Each figure's method is on /data, so the sheet prints a link instead of the caveats.
const METHOD_PATH = methodPath('labs')

const stamps = useStamps()
const asOf = computed(() => data.prices.data.value?.as_of ?? data.alerts.data.value?.as_of ?? null)

useSeo({
  image: ogCardPath(route.path),
  title: `${display} tear sheet: prices, revenue, hiring, incidents`,
  description: `${display} on one printable page: listed companies, SEC revenue, demand, API prices, hiring and pay, incidents, rate limits and alerts, each sourced.`,
  about: labOrganizationSchema({ name: display, url: LAB_SITE[lab] }),
  breadcrumb: [
    { name: display, path: labPath(lab) },
    { name: 'Tear sheet', path: tearSheetPath(lab) },
  ],
  dateModified: asOf.value,
})

const printSheet = () => window.print()

// On paper the sheet is black on white whatever the colour mode: every
// semantic token the sheet reads is pointed at black ink or white paper.
const PRINT_INK = [
  'print:[--ui-text:black]',
  'print:[--ui-text-highlighted:black]',
  'print:[--ui-text-muted:black]',
  'print:[--ui-text-toned:black]',
  'print:[--ui-text-dimmed:black]',
  'print:[--ui-primary:black]',
  'print:[--ui-bg:white]',
  'print:[--ui-bg-muted:white]',
  'print:[--ui-bg-elevated:white]',
  'print:[--ui-border:black]',
  'print:[--ui-border-muted:black]',
  'print:[--ui-border-accented:black]',
  // No print zoom: body type prints at 10.5pt and captions at 9pt. For a lab with every
  // axis populated, the sections after the first page run on. Sections never split.
].join(' ')
</script>

<template>
  <div :class="PRINT_INK" class="print:bg-default print:text-default">
    <TerminalPage
      narrow
      :error="data.failed.value"
      :as-of="asOf ?? undefined"
      class="mx-auto print:max-w-none"
    >
      <template #title>{{ display }} tear sheet</template>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p class="text-xs text-muted">
            <template v-if="!asOf">No check yet · </template>$ per million tokens · times
            {{ stamps.zone.value }} ·
            <span class="font-mono">{{ shortUrl(absolute(tearSheetPath(lab))) }}</span>
          </p>
          <div class="flex flex-wrap items-center gap-2 print:hidden">
            <UButton
              :to="labPath(lab)"
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-lucide-arrow-left"
            >
              {{ display }}
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-lucide-printer"
              @click="printSheet"
            >
              Print or save as PDF
            </UButton>
          </div>
        </div>
        <p v-if="sheet.thesis" class="text-xs">
          <NuxtLink :to="sheet.thesis.path" class="text-highlighted underline underline-offset-2"
            >{{ sheet.thesis.title }} thesis</NuxtLink
          ><span class="hidden text-muted print:inline">{{
            ` (${shortUrl(absolute(sheet.thesis.path))})`
          }}</span
          ><span class="text-muted">{{
            `: ${sheet.thesis.stance.toLowerCase()}, ${sheet.thesis.claims} claims, ${sheet.thesis.statuses}.`
          }}</span>
        </p>
      </template>

      <TearSheetNotCovered :entity="display" :items="fold.folded" />

      <!-- The lab page's sections, in its order. -->
      <div class="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 print:grid-cols-2 print:gap-y-2">
        <LabCompanies :data="data" compact />
        <LabRevenue :data="data" compact />
        <LabDemand :data="data" compact />
        <LabPrices :data="data" compact />
        <LabHiring :data="data" compact />
        <LabOperations :data="data" compact />
        <LabAlerts :data="data" compact />
      </div>

      <footer
        class="space-y-1 border-t border-default pt-2 text-xs text-muted print:break-inside-avoid"
      >
        <h2 class="text-xs text-highlighted">Sources (fetch times {{ stamps.zone.value }})</h2>
        <ol v-if="sheet.sources.length">
          <li v-for="s in sheet.sources" :id="`source-${s.n}`" :key="s.n">
            <span class="font-mono">{{ s.n }}.</span> {{ s.label }} ·
            <a
              :href="s.url"
              target="_blank"
              rel="noopener noreferrer"
              :title="s.url"
              class="break-all underline underline-offset-2"
              >{{ shortUrl(s.url, 44) }}</a
            >
            ·
            <time :datetime="s.fetched_at" :title="s.fetched_at" class="font-mono">{{
              stamps.absolute(s.fetched_at)
            }}</time>
          </li>
        </ol>
        <p v-else>No source loaded.</p>
        <p v-for="c in sheet.citations" :key="c">{{ c }}</p>
        <p>
          How each figure is computed:
          <NuxtLink :to="METHOD_PATH" class="underline underline-offset-2"
            >{{ shortUrl(appUrl) }}{{ METHOD_PATH }}</NuxtLink
          >.
        </p>
        <p>{{ attribution }}</p>
        <p class="text-highlighted">Not investment advice.</p>
      </footer>
    </TerminalPage>
  </div>
</template>
