// One event, one alert. Three writers can alert on the same change: a rule (the
// model floor announces a new model the tick it is listed), the judge an hour
// later reading the same rows, and the judge again when a second page of the
// same lab prints the same move (OpenAI's pricing page, then the model's own
// page, raising gpt-5.6-sol on 2026-12-01). Each wrote its own row, so /alerts
// showed one event two or three times.
//
// An alert repeats another when, on the same UTC day, every (entity, change)
// it cites is already cited by an alert ranked above it. Ranked: higher
// severity first, then a rule's alert before the judge's (the rule is the
// deterministic record; the judge "may add context"), then the one citing more
// entities, then the earlier, then by id. The read side hides repeats; the
// judge's screen drops a fresh alert that repeats a stored one.

import type { AlertSeverity } from '../../../core/shared/utils/terminal-tiers'

/** What deciding a repeat reads of an alert: its rank and what it cites. */
export interface RepeatCandidate {
  id: string
  severity: AlertSeverity
  rule: string
  created_at: string
  /** `entity_key` and `change_type` of each cited row that resolved. */
  cites: readonly { entity_key: string; change_type: string }[]
}

// A weekly hiring summary cites every job move of its week by design: it is a
// roll-up, not a repeat, and a day's own hiring alert is not a repeat of it.
export const NEVER_REPEAT_RULES: ReadonlySet<string> = new Set(['hiring-rollup'])

const SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = {
  critical: 2,
  notable: 1,
  info: 0,
}

const citeKey = (c: { entity_key: string; change_type: string }) =>
  `${c.change_type}\n${c.entity_key}`

const dayOf = (iso: string) => new Date(Date.parse(iso)).toISOString().slice(0, 10)

function outranks(a: RepeatCandidate, b: RepeatCandidate): number {
  return (
    SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
    Number(a.rule === 'agent-judge') - Number(b.rule === 'agent-judge') ||
    new Set(b.cites.map(citeKey)).size - new Set(a.cites.map(citeKey)).size ||
    Date.parse(a.created_at) - Date.parse(b.created_at) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

/**
 * The ids of the alerts that repeat a higher-ranked one. Pass every alert of
 * the days in question, whatever the reader filtered on, so an alert is hidden
 * or shown the same way on every page and filter.
 */
export function repeatAlertIds(alerts: readonly RepeatCandidate[]): Set<string> {
  const byDay = new Map<string, RepeatCandidate[]>()
  for (const a of alerts) {
    if (NEVER_REPEAT_RULES.has(a.rule) || a.cites.length === 0) continue
    const day = dayOf(a.created_at)
    byDay.set(day, [...(byDay.get(day) ?? []), a])
  }
  const repeats = new Set<string>()
  for (const day of byDay.values()) {
    const covered = new Set<string>()
    for (const a of [...day].sort(outranks)) {
      const keys = a.cites.map(citeKey)
      if (keys.every((k) => covered.has(k))) repeats.add(a.id)
      else for (const k of keys) covered.add(k)
    }
  }
  return repeats
}

/**
 * The fresh alerts a writer should not store: each repeats a stored alert of
 * its day or a better-ranked fresh one. A stored alert the fresh one outranks
 * stays stored (the read side hides it); nothing already written is rewritten.
 */
export function freshRepeats(
  fresh: readonly RepeatCandidate[],
  stored: readonly RepeatCandidate[],
): Set<string> {
  const ids = new Set(fresh.map((a) => a.id))
  const repeats = repeatAlertIds([...stored.filter((s) => !ids.has(s.id)), ...fresh])
  return new Set([...repeats].filter((id) => ids.has(id)))
}
