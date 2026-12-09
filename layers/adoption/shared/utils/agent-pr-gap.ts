// A coding agent's PR count that has stopped. The runner drops a day whose search answer
// matches the one before (adoption/server/recipes/github-agent-prs.ts), so a count stuck at
// one value, in practice zero, stops adding days while the other agents keep going. Its
// newest stored day is then not a reading of today: the newest day and the 7-day sum state
// a gap instead of printing that day's 0.

import { EMPTY } from '../../../core/shared/utils/empty-states'
import { dayStamp } from '../../../core/shared/utils/terminal-format'

/** Days an agent's newest count may trail the newest of any agent before it counts as stopped. */
export const AGENT_PR_STALE_DAYS = 2

interface AgentDays {
  days: readonly { date: string; value: number }[]
}

/** The newest day any agent has a count for, or null when none has one. */
export function agentPrsThrough(agents: readonly AgentDays[]): string | null {
  let through: string | null = null
  for (const a of agents) {
    const last = a.days.at(-1)?.date
    if (last && (through === null || last > through)) through = last
  }
  return through
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/**
 * The stated gap for an agent whose newest count trails `through` (agentPrsThrough) by
 * AGENT_PR_STALE_DAYS or more, or null when its count is current or it has none yet.
 */
export function agentPrGap(
  a: AgentDays,
  through: string | null,
): { title: string; reason: string } | null {
  const last = a.days.at(-1)
  if (!last || !through || daysBetween(last.date, through) < AGENT_PR_STALE_DAYS) return null
  const lastFound = a.days.findLast((d) => d.value > 0)
  const found =
    lastFound && lastFound.date < last.date
      ? ` GitHub’s search has found none of its PRs since ${dayStamp(lastFound.date)}.`
      : ''
  return {
    title: EMPTY.notReadable,
    reason: `No count since ${dayStamp(last.date)}.${found}`,
  }
}
