// Status-page incidents per lab per month, as one history from two reads of the same feeds:
// the Internet Archive's copies from before our first read (archived_incidents,
// archive_captures axis status, backfilled by scripts/wayback-backfill.ts --axis status) and
// our own reads since (entities). The two share the feed's incident ids, so an incident in
// both is counted once. The archived rows still stay out of the live derivations: the
// incident windows, the signal band, the alerts and the judge read entities only.
//
// Shown: a count per lab per month, beside how much of the month the reads reach. A feed
// lists only its newest entries, so a copy covers its oldest listed start to the moment the
// Archive took it, and our reads cover the oldest start they hold to the last one. A month
// they don't reach whole is counted only as far as they reach. No uptime or duration is
// computed: that needs every incident, and copies can't promise it.

import { eq } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import {
  STATUS_ARCHIVE_ERAS,
  STATUS_ARCHIVE_GAPS,
  STATUS_ARCHIVE_NOT_COVERED,
  STATUS_LIVE_FROM,
} from '../pipeline/archive/status-eras'

export const INCIDENT_MONTHS_METHOD =
  'A month counts the incidents that started in it. Before our first read of each lab’s status feed, they come from the Internet Archive’s copies of the same feed (source_id wayback:<era>). From then on they come from our own reads. We read every copy the Archive holds (one a month for Google Cloud, whose copies each list a year). An incident listed in many copies, or in a copy and in our reads, is counted once, by the feed’s own incident id. ' +
  'A feed lists only its newest incidents, so a copy speaks for the stretch from the oldest start it lists to the moment the Archive took it, and our reads speak for the stretch from the oldest start they hold to the last read. covered says how much of the month those stretches reach: a month under 100% can hold incidents nothing listed. ' +
  'Counts are what each vendor chose to post, filtered as the live feed is (Google to Gemini and Vertex AI products; xAI without incidents filed only under Cursor’s third-party model component). We don’t compute uptime or durations from copies. Archived incidents never reach the live windows, alerts or the judge.'

/** One incident as either read holds it. */
export interface IncidentStart {
  provider: string
  incident_id: string
  started_at: string
}

/** One status copy as the read side holds it. */
export interface StatusCopy {
  provider: string
  status: string
  captured_at: string
  covers_from: string | null
}

const monthOf = (iso: string) => iso.slice(0, 7)
const isoOf = (ms: number) => new Date(ms).toISOString()
const monthStart = (month: string) => Date.parse(`${month}-01T00:00:00Z`)
const nextMonth = (month: string) => {
  const d = new Date(monthStart(month))
  d.setUTCMonth(d.getUTCMonth() + 1)
  return d.toISOString().slice(0, 7)
}

/** The union of [from, to) intervals, merged, ascending. */
function union(intervals: readonly [number, number][]): [number, number][] {
  const sorted = [...intervals].filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const [a, b] of sorted) {
    const last = out.at(-1)
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

const overlap = (merged: readonly [number, number][], from: number, to: number) =>
  merged.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0)

const liveFromOf = (provider: string): string | null =>
  (STATUS_LIVE_FROM as Readonly<Record<string, string>>)[provider] ?? null

/**
 * Pure: per lab, incidents per month and how much of each month the reads reach.
 * `archived` and `live` are already filtered to those the live feed counts; `lastRead` is
 * each live feed's last successful read. Months run from the first month any read reaches
 * (not before ARCHIVE_FROM) to the month of the newest one. A lab with a live feed and no
 * archived copies (Mistral) is in on its own reads alone.
 */
export function incidentMonthlySeries(
  archived: readonly IncidentStart[],
  copies: readonly StatusCopy[],
  live: readonly IncidentStart[],
  lastRead: ReadonlyMap<string, string>,
): Pick<IncidentMonthlyView, 'months'> & { labs: Omit<IncidentMonthlyLab, 'display'>[] } {
  const floor = Date.parse(ARCHIVE_FROM)
  const providers = [
    ...new Set([...STATUS_ARCHIVE_ERAS.map((e) => e.provider), ...lastRead.keys()]),
  ]
  const reach = new Map<string, [number, number][]>()
  for (const p of providers) {
    const intervals = copies
      .filter((c) => c.provider === p && c.status === 'parsed' && c.covers_from)
      .map((c): [number, number] => [
        Math.max(floor, Date.parse(c.covers_from!)),
        Date.parse(c.captured_at),
      ])
    const to = lastRead.get(p)
    if (to) {
      // Our first read listed the feed's newest incidents, like a copy: it reaches back to
      // the oldest start we hold.
      const starts = live.filter((i) => i.provider === p).map((i) => Date.parse(i.started_at))
      const first = liveFromOf(p)
      const from = Math.min(Date.parse(to), ...starts, ...(first ? [Date.parse(first)] : []))
      intervals.push([Math.max(floor, from), Date.parse(to)])
    }
    reach.set(p, union(intervals))
  }
  const ends = [...reach.values()].flat()
  const firstReach = Math.min(...ends.map(([a]) => a))
  const lastReach = Math.max(...ends.map(([, b]) => b))
  const months: string[] = []
  if (ends.length > 0) {
    for (let m = monthOf(isoOf(firstReach)); m <= monthOf(isoOf(lastReach)); m = nextMonth(m)) {
      months.push(m)
    }
  }

  const labs = providers.map((provider): Omit<IncidentMonthlyLab, 'display'> => {
    const merged = reach.get(provider)!
    const ours = live.filter((i) => i.provider === provider)
    const held = new Set(ours.map((i) => i.incident_id))
    const fromCopies = archived.filter((i) => i.provider === provider)
    const mine = [...ours, ...fromCopies.filter((i) => !held.has(i.incident_id))]
    const perMonth = new Map<string, number>()
    for (const i of mine) {
      const m = monthOf(isoOf(Date.parse(i.started_at)))
      perMonth.set(m, (perMonth.get(m) ?? 0) + 1)
    }
    const covered = months.map((m) => {
      const from = monthStart(m)
      const to = monthStart(nextMonth(m))
      return Math.round((overlap(merged, from, to) / (to - from)) * 1000) / 1000
    })
    const holes: { from: string; until: string }[] = []
    let cursor = floor
    for (const [a, b] of merged) {
      if (a - cursor >= DAY_MS) {
        holes.push({ from: isoOf(cursor).slice(0, 10), until: isoOf(a).slice(0, 10) })
      }
      cursor = Math.max(cursor, b)
    }
    const mineCopies = copies.filter((c) => c.provider === provider)
    const read = mineCopies
      .filter((c) => c.status === 'parsed')
      .map((c) => c.captured_at)
      .sort(byString)
    return {
      provider: provider as LabId,
      counts: months.map((m, i) => (covered[i]! > 0 ? (perMonth.get(m) ?? 0) : null)),
      covered,
      copies: read.length,
      skipped: mineCopies.length - read.length,
      incidents: mine.length,
      archived_incidents: fromCopies.length,
      first_copy: read[0] ?? null,
      last_copy: read.at(-1) ?? null,
      holes,
      live_from: liveFromOf(provider)?.slice(0, 10) ?? null,
      last_read: lastRead.get(provider) ?? null,
      feeds: STATUS_ARCHIVE_ERAS.filter((e) => e.provider === provider).map((e) => ({
        url: e.url,
        archive_url: `https://web.archive.org/web/*/${e.url}`,
      })),
    }
  })
  return { months, labs }
}

/** What the backfill has stored: every archived incident and every status copy. */
export async function readIncidentArchive(db: PipelineDb) {
  const [rows, copies] = await Promise.all([
    db
      .select({
        provider: tables.archivedIncidents.provider,
        incident_id: tables.archivedIncidents.incident_id,
        started_at: tables.archivedIncidents.started_at,
        components: tables.archivedIncidents.components,
      })
      .from(tables.archivedIncidents),
    db
      .select({
        provider: tables.archiveCaptures.provider,
        status: tables.archiveCaptures.status,
        captured_at: tables.archiveCaptures.captured_at,
        covers_from: tables.archiveCaptures.covers_from,
      })
      .from(tables.archiveCaptures)
      .where(eq(tables.archiveCaptures.axis, 'status')),
  ])
  return { rows, copies }
}

/**
 * The monthly incident history, or null while neither read holds anything. `live` is the
 * live query's own list (terminal-incidents.ts), and `counts` its filter, passed in so
 * this module needn't import the query that calls it.
 */
export function incidentMonthlyView(
  archive: Awaited<ReturnType<typeof readIncidentArchive>>,
  live: readonly IncidentStart[],
  lastRead: ReadonlyMap<string, string>,
  counts: (components: readonly string[]) => boolean,
): IncidentMonthlyView | null {
  const archived = archive.rows.filter((r) =>
    counts(
      (JSON.parse(r.components) as unknown[]).filter((c): c is string => typeof c === 'string'),
    ),
  )
  const { months, labs } = incidentMonthlySeries(archived, archive.copies, live, lastRead)
  if (months.length === 0) return null
  const display = (p: LabId) => PROVIDER_DISPLAY[p]
  return {
    months,
    labs: labs.map((l) => ({ ...l, display: display(l.provider) })),
    gaps: STATUS_ARCHIVE_GAPS.map((g) => ({ ...g, display: display(g.provider) })),
    not_covered: STATUS_ARCHIVE_NOT_COVERED.map((n) => ({ ...n, display: display(n.provider) })),
    method: INCIDENT_MONTHS_METHOD,
  }
}
