// The alert list as it is published: an index every filter and cursor is answered from, and the
// alerts themselves in chunks of ALERTS_PER_CHUNK, so a page loads the index and the chunks it
// shows, not every alert there has been.
//
// Chunks count from the oldest alert, so a new one changes the last chunk and no other.

export const ALERTS_PER_CHUNK = 100
export const ALERT_INDEX_FILE = 'index'
/** Files the permalinks are spread over (published.ts › sharded). */
export const ALERT_SHARDS = 64

type AlertCite = Pick<ChangeView, 'provider' | 'entity_type' | 'labs' | 'company'>

export interface AlertIndexRow {
  id: string
  created_at: string
  severity: AlertSeverity
  /** True when the list hides it (shared/utils/alert-repeats.ts). */
  repeat?: true
  /** What its cited rows are about, each combination once. */
  cites: AlertCite[]
}

export interface AlertIndex extends Stamp {
  /** Newest first, in the list's order. */
  rows: AlertIndexRow[]
}

const citeOf = ({ provider, entity_type, labs, company }: AlertCite): AlertCite => ({
  provider,
  entity_type,
  ...(labs ? { labs } : {}),
  ...(company ? { company } : {}),
})

/** The index and the chunks, from every alert newest first. */
export function alertFiles(
  alerts: readonly AlertView[],
  repeats: ReadonlySet<string>,
  stamp: Stamp,
): Record<string, AlertIndex | AlertView[]> {
  const index: AlertIndex = {
    ...stamp,
    rows: alerts.map((a) => ({
      id: a.id,
      created_at: a.created_at,
      severity: a.severity,
      ...(repeats.has(a.id) ? { repeat: true as const } : {}),
      cites: [
        ...new Map(a.changes.map(citeOf).map((cite) => [JSON.stringify(cite), cite])).values(),
      ],
    })),
  }
  const files: Record<string, AlertIndex | AlertView[]> = { [ALERT_INDEX_FILE]: index }
  const oldestFirst = [...alerts].reverse()
  for (let i = 0; i < oldestFirst.length; i += ALERTS_PER_CHUNK) {
    files[String(i / ALERTS_PER_CHUNK)] = oldestFirst.slice(i, i + ALERTS_PER_CHUNK)
  }
  return files
}

const isOlder = (row: AlertIndexRow, cursor: AlertCursor) =>
  row.created_at < cursor.created_at || (row.created_at === cursor.created_at && row.id > cursor.id)

/** One page of the list, read with `file` from the published chunks it falls in. */
export async function alertPage(
  index: AlertIndex,
  limit: number,
  tier: AlertTierFilter,
  filter: AlertFilter,
  file: (key: string) => Promise<AlertView[] | null>,
): Promise<AlertsData> {
  const severities = tier === 'all' ? null : new Set<string>(severitiesOf(tier))
  const filtered = Boolean(filter.lab || filter.topic || filter.company)
  const matching = index.rows
    .map((row, i) => ({ row, chunk: Math.floor((index.rows.length - 1 - i) / ALERTS_PER_CHUNK) }))
    .filter(
      ({ row }) =>
        (!severities || severities.has(row.severity)) &&
        (!filtered || row.cites.some((cite) => rowMatches(cite, filter))),
    )
  const { cursor } = filter
  const after = cursor ? matching.filter(({ row }) => isOlder(row, cursor)) : matching
  const page = after.slice(0, limit)
  const last = page.at(-1)
  const chunks = await Promise.all(
    [...new Set(page.map((p) => p.chunk))].map(async (chunk) => {
      const alerts = await file(String(chunk))
      if (!alerts) throw new Error(`alerts chunk ${chunk} is not published`)
      return alerts
    }),
  )
  const views = new Map(chunks.flat().map((alert) => [alert.id, alert]))
  return {
    as_of: index.as_of,
    computed_at: index.computed_at,
    tier,
    // The cursor is the page's last stored row, so hiding a repeat never skips an alert.
    rows: page.flatMap(({ row }) => (row.repeat ? [] : (views.get(row.id) ?? []))),
    total: matching.filter(({ row }) => !row.repeat).length,
    next_cursor: after.length > limit && last ? formatAlertCursor(last.row) : null,
  }
}

/** A page of the published list, as it is served. */
export async function publishedAlerts(
  set: PublishedSet,
  limit: number,
  tier: AlertTierFilter,
  filter: AlertFilter = {},
): Promise<AlertsData> {
  const index = await set.file<AlertIndex>('alerts', ALERT_INDEX_FILE)
  if (!index) throw new Error('the alert index is not published')
  return served(
    await alertPage(index, limit, tier, filter, (key) => set.file<AlertView[]>('alerts', key)),
  )
}
