import {
  AlertRow,
  FilerRow,
  FilingRow,
  ReportDeadlineRow,
  contentHash,
  type ChangeRow,
  type EntityRow,
} from '#layers/core/server/utils/contracts'
import { dayStamp } from '#layers/core/shared/utils/terminal-format'
import { isLateFilingForm, lateReportForm } from './parsers/sec/forms'
import { isPeriodicForm, isS1FloorForm } from './parsers/sec/s1-floor'

// The synchronous SEC floors (boundary table, judge row): a NEW row of the right shape
// always alerts, no model in the loop. Only 'added' changes qualify; a baseline records no
// changes, so the historical filings in a filer's recent window never fire on first sight.
//
// Grounding: every value in the headline and explanation is read back out of the change
// row's after_json, re-validated against the row's own contract.

interface FloorSpec<R> {
  rule: Extract<
    AlertRow['rule'],
    's1-floor' | 'periodic-floor' | 'late-filing-floor' | 'cik-resolved'
  >
  entityType: EntityRow['entity_type']
  contract: { parse(value: unknown): R }
  applies: (row: R) => boolean
  severity: AlertRow['severity'] | ((row: R) => AlertRow['severity'])
  /** Hashed with the rule into the alert id. Byte-for-byte stable: a change
   * here re-alerts every stored filing on the next poll. */
  idKey: (row: R, change: ChangeRow) => Record<string, string>
  headline: (row: R) => string
  explanation: (row: R) => string
}

function floor<R>(spec: FloorSpec<R>) {
  return (changes: readonly ChangeRow[]): AlertRow[] => {
    const alerts: AlertRow[] = []
    for (const change of changes) {
      if (
        change.change_type !== 'added' ||
        change.entity_type !== spec.entityType ||
        !change.after_json
      ) {
        continue
      }
      const row = spec.contract.parse({
        ...(JSON.parse(change.after_json) as Record<string, unknown>),
        source_url: change.source_url,
        fetched_at: change.fetched_at,
      })
      if (!spec.applies(row)) continue
      alerts.push(
        AlertRow.parse({
          id: contentHash({ rule: spec.rule, ...spec.idKey(row, change) }),
          severity: typeof spec.severity === 'function' ? spec.severity(row) : spec.severity,
          headline: spec.headline(row),
          explanation: spec.explanation(row),
          change_ids: JSON.stringify([change.id]),
          rule: spec.rule,
          created_at: change.detected_at,
          source_url: change.source_url,
          fetched_at: change.fetched_at,
        }),
      )
    }
    return alerts
  }
}

/** EDGAR full-text search suffixes each display name with "(CIK 0002130357)"; the submissions feed does not. */
const filerName = (name: string) => name.replace(/\s*\(CIK \d+\)\s*$/, '')

/** A NEW S-1/424B4 filing on a whitelisted CIK. The original S-1 is `critical`.
 * An amendment or final prospectus is `notable`: this alert can only say the
 * filing exists, and the prospectus-floor alert that follows decides whether
 * what it says is critical, so one filing never pages twice. */
export const s1FloorAlerts = floor<FilingRow>({
  rule: 's1-floor',
  entityType: 'filing',
  contract: FilingRow,
  applies: (f) => f.whitelist_cik !== null && isS1FloorForm(f.form),
  severity: (f) => (f.form === 'S-1' ? 'critical' : 'notable'),
  // One alert per filing: the FTS tripwire and the filer's submissions feed
  // both list it, and whichever parses second finds this id stored.
  idKey: (f) => ({ accession_no: f.accession_no }),
  headline: (f) =>
    `${f.form} filed by ${f.display_names.map(filerName)[0] ?? `CIK ${f.whitelist_cik}`} (${dayStamp(f.file_date)})`,
  explanation: (f) =>
    `Accession ${f.accession_no}: form ${f.form} filed ${dayStamp(f.file_date)} by ` +
    `whitelisted CIK ${f.whitelist_cik} (${f.display_names.map(filerName).join(', ')}). ` +
    'An S-1/424B4 on a whitelisted filer always alerts — the s1-floor rule, no model in the loop. ' +
    'What the filing says follows in a prospectus-floor alert once its document is parsed.',
})

/** A NEW 10-Q/10-K/20-F on a whitelisted CIK, `notable`: a periodic report is
 * scheduled news, an S-1 is not. An 8-K is tracked but left to the judge
 * (parsers/sec/forms.ts). */
export const periodicFloorAlerts = floor<FilingRow>({
  rule: 'periodic-floor',
  entityType: 'filing',
  contract: FilingRow,
  applies: (f) => f.whitelist_cik !== null && isPeriodicForm(f.form),
  severity: 'notable',
  idKey: (_f, change) => ({ change_id: change.id }),
  headline: (f) =>
    `${f.form} filed by ${f.display_names[0] ?? `CIK ${f.whitelist_cik}`} (${dayStamp(f.file_date)})`,
  explanation: (f) =>
    `Accession ${f.accession_no}: form ${f.form} filed ${dayStamp(f.file_date)} by ` +
    `whitelisted CIK ${f.whitelist_cik} (${f.display_names.join(', ')}). ` +
    'A 10-Q, 10-K or 20-F on a whitelisted filer always alerts — the periodic-floor rule, no model in the loop. ' +
    'Where the filer is a tagged revenue filer, its XBRL revenue facts refresh on the /revenue panel at the next company-facts poll.',
})

/** A NEW NT 10-Q/NT 10-K/NT 20-F on a whitelisted CIK, `critical`: the filer
 * has told the SEC its periodic report will miss the deadline. A large filer
 * almost never does, and the notice must say why (Part III) and whether the
 * results will change much from the year before (Part IV). */
export const lateFilingFloorAlerts = floor<FilingRow>({
  rule: 'late-filing-floor',
  entityType: 'filing',
  contract: FilingRow,
  applies: (f) => f.whitelist_cik !== null && isLateFilingForm(f.form),
  severity: 'critical',
  idKey: (f) => ({ accession_no: f.accession_no }),
  headline: (f) =>
    `${f.display_names[0] ?? `CIK ${f.whitelist_cik}`} will file its ${lateReportForm(f.form)} late: ${f.form} (${dayStamp(f.file_date)})`,
  explanation: (f) =>
    `Accession ${f.accession_no}: form ${f.form} filed ${dayStamp(f.file_date)} by ` +
    `whitelisted CIK ${f.whitelist_cik} (${f.display_names.join(', ')}). ` +
    `${f.form} is Form 12b-25, the notice that the ${lateReportForm(f.form)} will not be filed by its deadline; ` +
    `it gives the filer ${lateReportForm(f.form) === '10-Q' ? '5' : '15'} more calendar days, and its Part III states the reason. ` +
    'A late-filing notice on a whitelisted filer always alerts — the late-filing-floor rule, no model in the loop.',
})

/** A lab's CIK resolved from its own S-1 hit (a NEW `filer` row), `info`: the
 * store learning an identifier. The s1-floor alert for the same filing follows
 * on the next tick, once the CIK is whitelisted, and is the one that pages. */
export const cikResolvedAlerts = floor<FilerRow>({
  rule: 'cik-resolved',
  entityType: 'filer',
  contract: FilerRow,
  applies: () => true,
  severity: 'info',
  idKey: (_f, change) => ({ change_id: change.id }),
  headline: (f) =>
    `${f.name} filed ${f.resolved_form} (${dayStamp(f.resolved_file_date)}) — CIK ${f.cik} resolved for ${f.provider}`,
  explanation: (f) =>
    `Accession ${f.resolved_accession}: form ${f.resolved_form} filed ${dayStamp(f.resolved_file_date)} by ` +
    `${f.name} (CIK ${f.cik}), whose name matches the ${f.provider} pattern in sources.yaml pending_filers. ` +
    'A registration filing by a pending lab always alerts — the cik-resolved rule, no model in the loop. ' +
    'From the next poll the CIK is whitelisted and the filer’s submissions and XBRL company-facts feeds are derived and polled; ' +
    'its reported revenue lands on /revenue as an issuer filing.',
})

const FORM_PERIOD: Record<ReportDeadlineRow['form'], string> = {
  '10-Q': 'quarter',
  '10-K': 'year',
  '20-F': 'year',
}

/** A periodic report whose deadline passed with nothing on EDGAR, `critical`:
 * the row turning `overdue` (parsers/sec/report-deadlines.ts). One alert per
 * deadline, so a filer that misses the one an NT notice extended alerts again.
 *
 * A report first seen already `filed_late`, never `overdue`, alerts too: the
 * deadline passed between two reads of the feed, or before this rule shipped.
 * It is `critical` when no NT notice preceded it (no late-filing alert paged),
 * `notable` when one did. */
export function missedDeadlineAlerts(changes: readonly ChangeRow[]): AlertRow[] {
  const alerts: AlertRow[] = []
  for (const change of changes) {
    if (change.entity_type !== 'report_deadline' || !change.after_json) continue
    const row = ReportDeadlineRow.parse({
      ...(JSON.parse(change.after_json) as Record<string, unknown>),
      source_url: change.source_url,
      fetched_at: change.fetched_at,
    })
    const before = change.before_json
      ? (JSON.parse(change.before_json) as { status?: string })
      : null
    const seenLate = before?.status === 'overdue' || before?.status === 'filed_late'
    if (seenLate || (row.status !== 'overdue' && row.status !== 'filed_late')) continue
    const deadline = row.extended_due_date ?? row.due_date
    const period = `${FORM_PERIOD[row.form]} ended ${dayStamp(row.period_end)}`
    const moved = `Its NT ${row.form} (accession ${row.notice_accession}) moved the deadline from ${dayStamp(row.due_date)} to ${dayStamp(deadline)}`
    const common =
      'The period end is inferred from the filer’s last report and the deadline from its EDGAR category.'
    const alert =
      row.status === 'overdue'
        ? {
            id: contentHash({
              rule: 'missed-deadline-floor',
              cik: row.cik,
              form: row.form,
              period_end: row.period_end,
              deadline,
            }),
            severity: 'critical' as const,
            headline: `${row.name} missed its ${row.form} deadline: ${period}, due ${dayStamp(deadline)}`,
            explanation:
              `CIK ${row.cik} (${row.name}, ${row.filer_category}) has filed no ${row.form} for the ${period}, ` +
              `due ${dayStamp(deadline)} under the SEC's filing periods. ` +
              (row.notice_accession
                ? `${moved}, and that has passed too. `
                : `No NT ${row.form} is on file either: the notice is due one business day after the deadline. `) +
              'A periodic report past its deadline on a whitelisted filer always alerts — the missed-deadline-floor rule, no model in the loop. ' +
              common,
          }
        : {
            id: contentHash({
              rule: 'missed-deadline-floor',
              cik: row.cik,
              form: row.form,
              period_end: row.period_end,
              filed_accession: row.filed_accession,
            }),
            severity: row.notice_accession ? ('notable' as const) : ('critical' as const),
            headline: `${row.name} filed its ${row.form} late: ${period}, due ${dayStamp(deadline)}, filed ${dayStamp(row.filed_date!)}`,
            explanation:
              `CIK ${row.cik} (${row.name}, ${row.filer_category}) filed its ${row.form} for the ${period} on ${dayStamp(row.filed_date!)} ` +
              `(accession ${row.filed_accession}), after its deadline of ${dayStamp(deadline)} under the SEC's filing periods. ` +
              (row.notice_accession ? `${moved}. ` : `No NT ${row.form} was filed for it. `) +
              'A periodic report filed past its deadline, never seen overdue, always alerts — the missed-deadline-floor rule, no model in the loop. ' +
              common,
          }
    alerts.push(
      AlertRow.parse({
        ...alert,
        change_ids: JSON.stringify([change.id]),
        rule: 'missed-deadline-floor',
        created_at: change.detected_at,
        source_url: change.source_url,
        fetched_at: change.fetched_at,
      }),
    )
  }
  return alerts
}
