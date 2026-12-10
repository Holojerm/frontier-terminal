<script setup lang="ts">
// One alert, at a URL that can be cited: headline, severity, rule, the
// explanation, where to read on (alertLinks, from the cited changes), whether a
// cited incident is still open, and every change it rests on with its provenance.
// The severity links to the alerts filtered to it, and the permalink copies in one click.

const stamps = useStamps()

// Inert for a dynamic route (the collecting hook skips parameterized paths, and permalinks
// stay out of the sitemap, terminal-page-source.ts), but the seo gate checks every page.
definePageMeta({
  publicPage: {
    changefreq: 'yearly',
    priority: '0.6',
    title: 'Alert',
    summary: 'One alert with the changes it cites, each with its source URL and fetch time.',
  },
})

const route = useRoute()
const id = String(route.params.id ?? '')

const { data, error } = await useFetch<AlertDetailData>(`/api/alerts/${id}`)

if (!data.value) {
  // Answer with the upstream status rather than a blanket 503. A 429 is the rate limiter
  // working; as a 503 it told crawlers the site was down and, since
  // server/plugins/error-logger.ts spools every 5xx, raised an ops alert about a healthy
  // limiter. Anything unexpected keeps its upstream status in the message.
  const upstream = error.value?.statusCode
  if (upstream === 404) {
    throw createError({ statusCode: 404, statusMessage: 'No such alert', fatal: true })
  }
  if (upstream === 429) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests', fatal: true })
  }
  throw createError({
    statusCode: 503,
    statusMessage: `Alert could not be read (upstream ${upstream ?? 'unknown'})`,
    fatal: true,
  })
}

const alert = data.value.alert
// EDGAR's capitals ("NVIDIA CORP") read in the company's case. Only the
// display: the stored headline and the API keep the text as written.
const headline = readableEdgarNames(alert.headline)
const explanation = readableEdgarNames(alert.explanation)
const links = alertLinks(alert)
const offSite = (to: string) => /^https?:/.test(to)
const modelWritten = alert.rule === 'agent-judge'
const permalink = usePageUrl()
const severityTitle =
  alert.severity === 'info' ? 'Every minor change' : `Every ${alert.severity} alert`

// A cited incident's state today, from the incident list (the last 90 days).
// The cited change is the record as it stood when the alert was raised. The
// alerts layer may not import reliability's types, so this names the fields read.
interface IncidentNow {
  window_to: string
  providers: { provider: string; window_to: string | null }[]
  incidents: {
    entity_key: string
    provider: string
    status: string
    started_at: string
    resolved_at: string | null
    incident_url: string
  }[]
}
interface NowLine {
  key: string
  text: string
  sub: string | null
  url: string
}
const incidentKeys = alert.changes
  .filter((c) => c.entity_type === 'incident')
  .map((c) => c.entity_key)
const { data: incidents } = incidentKeys.length
  ? await useFetch<IncidentNow>('/api/incidents')
  : { data: ref<IncidentNow | undefined>() }

function minutesText(from: string, to: string): string {
  const m = Math.round((Date.parse(to) - Date.parse(from)) / 60_000)
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

const incidentNow = computed<NowLine[]>(() => {
  const d = incidents.value
  if (!d) return []
  return incidentKeys.flatMap((key): NowLine[] => {
    const i = d.incidents.find((x) => x.entity_key === key)
    if (!i) return []
    if (i.resolved_at) {
      return [
        {
          key,
          text: `resolved ${stamps.absolute(i.resolved_at)}`,
          sub: `after ${minutesText(i.started_at, i.resolved_at)}`,
          url: i.incident_url,
        },
      ]
    }
    // A feed that states "resolved" without an end time (DeepSeek's) is not open.
    if (/resolved|completed|available/i.test(i.status)) {
      return [
        { key, text: `${i.status}, with no end time in the feed`, sub: null, url: i.incident_url },
      ]
    }
    const read = d.providers.find((p) => p.provider === i.provider)?.window_to ?? d.window_to
    return [
      { key, text: `still open as of ${stamps.absolute(read)}`, sub: null, url: i.incident_url },
    ]
  })
})

/** The explanation is the description; cut at a word if it runs past what a result shows. */
function snippet(text: string): string {
  if (text.length <= DESCRIPTION_MAX) return text
  const cut = text.slice(0, DESCRIPTION_MAX - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 60))}…`
}

// An alert is a dated claim resting on named rows, so the graph is an article (matching
// `ogType: 'article'`) with author, dates and sources. `citation` carries the source URLs
// the page renders, so a quote lands on the primary documents.
const citation = [alert.source_url, ...alert.changes.map((change) => change.source_url)]

useSeo({
  title: headline,
  description: snippet(explanation),
  ogType: 'article',
  breadcrumb: [
    { name: 'Alerts', path: '/alerts' },
    { name: headline, path: `/alerts/${alert.id}` },
  ],
  // An alerts row is append-only, so its creation time is exact and is also
  // the last time anything about it was true.
  dateModified: alert.created_at,
  schema: [
    articleSchema(useSiteContext(), {
      url: usePageUrl(),
      headline,
      description: snippet(explanation),
      datePublished: alert.created_at,
      citation,
    }),
  ],
})
</script>

<template>
  <TerminalPage :back="{ label: 'All alerts', to: '/alerts' }" :title="headline">
    <template #header>
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <NuxtLink
          :to="severityPath(alert.severity)"
          :title="severityTitle"
          class="inline-flex min-h-6 items-center rounded-md"
        >
          <UBadge
            :color="SEVERITY_BADGE[alert.severity].color"
            :icon="SEVERITY_BADGE[alert.severity].icon"
            variant="subtle"
            size="sm"
          >
            {{ alert.severity }}<span class="sr-only">, {{ severityTitle }}</span>
          </UBadge>
        </NuxtLink>
        <TerminalCaveatMark
          :label="modelWritten ? 'Written by a model' : 'Fixed rule'"
          :text="RULE_TEXT[alert.rule]"
        />
        <time :datetime="alert.created_at" :title="alert.created_at" class="text-muted">
          {{ stamps.absolute(alert.created_at) }}
        </time>
      </div>
      <p class="max-w-3xl text-default">{{ explanation }}</p>
      <p v-for="n in incidentNow" :key="n.key" class="text-sm text-default">
        <span class="text-muted">Now:</span>{{ ' '
        }}<TerminalSourceLink
          :url="n.url"
          class="underline underline-offset-2 hover:text-highlighted"
          >{{ n.sub ? `${n.text}, ${n.sub}` : n.text }}</TerminalSourceLink
        >
      </p>
      <TerminalSources :sources="[alert]">
        <TerminalCopyLink :url="permalink" />
      </TerminalSources>
      <nav aria-label="Read on" class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <NuxtLink
          v-for="l in links"
          :key="l.to"
          :to="l.to"
          :external="l.external"
          :target="offSite(l.to) ? '_blank' : undefined"
          class="inline-flex min-h-6 items-center text-primary underline underline-offset-2"
        >
          {{ l.label }}
        </NuxtLink>
      </nav>
    </template>

    <TerminalPanel id="cited" title="Cited changes">
      <div v-if="alert.changes.length" class="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        <TerminalChangeDetail v-for="change in alert.changes" :key="change.id" :change="change" />
      </div>
      <p v-if="alert.missing_change_ids.length" class="text-sm text-muted">
        {{ alert.missing_change_ids.length }} cited
        {{ alert.missing_change_ids.length === 1 ? 'change isn’t' : 'changes aren’t' }} in the
        change log.
      </p>
      <TerminalGap
        v-if="!alert.changes.length && !alert.missing_change_ids.length"
        title="No changes cited."
        reason="Without cited changes, this alert can’t be checked. It’s shown as stored."
      />
    </TerminalPanel>
  </TerminalPage>
</template>
