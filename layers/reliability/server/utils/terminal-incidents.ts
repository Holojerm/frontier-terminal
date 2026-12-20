// Status-page incidents over the trailing windows, and the monthly history that
// joins them to the archived copies from before the live lanes (terminal-incident-months.ts).

import { count, eq, max } from 'drizzle-orm'

import * as tables from '#server/db/schema'

// ---- incidents (capacity strain) -------------------------------------------

export const INCIDENT_WINDOW_DAYS = 30
export const INCIDENT_HISTORY_DAYS = 90

function incidentFromPayload(
  base: {
    entity_key: string
    source_id: string
    provider: string
    source_url: string
    fetched_at: string
  },
  payload: Json,
): IncidentView | null {
  const incident_id = str(payload.incident_id)
  const title = str(payload.title)
  const started_at = str(payload.started_at)
  const incident_url = str(payload.incident_url)
  if (!incident_id || !title || !started_at || !incident_url) return null
  const components = Array.isArray(payload.components)
    ? payload.components.filter((c): c is string => typeof c === 'string')
    : []
  return {
    entity_key: base.entity_key,
    source_id: base.source_id,
    provider: base.provider as LabId,
    incident_id,
    title,
    impact: str(payload.impact),
    status: str(payload.status) ?? '?',
    started_at,
    resolved_at: str(payload.resolved_at),
    components,
    incident_url,
    source_url: base.source_url,
    fetched_at: base.fetched_at,
  }
}

/**
 * SpaceXAI's status page carries Cursor's "Third-party Model Providers"
 * component, which posts other labs' outages as seen through Cursor ("Degraded
 * Gemini 4 Carbon", "Elevated errors for Claude Sonnet 5.5"). Those are not
 * xAI's capacity: an incident filed only under that component counts for no
 * lab. One that also names an xAI component still counts.
 */
const THIRD_PARTY_COMPONENT = /^third-party model/i

export function isThirdPartyOnly(components: readonly string[]): boolean {
  return components.length > 0 && components.every((c) => THIRD_PARTY_COMPONENT.test(c))
}

/** Newest started_at first; id breaks ties so the order is total. */
const newestFirst = (a: IncidentView, b: IncidentView) =>
  a.started_at === b.started_at
    ? byString(a.entity_key, b.entity_key)
    : a.started_at < b.started_at
      ? 1
      : -1

/** One set of incidents' two windows back from `windowTo`, what is open, and where they begin. */
function windowsOf(rows: readonly IncidentView[], windowTo: string) {
  const startedMs = (i: IncidentView) => Date.parse(i.started_at)
  const toMs = Date.parse(windowTo)
  const lastFrom = toMs - INCIDENT_WINDOW_DAYS * DAY_MS
  const priorFrom = toMs - 2 * INCIDENT_WINDOW_DAYS * DAY_MS
  const inLast = rows.filter((i) => startedMs(i) > lastFrom && startedMs(i) <= toMs)
  return {
    last_window: inLast.length,
    prior_window: rows.filter((i) => startedMs(i) > priorFrom && startedMs(i) <= lastFrom).length,
    // Every incident overlapping the window counts its time inside it, not just those started in it.
    minutes_open_last_window: minutesWithIncidentOpen(rows, lastFrom, toMs),
    median_minutes_last_window: medianIncidentMinutes(inLast),
    open: rows.filter(isIncidentOpen),
    coverage_from: rows.map((i) => i.started_at).sort(byString)[0] ?? null,
  }
}

/**
 * Incident counts are windows over the vendor's `started_at`, anchored to each lab's own
 * feed (its last successful read), not the reader's clock: with one shared anchor, a feed
 * that stopped reading counted a window it never saw as quiet. Each provider ships its
 * anchor (window_to) so the claim is checkable, and reports where its held history begins:
 * a Statuspage feed is a rolling window, so the prior-30-day count is partial until the
 * pipeline has polled through it, and the UI says so instead of printing a low number.
 */
export async function queryIncidents(db: PipelineDb, ctx: QueryContext): Promise<IncidentsData> {
  const [entities, stamps, archive] = await Promise.all([
    db.select().from(tables.entities).where(eq(tables.entities.entity_type, 'incident')),
    sourceReads(db).then((r) => r.cited),
    readIncidentArchive(db),
  ])

  const anchors = Object.values(INCIDENT_SOURCES)
    .flatMap((b) => ('source_id' in b ? [stamps.get(b.source_id)?.fetched_at] : []))
    .filter((at): at is string => at !== undefined)
    .sort(byString)
  // The list and a feed with no read yet count back from the freshest anchor.
  const windowTo = anchors.at(-1) ?? ctx.now().toISOString()
  const historyFrom = Date.parse(windowTo) - INCIDENT_HISTORY_DAYS * DAY_MS

  const all: IncidentView[] = []
  for (const e of entities) {
    const payload = parseJson(e.payload)
    const view = payload && incidentFromPayload(e, payload)
    if (view && !isThirdPartyOnly(view.components)) all.push(view)
  }
  all.sort(newestFirst)

  const providers: IncidentProviderView[] = []
  const lastRead = new Map<string, string>()
  for (const provider of PROVIDER_ORDER) {
    const backing = INCIDENT_SOURCES[provider]
    if ('cut_id' in backing) {
      // An audited cut, never a fabricated zero (sources.yaml `cut.<lab>-status`).
      providers.push({
        provider,
        display: PROVIDER_DISPLAY[provider],
        feed: 'no_public_feed',
        gap: cutGap(backing),
        reason:
          cutReason(ctx, backing.cut_id) ??
          `No public status feed is reachable for ${PROVIDER_DISPLAY[provider]}.`,
        caveat: null,
        window_to: null,
        last_window: 0,
        prior_window: 0,
        minutes_open_last_window: 0,
        median_minutes_last_window: null,
        open: [],
        coverage_from: null,
        sources: [],
      })
      continue
    }
    const sourceId = backing.source_id
    const rows = all.filter((i) => i.provider === provider)
    const stamp = stamps.get(sourceId)
    if (stamp) lastRead.set(provider, stamp.fetched_at)
    const ownTo = stamp?.fetched_at ?? windowTo
    const sources: SourceRef[] = stamp
      ? [{ source_id: sourceId, label: labelOf(sourceId).label, ...stamp }]
      : []
    providers.push({
      provider,
      display: PROVIDER_DISPLAY[provider],
      feed: rows.length > 0 ? 'ok' : 'no_rows',
      reason: null,
      caveat: ctx.registry.sources.find((s) => s.source_id === sourceId)?.caveat ?? null,
      window_to: ownTo,
      ...windowsOf(rows, ownTo),
      sources,
    })
  }

  /** Per lab, the earliest start among its incidents that name any component. */
  const componentsFrom = new Map<LabId, string>()
  for (const i of all) {
    if (i.components.length === 0) continue
    const first = componentsFrom.get(i.provider)
    if (first === undefined || i.started_at < first) componentsFrom.set(i.provider, i.started_at)
  }
  // A component row counts back from its lab's anchor, over the lab's incidents it is given.
  const componentRow = (
    def: { key: string; provider: LabId; display: string },
    rows: readonly IncidentView[],
    names: readonly string[],
  ): IncidentProductView => {
    const lab = providers.find((p) => p.provider === def.provider)
    return {
      key: def.key,
      provider: def.provider,
      display: def.display,
      components: [...new Set(names)].sort(byString),
      window_to: lab?.window_to ?? null,
      ...windowsOf(rows, lab?.window_to ?? windowTo),
      coverage_from: componentsFrom.get(def.provider) ?? null,
      sources: lab?.sources ?? [],
    }
  }
  const named = (def: StatusProduct) => {
    const rows = all.filter((i) => filedUnder(def, i))
    return [rows, rows.flatMap((i) => i.components.filter((c) => def.pattern.test(c)))] as const
  }
  const products = STATUS_PRODUCTS.map((p) => componentRow(p, ...named(p)))
  const surfaces: IncidentSurfaceView[] = SURFACE_LABS.flatMap((provider) => {
    const from = componentsFrom.get(provider)
    return [
      ...STATUS_SURFACES.filter((s) => s.provider === provider).map((s) => ({
        ...componentRow(s, ...named(s)),
        surface: s.surface,
        group: s.group,
      })),
      {
        ...componentRow(
          { key: `${provider}-none`, provider, display: 'No group named' },
          // Before the lab's incidents carried components, none could name a group.
          all.filter(
            (i) =>
              i.provider === provider &&
              from !== undefined &&
              i.started_at >= from &&
              inNoSurface(i),
          ),
          [],
        ),
        surface: 'none' as const,
        group: null,
      },
    ]
  })

  return {
    ...stampOf(ctx),
    window_to: windowTo,
    window_days: INCIDENT_WINDOW_DAYS,
    history_days: INCIDENT_HISTORY_DAYS,
    providers,
    products,
    surfaces,
    incidents: all.filter((i) => Date.parse(i.started_at) > historyFrom),
    monthly: incidentMonthlyView(
      archive,
      all,
      lastRead,
      (components) => !isThirdPartyOnly(components),
    ),
  }
}

/** The cache variant: a backfill write changes the payload without moving the poll stamp. */
export async function incidentArchiveStamp(db: PipelineDb): Promise<string> {
  const [row] = await db
    .select({ at: max(tables.archiveCaptures.fetched_at), n: count() })
    .from(tables.archiveCaptures)
    .where(eq(tables.archiveCaptures.axis, 'status'))
  return row?.n ? `archive:${row.n}:${row.at}` : ''
}
