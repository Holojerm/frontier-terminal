// GET /api/theses: every open thesis with each claim's status, its newest
// reading, and the series its rule reads. The status is recomputed here from
// the stored readings by the same pure rules the evaluator uses, so the page
// and the status-change log cannot disagree; status_since comes from the log.

import {
  asShown,
  currentEvaluation,
  latestStatusChange,
  storedReadings,
  storedVerdicts,
} from '../theses/evaluate'
import { confirmationOf } from '../theses/judged-status'
import { THESES } from '../theses/registry'
import { valueFormatOf } from '../theses/signals'
import { claimDataLinks } from '../../shared/utils/claim-data'

export const THESES_CAVEAT =
  'This is a research journal. It isn’t investment advice. Each status is computed from our stored data against kill conditions written before the data arrived. ' +
  'OpenRouter is one aggregator’s traffic, so treat it as a rough read on demand. A judged claim stays unresolved until the judge rates it.'

/** A reading as the chart and table show it, noting a change of mapped flagship, of the labs counted or of a lab's job board. */
export function seriesPoint(r: { date: string; value: number; detail: string }): ReadingPoint {
  const detail = JSON.parse(r.detail) as {
    flagship_changed?: Record<string, unknown> | null
    lab_set_changed?: { added: string[]; removed: string[] } | null
    gpu_set_changed?: { added: string[]; removed: string[] } | null
    board_changed?: Record<string, { from: string; to: string }> | null
  }
  const notes: string[] = []
  const changed = detail.flagship_changed
  if (changed) {
    const labs = Object.entries(changed)
      .map(([lab, c]) => {
        const { from, to } = c as { from: string; to: string }
        return `${companyName(lab)} ${from} → ${to}`
      })
      .join('; ')
    notes.push(`Flagship changed: ${labs}`)
  }
  const set = detail.lab_set_changed
  if (set) notes.push(setNote('Labs counted changed', set))
  if (detail.board_changed) notes.push(boardNote(detail.board_changed))
  if (detail.gpu_set_changed) {
    notes.push(setNote('GPU providers counted changed', detail.gpu_set_changed, gpuProviderName))
  }
  const basis = set
    ? 'Labs counted changed'
    : detail.gpu_set_changed
      ? 'GPU providers counted changed'
      : null
  if (!notes.length) return { date: r.date, value: r.value }
  return basis
    ? { date: r.date, value: r.value, note: notes.join('. '), basis }
    : { date: r.date, value: r.value, note: notes.join('. ') }
}

/** 'Labs counted changed: Mistral joined; xAI left' */
function setNote(
  what: string,
  set: { added: string[]; removed: string[] },
  name = companyName,
): string {
  const parts = [
    ...(set.added.length ? [`${set.added.map(name).join(', ')} joined`] : []),
    ...(set.removed.length ? [`${set.removed.map(name).join(', ')} left`] : []),
  ]
  return `${what}: ${parts.join('; ')}`
}

/** 'Job board changed: xAI, from xAI Greenhouse jobs (retired board) to SpaceX Greenhouse jobs (SpaceXSI roles only)' */
function boardNote(changed: Readonly<Record<string, { from: string; to: string }>>): string {
  const labs = Object.entries(changed).map(
    ([lab, c]) => `${companyName(lab)}, from ${c.from} to ${c.to}`,
  )
  return `Job board changed: ${labs.join('; ')}`
}

export async function queryTheses(db: PipelineDb, ctx: QueryContext): Promise<ThesesData> {
  // Side by side: one after another the claims are 80 round trips to D1, and the payload
  // holds a compute slot for all of them (compute-gate.ts).
  const viewOf = async (def: (typeof THESES)[number]) => {
    const { claims, ...thesis } = def
    const views: ClaimView[] = []
    for (const claim of claims) {
      const [stored, verdicts, change, evaluation] = await Promise.all([
        storedReadings(db, claim),
        claim.spec.kind === 'judged' ? storedVerdicts(db, claim) : [],
        latestStatusChange(db, claim.id),
        currentEvaluation(db, def, claim, ctx.now()),
      ])
      const spec = claim.spec
      const readings = asShown(claim, stored)
      const newest = readings.at(-1)
      // A claim on filed revenue shows what the press says about the periods
      // not filed yet. It rides beside the claim and feeds nothing above.
      const early =
        spec.kind === 'measured' && spec.signal === 'sec-revenue-yoy-growth'
          ? await queryPressEarlyRead(db, ctx, def.company as LabId)
          : null
      views.push({
        id: claim.id,
        n: claim.n,
        text: claim.text,
        signal_label: claim.signal_label,
        signal_kind: claim.spec.kind,
        format: valueFormatOf(claim),
        kill_condition: claim.kill_condition,
        status: evaluation.status,
        status_since: change?.status === evaluation.status ? change.changed_at : null,
        reason: evaluation.reason,
        kill_line: evaluation.kill_line ?? null,
        latest: newest
          ? {
              date: newest.date,
              value: newest.value,
              detail: JSON.parse(newest.detail) as unknown,
              source_url: newest.source_url,
              fetched_at: newest.fetched_at,
            }
          : null,
        series: readings.filter((r) => !r.void_reason).map(seriesPoint),
        verdicts: verdicts.map((v) => ({
          subject: v.subject,
          change_id: v.change_id,
          provider: v.provider,
          verdict: v.verdict,
          rationale: v.rationale,
          facts: v.facts,
          detected_at: v.detected_at,
          judged_at: v.judged_at,
          confirmation:
            spec.kind === 'judged' ? (confirmationOf(spec, v.subject)?.decision ?? null) : null,
          source_url: v.source_url,
          fetched_at: v.fetched_at,
        })),
        ...(early ? { early_read: early } : {}),
        data: claimDataLinks(spec, def.company),
      })
    }
    return {
      ...thesis,
      title: thesis.title ?? companyName(thesis.company),
      company_name: companyName(thesis.company),
      ticker: COMPANIES[thesis.company].ticker,
      comparison_names: thesis.comparison_set.map(companyName),
      claims: views,
    }
  }
  const theses = await Promise.all(THESES.map(viewOf))
  return {
    as_of: ctx.as_of,
    computed_at: ctx.now().toISOString(),
    theses,
    caveat: THESES_CAVEAT,
  }
}
