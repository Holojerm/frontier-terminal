// The disclosures axis: each lab's own index of misalignment reports and
// notices, the dates printed on each report's page, and each report's days from
// discovery to publication. Read-only over `entities` and `changes`; split out
// like terminal-rankings.ts so the pure half (summarizeDisclosures) is tested
// without a database.
//
// It measures disclosure practice, so nothing here ranks labs on a count: a lab
// with no index carries the audit's reason (sources.yaml `cut`) instead of a zero.
//
// The publication date a lag is measured to is, in order:
//   printed       the report page's own "Disclosure date" line;
//   first_listed  the earliest date the index has printed beside the entry
//                 across every observation held (the current row plus every
//                 before/after in the change log). The index date moves on
//                 revision, so the earliest seen is closest to the day it went up.

import { eq, inArray } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { printedDate } from '#layers/core/server/pipeline/parsers/html-text'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

type EntryBase = Omit<DisclosureView, 'timeline_status' | 'timeline'>

export interface TimelineObservation extends Prov {
  provider: string
  entry_id: string
  title: string
  model: string | null
  observed_during: string | null
  lines: { label: string; value: string }[]
  discovered_on: string | null
  disclosed_on: string | null
}

export function entryFromPayload(
  base: { entity_key: string; provider: string; source_url: string; fetched_at: string },
  p: Json,
): EntryBase | null {
  const kind = p.kind === 'report' || p.kind === 'notice' ? p.kind : null
  const entry_id = str(p.entry_id)
  const title = str(p.title)
  const summary = str(p.summary)
  const listed_on = str(p.listed_on)
  const entry_url = str(p.entry_url)
  if (!kind || !entry_id || !title || !summary || !listed_on || !entry_url) return null
  return {
    entity_key: base.entity_key,
    provider: base.provider as LabId,
    kind,
    entry_id,
    title,
    summary,
    model: str(p.model),
    observed_during: str(p.observed_during),
    listed_on,
    entry_url,
    source_url: base.source_url,
    fetched_at: base.fetched_at,
  }
}

export function timelineFromPayload(
  base: { provider: string; source_url: string; fetched_at: string },
  p: Json,
): TimelineObservation | null {
  const entry_id = str(p.entry_id)
  const title = str(p.title)
  if (!entry_id || !title || !Array.isArray(p.lines)) return null
  const lines = p.lines.flatMap((l) => {
    if (typeof l !== 'object' || l === null || Array.isArray(l)) return []
    const label = str((l as Json).label)
    const value = str((l as Json).value)
    return label && value ? [{ label, value }] : []
  })
  const date = (v: unknown) => {
    const s = str(v)
    return s && ISO_DATE.test(s) ? s : null
  }
  return {
    provider: base.provider,
    entry_id,
    title,
    model: str(p.model),
    observed_during: str(p.observed_during),
    lines,
    discovered_on: date(p.discovered_on),
    disclosed_on: date(p.disclosed_on),
    source_url: base.source_url,
    fetched_at: base.fetched_at,
  }
}

const DISCOVERY_LABELS = new Set(['discovery', 'discovered', 'discovery date'])
const LEADING_DATE = /^(by\s+)?([A-Za-z]{3,9}\.? \d{1,2}, \d{4})/i

/**
 * The discovery date a report page states when the parser found no single date: the first
 * date on its discovery line, as "first_stated" ("Aug 20, 2026 (initial reports)", "Oct 3,
 * 2026 (Sol); Oct 6, 2026 (Astra)") or "by" when the page bounds it ("By Aug 13, 2026").
 */
export function statedDiscovery(t: Pick<TimelineObservation, 'discovered_on' | 'lines'>): {
  on: string | null
  basis: DisclosureTimeline['discovered_basis']
} {
  if (t.discovered_on) return { on: t.discovered_on, basis: 'printed' }
  for (const l of t.lines) {
    if (!DISCOVERY_LABELS.has(l.label.trim().toLowerCase())) continue
    const m = l.value.trim().match(LEADING_DATE)
    const on = m ? printedDate(m[2]!) : null
    if (on) return { on, basis: m![1] ? 'by' : 'first_stated' }
  }
  return { on: null, basis: null }
}

/** Whole calendar days from one ISO date to another; null if either is missing or the order is reversed. */
export function daysBetween(from: string | null, to: string | null): number | null {
  if (!from || !to) return null
  const days = Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  )
  return Number.isFinite(days) && days >= 0 ? days : null
}

const sameTitle = (a: string, b: string) =>
  a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

const timelineKey = (provider: string, entryId: string) => `${provider}:${entryId}`

/**
 * Join each index entry to its report page's dates. `firstListed` maps
 * `<provider>:<entry_id>` to the earliest listed_on the store has seen.
 */
export function joinDisclosures(
  entries: readonly EntryBase[],
  timelines: readonly TimelineObservation[],
  firstListed: ReadonlyMap<string, string>,
): DisclosureView[] {
  const byKey = new Map(timelines.map((t) => [timelineKey(t.provider, t.entry_id), t]))
  const views = entries.map((e): DisclosureView => {
    if (e.kind === 'notice') return { ...e, timeline_status: 'not_applicable', timeline: null }
    const t = byKey.get(timelineKey(e.provider, e.entry_id))
    if (!t) return { ...e, timeline_status: 'not_fetched', timeline: null }
    if (!sameTitle(t.title, e.title))
      return { ...e, timeline_status: 'title_mismatch', timeline: null }
    const listed = firstListed.get(timelineKey(e.provider, e.entry_id)) ?? e.listed_on
    const disclosed_on = t.disclosed_on ?? listed
    const discovered = statedDiscovery(t)
    const timeline: DisclosureTimeline = {
      lines: t.lines,
      discovered_on: discovered.on,
      discovered_basis: discovered.basis,
      disclosed_on,
      disclosed_basis: t.disclosed_on ? 'printed' : 'first_listed',
      days_to_disclosure: daysBetween(discovered.on, disclosed_on),
      source_url: t.source_url,
      fetched_at: t.fetched_at,
    }
    // The index no longer prints the scope line; the report page does.
    return {
      ...e,
      model: e.model ?? t.model,
      observed_during: e.observed_during ?? t.observed_during,
      timeline_status: 'ok',
      timeline,
    }
  })
  // Newest listed first; reports before notices on the same day; key breaks ties.
  return views.sort((a, b) =>
    a.listed_on !== b.listed_on
      ? byString(b.listed_on, a.listed_on)
      : a.kind !== b.kind
        ? byString(b.kind, a.kind)
        : byString(a.entity_key, b.entity_key),
  )
}

export interface DisclosureRegistry {
  caveatOf: (sourceId: string) => string | null
  reasonOf: (cutId: string) => string | null
  sourceRef: (sourceId: string) => SourceRef | null
}

export function summarizeDisclosures(
  entries: readonly DisclosureView[],
  registry: DisclosureRegistry,
): DisclosureProviderView[] {
  return PROVIDER_ORDER.map((provider): DisclosureProviderView => {
    const backing = DISCLOSURE_SOURCES[provider]
    const display = PROVIDER_DISPLAY[provider]
    if ('cut_id' in backing) {
      // An honest cut, never a fabricated zero (sources.yaml `cut.<lab>-disclosures`).
      return {
        provider,
        display,
        feed: 'no_public_feed',
        gap: cutGap(backing),
        reason:
          registry.reasonOf(backing.cut_id) ??
          `${display} publishes no misalignment disclosure index.`,
        caveat: null,
        reports: 0,
        notices: 0,
        median_days_to_disclosure: null,
        timed_reports: 0,
        unread_reports: 0,
        sources: [],
      }
    }
    const mine = entries.filter((e) => e.provider === provider)
    const lags = mine.flatMap((e) =>
      e.timeline?.days_to_disclosure != null ? [e.timeline.days_to_disclosure] : [],
    )
    const ref = registry.sourceRef(backing.source_id)
    return {
      provider,
      display,
      feed: mine.length > 0 ? 'ok' : 'no_rows',
      reason: null,
      caveat: registry.caveatOf(backing.source_id),
      reports: mine.filter((e) => e.kind === 'report').length,
      notices: mine.filter((e) => e.kind === 'notice').length,
      median_days_to_disclosure: median(lags),
      timed_reports: lags.length,
      unread_reports: mine.filter(
        (e) =>
          e.kind === 'report' &&
          (e.timeline_status === 'not_fetched' || e.timeline_status === 'title_mismatch'),
      ).length,
      sources: ref ? [ref] : [],
    }
  })
}

/** The earliest listed_on per entry across the current rows and every change row. */
export function earliestListed(
  observations: readonly { provider: string; payload: Json | null }[],
): Map<string, string> {
  const out = new Map<string, string>()
  for (const { provider, payload } of observations) {
    if (!payload) continue
    const id = str(payload.entry_id)
    const listed = str(payload.listed_on)
    if (!id || !listed || !ISO_DATE.test(listed)) continue
    const key = timelineKey(provider, id)
    const held = out.get(key)
    if (!held || listed < held) out.set(key, listed)
  }
  return out
}

export async function queryDisclosures(
  db: PipelineDb,
  ctx: QueryContext,
): Promise<DisclosuresData> {
  const [rows, changes, stamps] = await Promise.all([
    db
      .select()
      .from(tables.entities)
      .where(inArray(tables.entities.entity_type, ['disclosure', 'disclosure_timeline'])),
    db
      .select({
        provider: tables.changes.provider,
        before_json: tables.changes.before_json,
        after_json: tables.changes.after_json,
      })
      .from(tables.changes)
      .where(eq(tables.changes.entity_type, 'disclosure')),
    sourceReads(db).then((r) => r.cited),
  ])

  const entries: EntryBase[] = []
  const timelines: TimelineObservation[] = []
  const observations: { provider: string; payload: Json | null }[] = []
  for (const row of rows) {
    const payload = parseJson(row.payload)
    if (!payload) continue
    if (row.entity_type === 'disclosure') {
      const entry = entryFromPayload(row, payload)
      if (entry) entries.push(entry)
      observations.push({ provider: row.provider, payload })
    } else {
      const t = timelineFromPayload(row, payload)
      if (t) timelines.push(t)
    }
  }
  for (const c of changes) {
    observations.push({ provider: c.provider, payload: parseJson(c.before_json) })
    observations.push({ provider: c.provider, payload: parseJson(c.after_json) })
  }

  const views = joinDisclosures(entries, timelines, earliestListed(observations))
  const providers = summarizeDisclosures(views, {
    caveatOf: (id) => ctx.registry.sources.find((s) => s.source_id === id)?.caveat ?? null,
    reasonOf: (id) => ctx.registry.cuts.find((c) => c.id === id)?.reason ?? null,
    sourceRef: (id) => {
      const stamp = stamps.get(id)
      return stamp ? { source_id: id, label: labelOf(id).label, ...stamp } : null
    },
  })

  return {
    as_of: ctx.as_of,
    computed_at: ctx.now().toISOString(),
    providers,
    entries: views,
  }
}

/** One lab's slice of the cached all-lab payload, for `?lab=` (layers/core/server/utils/lab-query.ts). */
export function disclosuresForLab(data: DisclosuresData, lab: LabId): DisclosuresData {
  return {
    ...data,
    providers: data.providers.filter((p) => p.provider === lab),
    entries: data.entries.filter((e) => e.provider === lab),
  }
}
