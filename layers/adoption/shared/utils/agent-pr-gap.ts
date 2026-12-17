// A coding agent's PR count that has stopped, in either of two ways. Its newest stored day
// trails the other agents' (stale), or its days are current but GitHub's search has found
// none of its PRs for a week or more (silent). The live read leaves a day out when its
// answer matches the one before, and the next run's backfill asks for that day again and
// stores it (adoption/server/recipes/github-agent-prs.ts), so an agent the search no longer
// finds keeps a current newest day, of 0. That 0 says the search finds nothing under the
// agent's trace, not that the agent opened nothing: the newest day, the 7-day sum and the
// weekly chart state a gap instead of printing it.

import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import { dayStamp } from '../../../core/shared/utils/terminal-format'

/** Days an agent's newest count may trail the newest of any agent before it counts as stopped. */
export const AGENT_PR_STALE_DAYS = 2

/**
 * Days of 0 after an agent's last found PR before its count reads as silent. The longest run
 * of zero days inside any agent's record of working days is one (Codex), as of 2026-12-17.
 */
export const AGENT_PR_SILENT_DAYS = 7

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
 * The last day the search found one of the agent's PRs, when every day since is a 0 and they
 * span AGENT_PR_SILENT_DAYS or more. Null for a count that is still finding PRs, and for an
 * agent the search has never found.
 */
function silentSince(a: AgentDays): string | null {
  const last = a.days.at(-1)
  const lastFound = a.days.findLast((d) => d.value > 0)
  if (!last || !lastFound) return null
  return daysBetween(lastFound.date, last.date) >= AGENT_PR_SILENT_DAYS ? lastFound.date : null
}

/**
 * The stated gap for an agent whose count has stopped: its newest count trails `through`
 * (agentPrsThrough) by AGENT_PR_STALE_DAYS or more, or its days are current and silent
 * (silentSince). Null when its count is current and finding PRs, or it has none yet.
 */
export function agentPrGap(a: AgentDays, through: string | null): Gap | null {
  const last = a.days.at(-1)
  if (!last || !through) return null
  if (daysBetween(last.date, through) < AGENT_PR_STALE_DAYS) {
    const silent = silentSince(a)
    return silent
      ? absent(
          'notReadable',
          `GitHub’s search has found none of its PRs since ${dayStamp(silent)}.`,
        )
      : null
  }
  const lastFound = a.days.findLast((d) => d.value > 0)
  const found =
    lastFound && lastFound.date < last.date
      ? ` GitHub’s search has found none of its PRs since ${dayStamp(lastFound.date)}.`
      : ''
  return absent('notReadable', `No count since ${dayStamp(last.date)}.${found}`)
}

const mondayOf = (date: string) => {
  const t = Date.parse(`${date}T00:00:00Z`)
  const sinceMonday = (new Date(t).getUTCDay() + 6) % 7
  return { monday: new Date(t - sinceMonday * 86_400_000).toISOString().slice(0, 10), sinceMonday }
}

/**
 * An agent's weekly rows without the weeks of 0 a silent count leaves behind: the weeks up
 * to its last found PR. That PR's own week covers only the days through it, so it turns
 * partial unless the PR fell on its Sunday. A count that isn't silent keeps every week.
 */
export function agentWeeksCounted<W extends { week: string; days: number; partial: boolean }>(
  weekly: readonly W[],
  a: AgentDays,
): W[] {
  const silent = silentSince(a)
  if (!silent) return [...weekly]
  const { monday, sinceMonday } = mondayOf(silent)
  return weekly
    .filter((w) => w.week <= monday)
    .map((w) => {
      const days = Math.min(w.days, sinceMonday + 1)
      return w.week === monday && days < 7 ? { ...w, days, partial: true } : w
    })
}

/**
 * Why an agent has no 7-day count: its count stopped (agentPrGap), or fewer than seven days
 * are counted so far. Null when the seven days are there.
 */
export function agentWeekGap(a: AgentDays, through: string | null): Gap | null {
  const stopped = agentPrGap(a, through)
  if (stopped) return stopped
  return a.days.length >= 7
    ? null
    : absent(
        'notReadable',
        `${a.days.length} of 7 days counted so far. We count one a day with GitHub’s search API.`,
      )
}
