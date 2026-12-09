<script setup lang="ts">
// The track record, the second view on /alerts: for each notable or critical
// alert, when we saw the change against the first same-event press article and
// lab newsroom post. Leads and lags both show. A side shows a time only once
// the judge rated a candidate the same event, so an unrated alert says so
// instead of guessing.

import type { TrackRecordData } from '../../../shared/types/track-record'

defineProps<{ record: TrackRecordData }>()

const stamps = useStamps()

/** '+3.2 h' when we saw it first, '−5 h' when the press did. */
const leadLabel = (h: number) => `${h > 0 ? '+' : h < 0 ? '−' : '±'}${trimmed(Math.abs(h))} h`

const labsOf = (row: TrackRecordRow) =>
  row.providers
    .filter((p) => p !== 'other')
    .map((p) => LAB_DISPLAY[p])
    .join(', ')

const alerts = (n: number) => `${n} alert${n === 1 ? '' : 's'}`

const sameHour = (t: TrackRecordTally) =>
  t.tied ? ` ${t.tied} ${t.tied === 1 ? 'was' : 'were'} within the same hour.` : ''

const medianText = (t: TrackRecordTally) =>
  t.median_lead_hours === null ? '' : ` The median lead is ${leadLabel(t.median_lead_hours)}.`

/** Matched alerts whose press before the alert was never searched: shown, not counted. */
const partText = (t: TrackRecordTally) =>
  t.searched_in_part
    ? ` ${alerts(t.searched_in_part)} with a match ${t.searched_in_part === 1 ? 'is' : 'are'} left out: we read the press from before ${t.searched_in_part === 1 ? 'it' : 'them'} before the alert existed, so an earlier report could be missing.`
    : ''

const pressSummary = (t: TrackRecordTally) =>
  (t.matched === 0
    ? 'No alert has a rated press report yet.'
    : `Of ${alerts(t.matched)} with a rated press report, we saw ${t.led} first and the press saw ${t.lagged} first.${sameHour(t)}${medianText(t)}`) +
  partText(t)

const newsroomSummary = (t: TrackRecordTally) =>
  t.matched === 0
    ? 'No alert has a rated newsroom post yet.'
    : `Of ${alerts(t.matched)} with a rated newsroom post, we saw ${t.led} before the lab posted and the lab posted ${t.lagged} first.${sameHour(t)}${medianText(t)}`

const status = (r: TrackRecordData) => {
  const waiting = r.press.not_yet_rated
  const open = r.window_open
  return [
    `${alerts(r.rows.length)} rated notable or critical since ${stamps.day(r.from)}.`,
    waiting ? `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for a press rating.` : '',
    open
      ? `${open} ${open === 1 ? 'is' : 'are'} less than ${r.window_days} days old, so we haven’t searched ${open === 1 ? 'it' : 'them'} yet.`
      : '',
    'A positive lead means we saw it first.',
  ]
    .filter(Boolean)
    .join(' ')
}

const leadClass = (h: number) => (h > 0 ? 'text-success' : h < 0 ? 'text-error' : 'text-muted')

/** A phone stacks each alert to about 230px, so a page of 20 is about 4,600px there. */
const PAGE_SIZE = 20

// On a phone a row stacks: the alert, when we saw it and where, then each side under its
// label with its lead beside the report, so the two lead columns drop.
const columns: TableColumn[] = [
  { key: 'saw', label: 'We saw it', class: 'whitespace-nowrap font-mono text-xs', stack: 'inline' },
  { key: 'headline', label: 'Alert', class: 'min-w-64 max-sm:min-w-0' },
  { key: 'press', label: 'First press', class: 'min-w-48 max-sm:min-w-0', stack: 'labelled' },
  {
    key: 'press_lead',
    label: 'Lead',
    numeric: true,
    class: 'whitespace-nowrap text-xs',
    stack: 'hide',
  },
  { key: 'newsroom', label: 'Lab newsroom', class: 'min-w-48 max-sm:min-w-0', stack: 'labelled' },
  {
    key: 'newsroom_lead',
    label: 'Lead',
    numeric: true,
    class: 'whitespace-nowrap text-xs',
    stack: 'hide',
  },
]
</script>

<template>
  <div class="space-y-6">
    <TerminalPanel
      id="summary"
      title="Summary"
      :more="{ label: 'Press reports against filings', to: '/ground-truth' }"
    >
      <div class="max-w-2xl space-y-2 text-sm text-default">
        <p>{{ pressSummary(record.press) }}</p>
        <p>{{ newsroomSummary(record.newsroom) }}</p>
        <p class="text-muted">{{ status(record) }}</p>
      </div>
    </TerminalPanel>

    <TerminalGap
      v-if="record.rows.length === 0"
      title="No material alerts yet."
      :reason="`No notable or critical alert has been raised since ${stamps.day(record.from)}.`"
      :action="{ label: 'All alerts', to: '/alerts' }"
    />

    <TerminalPanel
      v-else
      id="track-record-alerts"
      title="Alerts"
      :note="`${record.rows.length} alerts, newest first. Lead is hours from when we saw it to the report: positive when we were first.`"
    >
      <TerminalPager
        v-slot="{ rows }"
        :rows="record.rows"
        :size="PAGE_SIZE"
        param="page"
        hash="#track-record-alerts"
        label="Track record pages"
      >
        <TerminalTable
          caption="Each material alert with when we saw it, the first press report, the lab’s own post, and the lead in hours"
          :columns="columns"
          :rows="rows"
          :row-key="(r) => r.alert_id"
          row-header="headline"
          align="top"
          :edge="false"
          flow
          stack
        >
          <template #cell-saw="{ row }">
            <TerminalStamp :at="row.saw_at" />
            <span class="font-sans max-sm:ml-2 sm:block">
              <TerminalSourceLink
                :url="row.saw_source_url"
                class="inline-block leading-6 underline underline-offset-2 hover:text-primary"
              />
            </span>
          </template>
          <template #cell-headline="{ row }">
            <UIcon
              :name="SEVERITY_BADGE[row.severity].icon"
              :class="row.severity === 'critical' ? 'text-error' : 'text-warning'"
              class="mr-1 inline-block size-3.5 align-[-2px]"
              :aria-label="row.severity"
            />
            <NuxtLink
              :to="alertPath(row.alert_id)"
              class="text-highlighted underline decoration-1 underline-offset-2 hover:text-primary"
              >{{ row.headline }}</NuxtLink
            >
            <span v-if="labsOf(row)" class="block text-xs text-muted">{{ labsOf(row) }}</span>
          </template>
          <template #cell-press="{ row }">
            <TerminalTrackRecordSide :side="row.press" :row="row" />
            <span v-if="row.press.lead_hours !== null" class="block text-xs sm:hidden">
              <span class="text-muted">Lead </span>
              <span class="font-mono" :class="leadClass(row.press.lead_hours)">{{
                leadLabel(row.press.lead_hours)
              }}</span>
            </span>
          </template>
          <template #cell-press_lead="{ row }">
            <span
              v-if="row.press.lead_hours !== null"
              class="font-mono"
              :class="leadClass(row.press.lead_hours)"
              >{{ leadLabel(row.press.lead_hours) }}</span
            >
            <!-- No lead without a match: the cell stays empty, and the side beside it says why. -->
            <span v-else data-empty></span>
          </template>
          <template #cell-newsroom="{ row }">
            <TerminalTrackRecordSide :side="row.newsroom" :row="row" quiet-window />
            <span v-if="row.newsroom.lead_hours !== null" class="block text-xs sm:hidden">
              <span class="text-muted">Lead </span>
              <span class="font-mono" :class="leadClass(row.newsroom.lead_hours)">{{
                leadLabel(row.newsroom.lead_hours)
              }}</span>
            </span>
          </template>
          <template #cell-newsroom_lead="{ row }">
            <span
              v-if="row.newsroom.lead_hours !== null"
              class="font-mono"
              :class="leadClass(row.newsroom.lead_hours)"
              >{{ leadLabel(row.newsroom.lead_hours) }}</span
            >
            <span v-else data-empty></span>
          </template>
        </TerminalTable>
      </TerminalPager>
    </TerminalPanel>

    <TerminalPanel id="method" title="How we time it">
      <div class="max-w-2xl space-y-3 text-sm text-default">
        <p>
          “We saw it” is when we fetched the page that showed the change. The press time is the
          quarter hour GDELT read the article. Mistral stamps its posts near noon UTC, so read those
          times as dates. Times are in {{ stamps.zone.value }}.
        </p>
        <p class="text-muted">
          Press data from the
          <a
            href="https://www.gdeltproject.org/"
            target="_blank"
            rel="noopener noreferrer"
            class="text-primary underline underline-offset-2"
            >GDELT Project</a
          >. Every candidate and rating is in the
          <NuxtLink to="/data" class="text-primary underline underline-offset-2"
            >bulk exports</NuxtLink
          >. A lead isn’t a trading signal, and this isn’t investment advice.
        </p>
      </div>
    </TerminalPanel>
  </div>
</template>
