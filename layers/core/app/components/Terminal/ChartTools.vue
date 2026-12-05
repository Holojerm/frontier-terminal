<script setup lang="ts">
// Download a chart's numbers as CSV and copy a link to it. The link carries the page's range
// and the anchor of the panel or section the chart sits in; the CSV carries the range's rows,
// each with its license, and the credits its source asks for.

const props = defineProps<{
  /** What the chart plots; the CSV's first line and its file name. */
  title: string
  tables: CsvTable[]
  /** Upstream attribution a reuser owes (a CC BY citation), beside ours. */
  credits?: (string | null | undefined)[]
}>()

const site = useSiteContext()
const route = useRoute()
const chart = useChartRange()
const copied = ref(false)

function linkFrom(el: HTMLElement): string {
  const anchor = el.closest('[id]')?.id
  const url = new URL(route.path, site.appUrl)
  if (chart.range.value !== 'all') url.searchParams.set(RANGE_PARAM, chart.range.value)
  if (anchor) url.hash = anchor
  return url.toString()
}

function download(e: MouseEvent) {
  const csv = chartCsv({
    title: props.title,
    pageUrl: linkFrom(e.currentTarget as HTMLElement),
    credits: [
      ...(props.credits ?? []).filter((c): c is string => Boolean(c)),
      attributionLine(site.appName, site.appUrl),
    ],
    tables: props.tables.map((t) => clipChart(t.x, t.series, chart.days.value)),
    windowStart: licenseWindowStart(),
  })
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = csvFileName(props.title)
  a.click()
  URL.revokeObjectURL(url)
}

async function copy(e: MouseEvent) {
  await navigator.clipboard.writeText(linkFrom(e.currentTarget as HTMLElement))
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <span class="inline-flex items-center gap-1">
    <UButton
      size="xs"
      variant="ghost"
      color="neutral"
      icon="i-lucide-download"
      :aria-label="`Download ${title} as CSV`"
      @click="download"
    >
      CSV
    </UButton>
    <UButton
      size="xs"
      variant="ghost"
      color="neutral"
      :icon="copied ? 'i-lucide-check' : 'i-lucide-link'"
      :aria-label="copied ? 'Link copied' : `Copy a link to ${title}`"
      @click="copy"
    >
      {{ copied ? 'Copied' : 'Link' }}
    </UButton>
  </span>
</template>
