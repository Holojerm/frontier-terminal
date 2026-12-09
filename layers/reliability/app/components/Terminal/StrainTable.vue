<script setup lang="ts">
// Capacity strain as one row per lab: incidents in the newest window against the prior one,
// the hours an incident was open and the median length, what is open now, and the open
// incident by name. On a phone each lab is its name, then one line of figures, each with a
// short label, then the open incident. A count is a proxy for what the vendor
// chose to post (never an SLA), so each row carries the feed's caveat, and a prior-window
// count that starts after the history does is marked partial, not low. A feed the audit cut
// is a row that says so (sources.yaml `cut.meta-status`).

import type { IncidentsData } from '../../../shared/types/incidents'

const watchlist = useWatchlist()

// `Omit<…, 'incidents'>` rather than IncidentsData: this table renders the
// per-provider counts and never the incident list, and saying so lets a page
// drop that array before it is serialised into the hydration payload.
const props = defineProps<{ incidents: Omit<IncidentsData, 'incidents'> }>()

const stamps = useStamps()

/** Start of a lab's prior window: two window lengths back from its own anchor. */
const priorFrom = (p: IncidentProviderView) =>
  new Date(
    Date.parse(p.window_to ?? props.incidents.window_to) - 2 * props.incidents.window_days * DAY_MS,
  ).toISOString()

/** True when the held history starts after the prior window opens. */
const priorPartial = (p: IncidentProviderView) =>
  p.coverage_from !== null && p.coverage_from > priorFrom(p)

// A count a reader would take for the whole company, named where it is narrower.
const SCOPE: Partial<Record<LabId, string>> = { google: 'Gemini and Vertex AI only' }

/** "42m", "3h 5m": the incident list's duration form; whole hours from ten hours up. */
const minutes = (m: number) =>
  m < 60 ? `${m}m` : m >= 600 ? `${Math.round(m / 60)}h` : `${Math.floor(m / 60)}h ${m % 60}m`

const columns = computed<TableColumn[]>(() => [
  { key: 'display', label: 'Lab', class: 'whitespace-nowrap' },
  { key: 'last', label: `Last ${props.incidents.window_days}d`, numeric: true, stack: 'inline' },
  { key: 'prior', label: `Prior ${props.incidents.window_days}d`, numeric: true, stack: 'inline' },
  {
    key: 'hours',
    label: 'Time open',
    hint: `last ${props.incidents.window_days}d`,
    numeric: true,
    stack: 'inline',
  },
  { key: 'median', label: 'Median length', numeric: true, stack: 'inline' },
  { key: 'open', label: 'Open', numeric: true, stack: 'inline' },
  // Unlabelled on a phone: an open incident names itself, and "none" stays off the phone.
  { key: 'incident', label: 'Open incident', class: 'max-w-72 text-xs', stack: 'inline' },
  { key: 'source', label: 'Source', keep: true, stack: 'inline' },
])
</script>

<template>
  <TerminalTable
    caption="Status-page incidents per lab: newest window, prior window, open now, and the open incident"
    :columns="columns"
    :rows="watchlist.first(incidents.providers, (p) => p.provider)"
    :row-key="(p) => p.provider"
    :gap="(p) => p.feed !== 'ok'"
    stack
  >
    <template #cell-display="{ row: p }">
      {{ p.display }}
      <span v-if="SCOPE[p.provider]" class="block text-xs text-muted">{{ SCOPE[p.provider] }}</span>
    </template>
    <template #cell-last="{ row: p }">
      <span class="text-xs text-muted sm:hidden">Last {{ incidents.window_days }}d </span>
      <span class="text-highlighted">{{ p.last_window }}</span>
      <!-- Each lab counts back from its own feed's last read; one that lags
           the freshest says so rather than reading as a quiet stretch. -->
      <TerminalCaveatMark
        v-if="p.window_to && p.window_to !== incidents.window_to"
        :name="`Why ${p.display}’s window ends earlier`"
        :text="`Counted to ${stamps.absolute(p.window_to)}, the last time we read ${p.display}’s status feed.`"
      />
    </template>
    <template #cell-prior="{ row: p }">
      <span class="text-xs text-muted sm:hidden">prior </span>{{ p.prior_window }}
      <TerminalCaveatMark
        v-if="priorPartial(p)"
        :name="`Why ${p.display}’s prior window is partial`"
        :text="`We have history since ${stamps.absolute(p.coverage_from!)}. The prior window is partial until our checks cover all of it.`"
      />
    </template>
    <template #cell-hours="{ row: p }">
      <span class="text-xs text-muted sm:hidden">open for </span
      >{{ minutes(p.minutes_open_last_window) }}
    </template>
    <template #cell-median="{ row: p }">
      <!-- A window with no incident has no median to take: the cell stays empty. -->
      <template v-if="p.median_minutes_last_window !== null">
        <span class="text-xs text-muted sm:hidden">median </span
        >{{ minutes(p.median_minutes_last_window) }}
      </template>
      <template v-else-if="medianLengthGap(p)">
        <span class="text-xs text-muted sm:hidden">median </span>
        <TerminalGap inline v-bind="medianLengthGap(p)!" />
      </template>
      <span v-else data-empty />
    </template>
    <template #cell-open="{ row: p }">
      <span class="text-xs text-muted sm:hidden">open now </span>
      <span :class="p.open.length ? 'text-warning' : undefined">{{ p.open.length }}</span>
    </template>
    <template #cell-incident="{ row: p }">
      <!-- The title on its own line, then its impact and age: on one shared line the nowrap
           age cut titles to six characters. The title still truncates (full text in the tooltip). -->
      <span v-if="p.open[0]" class="block max-w-72 min-w-0">
        <TerminalSourceLink
          :url="p.open[0].incident_url"
          class="block truncate text-default underline decoration-1 underline-offset-2 hover:text-highlighted"
          :title="p.open[0].title"
          >{{ p.open[0].title }}</TerminalSourceLink
        >
        <span class="block whitespace-nowrap text-muted">
          {{
            p.open[0].impact === null
              ? `impact: ${EMPTY.notDisclosed}`
              : (impactLevel(p.open[0].impact) ?? p.open[0].impact)
          }}
          · since
          <TerminalStamp :at="p.open[0].started_at" format="relative" />
          <template v-if="p.open.length > 1"> +{{ p.open.length - 1 }}</template>
        </span>
      </span>
      <span v-else class="text-muted max-sm:hidden">none</span>
      <!-- The source column scrolls out of view on a narrow table, and a feed
           we cannot read would otherwise show "none" as if checked. -->
      <span v-if="p.sources[0]?.failing_since" class="block whitespace-nowrap text-warning">{{
        failingSince(stamps.absolute(p.sources[0].failing_since))
      }}</span>
    </template>
    <template #cell-source="{ row: p }">
      <TerminalSources
        :sources="p.sources.slice(0, 1)"
        :caveats="
          p.caveat ? [{ name: `Caveat for ${p.display} status incidents`, text: p.caveat }] : []
        "
      />
    </template>
    <template #gap="{ row: p }">
      <TerminalGap inline v-bind="feedGap('incidents', p)!" />
    </template>
  </TerminalTable>
</template>
