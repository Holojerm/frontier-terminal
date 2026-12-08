// Whether a status-page incident is still open. The vendor's own status wins:
// some feeds (DeepSeek's) say "Resolved" without a resolution time we can
// parse, and a missing time must not read as an open incident.

/** Final states in the vendors' own words (Statuspage, incident.io, Google, xAI), lower-cased. */
const CLOSED_STATUSES = new Set(['resolved', 'completed', 'postmortem', 'closed', 'available'])

export function isIncidentOpen(i: { resolved_at: string | null; status?: string | null }): boolean {
  if (i.resolved_at !== null) return false
  const status = i.status?.trim().toLowerCase()
  return !status || !CLOSED_STATUSES.has(status)
}
