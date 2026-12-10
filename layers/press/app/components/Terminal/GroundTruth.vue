<script setup lang="ts">
// The ground-truth page's panels. On /ground-truth: a scorecard of every check
// first, then earnings-call guidance, lab revenue, capex guidance and deal sizes
// against the filings, and the reports nothing filed can score, closed. A report
// read back from GDELT's archive is counted as the press's, never as ours: `held`
// says which we had stored. With `lab` (a lab page) the payload is that lab's
// alone (/api/ground-truth?lab=), the scorecard is its prose summary, and the
// panels about every company (capex and call guidance) are left to /ground-truth.
// Only a revenue report that names its period is scored. One matched by its amount
// alone (`near`) is listed under the score and counted apart from it.

import type { GroundTruthData } from '../../../shared/types/ground-truth'
import type { LabId } from '../../../../core/shared/types/common'

const props = defineProps<{ truth: GroundTruthData; lab?: LabId }>()

const figures = useFigures()
const stamps = useStamps()

// The scorecard reads the call tally, and the call panel lists the rows.
const calls = await useFetch<CallGuidanceData>('/api/call-guidance', { immediate: !props.lab })

const METRIC_LABEL: Record<ReportedMetric, string> = {
  revenue_run_rate: 'Run-rate revenue',
  revenue: 'Revenue',
  valuation: 'Valuation',
  funding: 'Round size',
  funding_total: 'Total raised',
}

const plural = (n: number, one: string, many = `${one}s`) => `${grouped(n)} ${n === 1 ? one : many}`

const money = (amount: number, currency: 'USD' | 'EUR') =>
  currency === 'EUR' ? figures.usd(amount).replace('$', '€') : figures.usd(amount)

/** Two decimals in billions: $17.0B filed beside $16.8B reported would hide a 0.9% gap. */
const precise = (n: number) => {
  const compact = figures.usd(n)
  return compact.endsWith('B') ? preciseUsd(n) : compact
}

const derivedText = (f: GroundTruthFiled) => {
  const [long, short] = f.derived_from ?? []
  if (!long || !short) return ''
  return `No filing prints this period. It’s ${precise(long.val)} for the period ending ${stamps.day(long.end)} minus ${precise(short.val)} for the one ending ${stamps.day(short.end)}.`
}

const rangeText = (r: GroundTruthResolution) =>
  r.reports.length > 1 && r.low !== r.high ? `${precise(r.low)} to ${precise(r.high)}` : ''

const tally = computed(() => props.truth.tally)

const of = (n: number, total: number) => `${grouped(n)} / ${grouped(total)}`

interface Tile {
  label: string
  value?: string
  sub?: string
  to: string
  gap?: Gap
}

const tiles = computed((): Tile[] => {
  // No filing has printed the figure a report or a call stated, so there is nothing to score.
  const none = absent('noneFiled', 'Nothing scored yet.')
  const c = calls.data.value?.tally
  const t = tally.value
  const g = props.truth.guidance.tally
  const d = props.truth.deals.tally
  const a = props.truth.alerts.press
  // Met is the filed figure inside the guided range, so the tile says so beside the 5% of the others.
  const outside = (above: number, below: number) =>
    [
      'Met: filed inside the range',
      [above ? `${grouped(above)} filed above` : '', below ? `${grouped(below)} below` : '']
        .filter(Boolean)
        .join(', '),
    ]
      .filter(Boolean)
      .join('. ')
  return [
    c?.scored
      ? {
          label: 'Earnings-call guidance met',
          value: of(c.met, c.scored),
          sub: [
            outside(c.above, c.below),
            c.median_abs_error === null ? '' : `Median miss ${percent(c.median_abs_error * 100)}`,
          ]
            .filter(Boolean)
            .join('. '),
          to: '#call-guidance',
        }
      : { label: 'Earnings-call guidance met', gap: none, to: '#call-guidance' },
    t.reports && t.median_abs_error_pct !== null
      ? {
          label: 'Lab revenue, median report off by',
          value: percent(t.median_abs_error_pct),
          // No lead is stated without one: a report with no filing after it has none to take.
          sub: [
            t.median_lead_days === null
              ? plural(t.reports, 'report')
              : `${plural(t.reports, 'report')}, the first a median ${plural(t.median_lead_days, 'day')} early`,
            nearText(t.near),
          ]
            .filter(Boolean)
            .join('. '),
          to: '#filed',
        }
      : { label: 'Lab revenue, median report off by', gap: none, to: '#filed' },
    g.scored
      ? {
          label: 'Capex guidance met',
          value: of(g.met, g.scored),
          sub: outside(g.above, g.below),
          to: '#guidance',
        }
      : { label: 'Capex guidance met', gap: none, to: '#guidance' },
    d.scored
      ? {
          label: `Deal sizes within ${props.truth.tolerance_pct}%`,
          value: of(d.scored - d.missed, d.scored),
          sub: `${dealCoverageText(d, props.truth.tolerance_pct)}. ${dealUnscoredText(d)}`,
          to: '#deals',
        }
      : { label: `Deal sizes within ${props.truth.tolerance_pct}%`, gap: none, to: '#deals' },
    a.matched
      ? {
          label: 'Alerts out before the press',
          value: of(a.led, a.matched),
          sub:
            a.median_lead_hours === null
              ? undefined
              : `Median lead ${trimmed(a.median_lead_hours)} hours`,
          to: '/alerts?tab=track-record',
        }
      : { label: 'Alerts out before the press', gap: none, to: '/alerts?tab=track-record' },
  ]
})

/** The reports that name no period, counted beside the score and never in it. */
const nearText = (n: number) => (n ? `${grouped(n)} more named no period and aren’t scored` : '')

// Every press score so far is backfilled; say so beside the scores, not in a column of zeros.
const heldText = computed(() => {
  const t = tally.value
  if (t.reports === 0 || !props.truth.first_stored_at) return ''
  const since = stamps.day(props.truth.first_stored_at)
  if (t.held === t.reports) return 'We had stored every scored report before its filing day.'
  if (t.held === 0) {
    return `Press scores are backfilled. We read each report from GDELT’s archive after its filing day. Live capture began ${since}.`
  }
  return `We had stored ${t.held} of the ${t.reports} revenue reports before the filing day. The rest are backfilled from GDELT’s archive. Live capture began ${since}.`
})

// A lab page keeps a short prose summary in place of the scorecard.
const labSummary = computed(() => {
  const t = tally.value
  const d = props.truth.deals.tally
  const lines = [
    t.reports === 0
      ? 'No filing has printed a revenue figure the press reported first.'
      : `${plural(t.reports, 'press report')} stated a revenue figure for a named period before a filing printed it. The median report was ${percent(t.median_abs_error_pct!)} off, a median ${plural(t.median_lead_days!, 'day')} early.`,
  ]
  if (t.near) lines.push(`${nearText(t.near)}.`)
  const coverage = dealCoverageText(d, props.truth.tolerance_pct)
  if (coverage) lines.push(`Deal sizes checked against a later filing: ${coverage}.`)
  return lines.join(' ')
})

const scored = computed(() => props.truth.resolutions.flatMap((r) => r.reports))

// Why a figure isn't scored, said once over the rows it covers (TerminalTable
// `group`), not down a column: most rows share one reason.
const reasonText = (w: GroundTruthWaiting) =>
  w.reason === 'no-filing'
    ? `${LAB_DISPLAY[w.lab]} hasn’t filed its own revenue with the SEC.`
    : 'We don’t read this figure from a filing.'

const resolutionColumns: TableColumn[] = [
  { key: 'lab', label: 'Lab', stack: 'inline' },
  { key: 'period', label: 'Period' },
  { key: 'filed', label: 'Filed figure', numeric: true },
  { key: 'error', label: 'Error', numeric: true, hint: 'median against filed' },
  { key: 'lead', label: 'Days early', numeric: true, hint: 'first report' },
  { key: 'filing', label: 'First filed', class: 'whitespace-nowrap' },
  { key: 'first', label: 'First report', class: 'whitespace-nowrap' },
  { key: 'median', label: 'Median report', numeric: true },
  { key: 'reports', label: 'Reports', numeric: true },
]

// On a phone every table here stacks, so the error sits under its period or
// headline instead of off the right edge.
const reportColumns: TableColumn[] = [
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap', stack: 'inline' },
  { key: 'lab', label: 'Lab', stack: 'inline' },
  { key: 'title', label: 'Headline', class: 'min-w-64 max-sm:min-w-0' },
  { key: 'amount', label: 'Amount', numeric: true },
  { key: 'against', label: 'Compared with' },
  { key: 'error', label: 'Error', numeric: true },
  { key: 'lead', label: 'Days early', numeric: true },
]

const openColumns: TableColumn[] = [
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap', stack: 'inline' },
  { key: 'lab', label: 'Lab', stack: 'inline' },
  { key: 'title', label: 'Headline', class: 'min-w-64 max-sm:min-w-0' },
  { key: 'amount', label: 'Amount', numeric: true },
  { key: 'against', label: 'Filed figure' },
  { key: 'error', label: 'Gap', numeric: true },
]

const waitingColumns: TableColumn[] = [
  { key: 'lab', label: 'Lab' },
  { key: 'figure', label: 'Figure', stack: 'inline' },
  { key: 'reports', label: 'Reports', numeric: true },
  { key: 'latest', label: 'Latest report', numeric: true },
  { key: 'when', label: 'Reported', class: 'whitespace-nowrap' },
]

const resolutionKey = (r: GroundTruthResolution) => `${r.lab}|${r.filed.start}|${r.filed.end}`
const reportKey = (r: GroundTruthReport) => `${r.url}|${r.amount_text}`
const waitingKey = (w: GroundTruthWaiting) => `${w.lab}|${w.metric}|${w.currency}`
</script>

<template>
  <div class="space-y-6">
    <TerminalPanel
      v-if="lab"
      id="summary"
      title="Press against filings"
      :note="`Press reports of ${LAB_DISPLAY[lab]}’s revenue and deals, scored against the filing that printed the figure later.`"
      :more="{ label: 'Every lab, and how we score it', to: '/ground-truth' }"
    >
      <div class="max-w-2xl space-y-2 text-sm text-default">
        <p>{{ labSummary }}</p>
        <p v-if="heldText" class="text-muted">{{ heldText }}</p>
      </div>
    </TerminalPanel>

    <TerminalPanel
      v-else
      id="summary"
      title="Scorecard"
      :note="`A press report that names its period hits when within ${truth.tolerance_pct}% of the figure filed later. Guidance is met when the filed figure lands inside the guided range, or within ${truth.tolerance_pct}% of a single figure.`"
      :more="{ label: 'How we score it', to: '/data#method-ground-truth' }"
    >
      <dl class="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
        <TerminalFigure
          v-for="t in tiles"
          :key="t.label"
          :label="t.label"
          :value="t.value"
          :sub="t.sub"
          :to="t.to"
          :gap="t.gap"
        />
      </dl>
      <template #foot>
        <p v-if="heldText">{{ heldText }}</p>
        <p>
          Press data from the
          <a
            href="https://www.gdeltproject.org/"
            target="_blank"
            rel="noopener noreferrer"
            class="underline underline-offset-2 hover:text-highlighted"
            >GDELT Project</a
          >.
        </p>
      </template>
    </TerminalPanel>

    <TerminalCallGuidance
      v-if="!lab"
      :all="calls.data.value ?? null"
      :all-error="Boolean(calls.error.value)"
    />

    <TerminalPanel
      v-if="!lab || truth.resolutions.length || truth.near.length"
      id="filed"
      title="Lab revenue against filings"
      note="Revenue a headline stated for a named period before the lab’s own filing printed it. A positive error means the press was high."
      :more="{ label: 'Every filed period', to: '/revenue' }"
    >
      <div class="space-y-3">
        <TerminalTable
          v-if="truth.resolutions.length"
          caption="Each filed revenue figure the press reported first, with the error and the days between them, the first report and the median report"
          :columns="resolutionColumns"
          :rows="truth.resolutions"
          :row-key="resolutionKey"
          row-header="period"
          align="top"
          nested
          stack
        >
          <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
          <template #cell-period="{ row }">
            {{ row.filed.label
            }}<TerminalCaveatMark
              v-if="row.filed.derived_from"
              :name="`How ${row.filed.label} is worked out`"
              :text="derivedText(row.filed)"
              class="ml-1 align-middle"
            />
            <span v-if="row.filed.unaudited" class="block text-xs text-muted">unaudited</span>
          </template>
          <template #cell-filed="{ row }">{{ precise(row.filed.val) }}</template>
          <template #cell-error="{ row }">{{ signedPercent(row.error_pct) }}</template>
          <template #cell-lead="{ row }">{{ row.lead_days }}</template>
          <template #cell-filing="{ row }">
            <TerminalSourceLink
              :url="row.filed.filing_url"
              class="underline underline-offset-2 hover:text-primary"
            >
              {{ row.filed.form }}
              <time :datetime="row.filed.first_filed">{{ stamps.day(row.filed.first_filed) }}</time>
            </TerminalSourceLink>
          </template>
          <template #cell-first="{ row }">
            <TerminalPressReportCell :report="row.reports[0]!" stamp />
          </template>
          <template #cell-median="{ row }">
            {{ precise(row.median) }}
            <span v-if="rangeText(row)" class="block font-sans text-xs text-muted">{{
              rangeText(row)
            }}</span>
          </template>
          <template #cell-reports="{ row }">{{ row.reports.length }}</template>
        </TerminalTable>
        <TerminalGap
          v-else
          title="Nothing to score yet."
          reason="No lab’s filing has printed a revenue figure that a headline we read reported first."
          :action="{ label: 'What the press reports', to: '/revenue?tab=press' }"
        />

        <TerminalExpand
          v-if="scored.length"
          :show="`Show the ${plural(scored.length, 'report')} behind these`"
          hide="Hide the reports"
        >
          <TerminalTable
            caption="Every scored press report, with the filed figure it was compared with"
            :columns="reportColumns"
            :rows="scored"
            :row-key="reportKey"
            row-header="title"
            align="top"
            nested
            stack
          >
            <template #cell-when="{ row }">
              <TerminalStamp :at="row.published_at" />
            </template>
            <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
            <template #cell-title="{ row }">
              <TerminalPressReportCell :report="row" />
            </template>
            <template #cell-amount="{ row }">{{ row.amount_text }}</template>
            <template #cell-against="{ row }">
              {{ row.filed_label }}
              <span class="block text-xs text-muted">named in the headline</span>
            </template>
            <template #cell-error="{ row }">{{ signedPercent(row.error_pct!) }}</template>
            <template #cell-lead="{ row }">{{ row.lead_days }}</template>
          </TerminalTable>
        </TerminalExpand>

        <TerminalExpand
          v-if="truth.near.length"
          :show="`Show the ${plural(truth.near.length, 'report')} that named no period`"
          hide="Hide these reports"
        >
          <p class="mb-2 max-w-2xl text-xs text-muted">
            Each came within {{ truth.tolerance_pct }}% of a figure filed later. The headline named
            no period, so its amount picked that figure and it couldn’t miss. These aren’t in the
            score.
          </p>
          <TerminalTable
            caption="Revenue reports that named no period, each with the filed figure nearest its amount and the gap"
            :columns="openColumns"
            :rows="truth.near"
            :row-key="reportKey"
            row-header="title"
            align="top"
            nested
            stack
          >
            <template #cell-when="{ row }">
              <TerminalStamp :at="row.published_at" />
            </template>
            <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
            <template #cell-title="{ row }">
              <TerminalPressReportCell :report="row" first-outlet />
            </template>
            <template #cell-amount="{ row }">{{ row.amount_text }}</template>
            <template #cell-against="{ row }">
              {{ row.filed_label }}, {{ precise(row.filed_val!) }}
            </template>
            <template #cell-error="{ row }">{{ signedPercent(row.error_pct!) }}</template>
          </TerminalTable>
        </TerminalExpand>
      </div>
    </TerminalPanel>

    <TerminalGroundTruthGuidance
      v-if="!lab"
      :guidance="truth.guidance"
      :tolerance-pct="truth.tolerance_pct"
    />

    <TerminalGroundTruthDeals
      v-if="!lab || truth.deals.reports.length"
      :deals="truth.deals"
      :tolerance-pct="truth.tolerance_pct"
    />

    <TerminalGroundTruthRounds
      v-if="!lab && truth.rounds.tally.rounds"
      :rounds="truth.rounds"
      :tolerance-pct="truth.tolerance_pct"
    />

    <TerminalPanel
      v-if="truth.open.length || truth.waiting.length"
      id="unscored"
      title="Unscored reports"
      note="Revenue figures the press reported that no filed figure settles, that cover a period no filing prints, or that no filing can check yet. A later filing can still settle one."
      :more="{ label: 'Every press report', to: '/revenue?tab=press' }"
    >
      <div id="open" class="space-y-3">
        <TerminalExpand
          v-if="truth.open.length"
          :show="`${plural(truth.open.length, 'report')} more than ${truth.tolerance_pct}% from every filed figure`"
          hide="Hide these reports"
        >
          <TerminalTable
            caption="Revenue reports that match no filed figure, each with the filed figure for the same period and the gap"
            :columns="openColumns"
            :rows="truth.open"
            :row-key="reportKey"
            row-header="title"
            align="top"
            nested
            stack
          >
            <template #cell-when="{ row }">
              <TerminalStamp :at="row.published_at" />
            </template>
            <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
            <template #cell-title="{ row }">
              <TerminalPressReportCell :report="row" first-outlet />
            </template>
            <template #cell-amount="{ row }">{{ row.amount_text }}</template>
            <template #cell-against="{ row }">
              <template v-if="row.filed_label && row.filed_val !== null">
                {{ row.filed_label }}, {{ precise(row.filed_val) }}
              </template>
              <span v-else class="text-muted">{{
                row.period_kind ? EMPTY.noneFiled : 'No period named'
              }}</span>
            </template>
            <template #cell-error="{ row }">
              <template v-if="row.error_pct !== null">{{ signedPercent(row.error_pct) }}</template>
              <!-- With no filed figure there is no gap to measure: the cell beside says so. -->
              <span v-else-if="row.state === 'mismatch'" class="text-muted">Different period</span>
              <span v-else data-empty></span>
            </template>
          </TerminalTable>
        </TerminalExpand>

        <div id="waiting">
          <TerminalExpand
            v-if="truth.waiting.length"
            :show="waitingText(waitingReports(truth.waiting))"
            hide="Hide these figures"
          >
            <TerminalTable
              caption="Reported figures with no filed figure to score them against, grouped by why"
              :columns="waitingColumns"
              :rows="inLabOrder(truth.waiting, (w) => w.lab)"
              :row-key="waitingKey"
              :group="reasonText"
              align="top"
              nested
              stack
            >
              <template #cell-lab="{ row }">{{ LAB_DISPLAY[row.lab] }}</template>
              <template #cell-figure="{ row }">{{ METRIC_LABEL[row.metric] }}</template>
              <template #cell-latest="{ row }">
                <TerminalReportFigure :report="row.latest">{{
                  money(row.latest.amount, row.currency)
                }}</TerminalReportFigure>
              </template>
              <template #cell-when="{ row }">
                <TerminalPressReportCell :report="row.latest" stamp />
              </template>
            </TerminalTable>
          </TerminalExpand>
        </div>
      </div>
    </TerminalPanel>
  </div>
</template>
