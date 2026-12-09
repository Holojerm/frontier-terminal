<script setup lang="ts">
// The newest calendar month so far: OpenRouter tokens per lab and their implied spend at list
// price, each beside a straight-line projection to the month's end and last month's total.
// The projection uses the days on record only, so a missing day is left out, never read as zero.

import type { RankingsData } from '../../../shared/types/rankings'
import type { SpendData } from '../../../shared/types/spend'

const props = defineProps<{ rankings: RankingsData; spend: SpendData | null }>()

const figures = useFigures()
const stamps = useStamps()

const month = computed(() => props.rankings.monthly.at(-1) ?? null)
const mtd = computed(() =>
  props.spend?.month_to_date?.month === month.value?.month ? props.spend!.month_to_date : null,
)
// Last month counts only when it is the calendar month before, not an older one after a gap.
const prior = computed(() => {
  const m = month.value
  const p = props.rankings.monthly.at(-2)
  if (!m || !p) return null
  return p.month === previousMonth(m.month) ? p : null
})
const priorWhole = computed(
  () => prior.value !== null && prior.value.days === prior.value.days_in_month,
)
const running = computed(() => month.value !== null && month.value.to < lastDayOf(month.value.to))

const belowCutLabs = computed(() =>
  month.value
    ? props.rankings.shares
        .filter((s) => belowCut(s.provider, month.value!.tokens[s.provider]))
        .map((s) => s.display)
    : [],
)

const range = (a: number | null, b: number | null) =>
  a === null || b === null
    ? '—'
    : figures.usd(a) === figures.usd(b)
      ? figures.usd(a)
      : `${figures.usd(a)}–${figures.usd(b)}`

// On a phone a lab's six figures share lines, each behind its label: three lines, not six.
const LABELLED = 'labelled' as const
const columns = computed<TableColumn[]>(() => [
  { key: 'display', label: 'Lab' },
  { key: 'tokens', label: 'Tokens so far', numeric: true, stack: LABELLED },
  ...(running.value
    ? [{ key: 'pace', label: 'At this pace', numeric: true, stack: LABELLED }]
    : []),
  ...(prior.value
    ? [{ key: 'prior', label: monthYear(prior.value.month), numeric: true, stack: LABELLED }]
    : []),
  ...(running.value && priorWhole.value
    ? [{ key: 'change', label: 'Change', numeric: true, class: 'text-muted', stack: LABELLED }]
    : []),
  ...(mtd.value
    ? [{ key: 'spend', label: 'Implied $ so far', numeric: true, stack: LABELLED }]
    : []),
  ...(mtd.value && running.value
    ? [{ key: 'spend_pace', label: '$ at this pace', numeric: true, stack: LABELLED }]
    : []),
])

const rows = computed(() => {
  const m = month.value
  if (!m) return []
  return props.rankings.shares.map(({ provider, display }) => {
    // A lab with no row in a month is below the top-50 cut: unmeasured, never 0 or −100%.
    const cut = belowCut(provider, m.tokens[provider])
    const pace = cut ? null : (m.projected?.[provider] ?? null)
    const priorTokens = prior.value?.tokens[provider] ?? null
    const before = priorTokens === null || belowCut(provider, priorTokens) ? null : priorTokens
    const s = mtd.value?.providers.find((p) => p.provider === provider) ?? null
    const change = priorWhole.value ? pctChange(before, pace) : null
    return {
      provider,
      display,
      tokens: cut ? '—' : figures.tokens(m.tokens[provider]),
      pace: pace === null ? '—' : figures.tokens(pace),
      prior: before === null ? '—' : figures.tokens(before),
      change: change === null ? '—' : pctLabel(change),
      spend: s && s.priced_tokens > 0 ? range(s.spend_low, s.spend_high) : '—',
      spend_pace: s ? range(s.projected_low, s.projected_high) : '—',
    }
  })
})
</script>

<template>
  <div v-if="month" class="space-y-4">
    <p class="text-xs text-muted">
      {{ monthYear(month.month) }}: {{ month.days }} of {{ month.days_in_month }} days on record,
      {{ stamps.day(month.from) }} → {{ stamps.day(month.to) }}
    </p>

    <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div class="space-y-1">
        <dt class="text-sm text-default">OpenRouter tokens so far</dt>
        <dd class="font-mono text-lg text-highlighted">{{ figures.tokens(month.total) }}</dd>
      </div>
      <div v-if="month.projected_total !== null" class="space-y-1">
        <dt class="text-sm text-default">Month at this pace</dt>
        <dd class="font-mono text-lg text-highlighted">
          {{ figures.tokens(month.projected_total) }}
        </dd>
        <dd v-if="priorWhole" class="font-mono text-xs text-muted">
          {{ pctLabel(pctChange(prior!.total, month.projected_total)!) }} on
          {{ monthYear(prior!.month) }}
        </dd>
      </div>
      <div v-if="mtd" class="space-y-1">
        <dt class="text-sm text-default">Implied spend so far</dt>
        <dd class="font-mono text-lg text-highlighted">
          {{ range(mtd.totals.spend_low, mtd.totals.spend_high) }}
        </dd>
      </div>
      <div v-if="mtd && mtd.totals.projected_low !== null" class="space-y-1">
        <dt class="text-sm text-default">Implied spend at this pace</dt>
        <dd class="font-mono text-lg text-highlighted">
          {{ range(mtd.totals.projected_low, mtd.totals.projected_high) }}
        </dd>
      </div>
    </dl>

    <TerminalGap
      v-if="running && month.projected_total === null"
      title="No projection yet."
      :reason="`It starts once the month has ${MIN_PROJECTION_DAYS} days on record.`"
    />

    <TerminalTable
      :caption="`OpenRouter tokens and implied spend per lab in ${monthYear(month.month)} so far, with the month at this pace and last month`"
      :columns="columns"
      :rows="rows"
      :row-key="(r) => r.provider"
      :edge="false"
      stack
    />

    <p class="text-xs text-muted">
      <NuxtLink :to="methodPath('rankings')" class="underline underline-offset-2 hover:text-default"
        >How the month’s pace is worked out</NuxtLink
      >
    </p>
    <p v-if="belowCutLabs.length" class="text-xs text-muted">
      {{ BELOW_CUT_GAP.title }} this month: {{ belowCutLabs.join(', ')
      }}<TerminalCaveatMark
        :name="`Why ${belowCutLabs.join(', ')} have no tokens this month`"
        :text="BELOW_CUT_GAP.reason"
        class="ml-1 align-middle"
      />
    </p>
    <p v-if="prior && !priorWhole" class="text-xs text-muted">
      {{ monthYear(prior.month) }} has {{ prior.days }} of {{ prior.days_in_month }} days on record,
      so it isn’t compared.
    </p>
  </div>
  <TerminalGap
    v-else
    title="No month on record yet."
    reason="We haven’t stored any rankings yet."
  />
</template>
