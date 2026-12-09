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

const range = (a: number, b: number) =>
  figures.usd(a) === figures.usd(b) ? figures.usd(a) : `${figures.usd(a)}–${figures.usd(b)}`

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

const FIGURES = ['pace', 'prior', 'change', 'spend', 'spend_pace'] as const

const rows = computed(() => {
  const m = month.value
  if (!m) return []
  return props.rankings.shares.map(({ provider, display }) => {
    const figure = (gap: Gap | null, text: () => string): Measured =>
      gap ? { value: null, gap } : { value: text(), gap: null }
    const cutGap = (what: string) =>
      absent('notDisclosed', BELOW_CUT_REASON, `Why ${display} has no ${what}`)
    // A lab with no row in a month is below the top-50 cut: unmeasured, never 0 or −100%.
    // This month it is a gap row, folded under the table with the others.
    const cut = belowCut(provider, m.tokens[provider])
    const priorCut =
      prior.value && belowCut(provider, prior.value.tokens[provider])
        ? cutGap(`tokens in ${monthYear(prior.value.month)}`)
        : null
    const paceGap = m.projected ? null : NO_PROJECTION_GAP
    const before = prior.value && !priorCut ? prior.value.tokens[provider] : null
    const pace = m.projected ? m.projected[provider] : null
    const change = priorWhole.value ? pctChange(before, pace) : null
    const s = mtd.value?.providers.find((p) => p.provider === provider) ?? null
    const unpriced = s
      ? spendGap(s, mtd.value!.excluded)
      : absent('notCovered', 'We price the tracked labs’ models only.')
    return {
      provider,
      display,
      cut,
      tokens: figures.tokens(m.tokens[provider]),
      pace: figure(paceGap, () => figures.tokens(pace!)),
      prior: figure(priorCut, () => figures.tokens(before!)),
      change: figure(
        change === null
          ? (priorCut ?? paceGap ?? absent('notReadable', 'No tokens last month to compare.'))
          : null,
        () => pctLabel(change!),
      ),
      spend: figure(unpriced, () => range(s!.spend_low, s!.spend_high)),
      spend_pace: figure(
        unpriced ??
          (s!.projected_low === null || s!.projected_high === null ? NO_PROJECTION_GAP : null),
        () => range(s!.projected_low!, s!.projected_high!),
      ),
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
      <div
        v-if="mtd && mtd.totals.projected_low !== null && mtd.totals.projected_high !== null"
        class="space-y-1"
      >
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
      :gap="(r) => r.cut"
      :fold-gaps="() => BELOW_CUT_GAP.title"
      :edge="false"
      stack
    >
      <template v-for="key in FIGURES" :key="key" #[`cell-${key}`]="{ row }">
        <TerminalMeasured :of="row[key]" />
      </template>
      <template #gap="{ rows: folded }">
        <TerminalGap
          inline
          :title="BELOW_CUT_GAP.title"
          :reason="BELOW_CUT_GAP.reason"
          :name="`Why ${(folded ?? []).map((r) => r.display).join(', ')} have no tokens this month`"
        />
      </template>
    </TerminalTable>

    <p class="text-xs text-muted">
      <NuxtLink :to="methodPath('rankings')" class="underline underline-offset-2 hover:text-default"
        >How the month’s pace is worked out</NuxtLink
      >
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
