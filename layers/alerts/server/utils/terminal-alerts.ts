// The movement band, the alert feed and its permalinks, and the overview
// that leads with both.

import { and, asc, desc, eq, gt, gte, inArray, lt, ne, or, sql } from 'drizzle-orm'

import { count as countLabel } from '#layers/core/shared/utils/terminal-format'

import * as tables from '#server/db/schema'
import { readRepeatIds, repeatIds } from '../pipeline/stored-repeats'
import { attributionMaps, changeAttribution, type AttributionMaps } from './alert-attribution'

// ---- movement (the signal band) ---------------------------------------------

export const MOVEMENT_WINDOW_HOURS = 24

type BandAxis = keyof Omit<MovementSummary['recent'], 'total'>

// The band has no revenue or exposure bucket: both are read off the filings
// the SEC bucket counts. Rankings are not events (isEvent below), and compute
// has none: the band counts what the labs themselves did, and a GPU rental
// median is the market around them.
const BAND_OF: Readonly<Record<AlertAxis, BandAxis | null>> = {
  pricing: 'pricing',
  hiring: 'hiring',
  sec: 'sec',
  revenue: 'sec',
  incidents: 'incidents',
  disclosures: 'disclosures',
  demand: null,
  exposure: 'sec',
  compute: null,
  // A company's bond sale is the market's price on its credit, not something a lab did.
  credit: null,
}

/**
 * The band bucket of each change entity type, derived from the shared axis map so a new
 * entity type is counted the moment it has an axis. A hand-kept copy missed six SEC types,
 * and the band's total counted changes no axis showed.
 */
export const AXIS_OF: Readonly<Record<string, BandAxis>> = Object.fromEntries(
  Object.entries(ENTITY_AXIS).flatMap(([type, axis]) => {
    const band = BAND_OF[axis]
    return band ? [[type, band]] : []
  }),
)

// Ranking rows are a daily series (~50 new rows a day), not events, so they are out of
// "what moved" entirely, the window's anchor included (else a ranking tick would pull the
// 24h window past a price change from the day before). Same exclusion as the judge's
// pending query (layers/core/server/pipeline/judge/pending.ts › JUDGE_EXCLUDED_ENTITY_TYPES).
const NOT_AN_EVENT = 'ranking'
const isEvent = () => ne(tables.changes.entity_type, NOT_AN_EVENT)

/**
 * Reported window: 24h back from the NEWEST detection, not the reader's clock, so a
 * terminal opened on Monday still says what moved on Friday; the window's start ships with
 * the number. window_from comes from the same max() the counts filter on.
 */
export async function queryMovement(db: PipelineDb): Promise<MovementSummary> {
  // The count from row_counts and the newest detection as one index seek per
  // entity type: max() and count(*) over the events read the whole log.
  const [types, [newest]] = await Promise.all([
    countsByKey(db, 'changes'),
    db.all<{ latest: string | null }>(
      sql`select max((select c.detected_at from changes c indexed by changes_type_detected_idx
          where c.entity_type = rc.key order by c.detected_at desc limit 1)) as latest
        from row_counts rc
        where rc.table_name = 'changes' and rc.n > 0 and rc.key <> ${NOT_AN_EVENT}`,
    ),
  ])
  let totalChanges = 0
  for (const [type, n] of types) if (type !== NOT_AN_EVENT) totalChanges += n
  const latest = newest?.latest ?? null

  const recent = { pricing: 0, hiring: 0, sec: 0, incidents: 0, disclosures: 0, total: 0 }
  let windowFrom: string | null = null
  if (latest !== null && totalChanges > 0) {
    windowFrom = new Date(Date.parse(latest) - MOVEMENT_WINDOW_HOURS * 3_600_000).toISOString()
    // datetime() on both sides: stored stamps may or may not carry milliseconds, and a
    // plain string compare between the spellings is right only by accident. datetime()
    // hides the column from every index, so a plain compare against the window start cut to
    // the second goes first: it drops nothing the exact test keeps and bounds the read to
    // the window (else the whole log, 21k rows a call). The index is named because the
    // planner otherwise walks all of changes_type_detected_idx for the GROUP BY entity_type.
    const inWindow = await db.all<{ entity_type: string; n: number }>(
      sql`select ${tables.changes.entity_type} as entity_type, count(*) as n
        from ${tables.changes} indexed by changes_detected_id_idx
        where ${and(
          isEvent(),
          gte(tables.changes.detected_at, windowFrom.slice(0, 19)),
          sql`datetime(${tables.changes.detected_at}) >= datetime(${windowFrom})`,
        )}
        group by ${tables.changes.entity_type}`,
    )
    // The total is the sum of the axes the band prints, never more.
    for (const row of inWindow) {
      const axis = AXIS_OF[row.entity_type]
      if (!axis) continue
      recent[axis] += row.n
      recent.total += row.n
    }
  }

  const perSource = await db
    .select({ n: tables.sourceStats.snapshot_count })
    .from(tables.sourceStats)
    .where(sql`${tables.sourceStats.snapshot_count} > 0`)

  return {
    latest_detected_at: latest,
    window_from: windowFrom,
    window_hours: MOVEMENT_WINDOW_HOURS,
    recent,
    total_changes: totalChanges,
    sources_total: perSource.length,
    sources_not_yet_compared: perSource.filter((s) => s.n === 1).length,
  }
}

// ---- alerts ----------------------------------------------------------------

function summarize(entityType: string, payload: Json | null): string {
  if (!payload) return '(payload unreadable)'
  if (entityType === 'model') {
    const slug = str(payload.model_slug) ?? '?'
    const tier = str(payload.tier)
    const input = num(payload.input_per_mtok)
    const output = num(payload.output_per_mtok)
    // A side the page lists no price for is left out, never printed as a dash.
    const sides = [
      ...(input === null ? [] : [`${money(input)} in`]),
      ...(output === null ? [] : [`${money(output)} out`]),
    ]
    const price = sides.length ? `${sides.join(' / ')} per Mtok` : 'no published price'
    return `${slug}${tier ? ` (${tier})` : ''} — ${price}`
  }
  if (entityType === 'job') {
    const parts = [str(payload.title) ?? '?', str(payload.department), str(payload.location)]
    return parts.filter((p): p is string => Boolean(p)).join(' · ')
  }
  if (entityType === 'filing') {
    const names = Array.isArray(payload.display_names) ? payload.display_names : []
    const filer = str(names[0]) ?? str(payload.whitelist_cik) ?? '?'
    return [str(payload.form) ?? '?', filer, str(payload.file_date)]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'incident') {
    const parts = [
      str(payload.title) ?? '?',
      str(payload.impact),
      payload.resolved_at === null &&
      isIncidentOpen({ resolved_at: null, status: str(payload.status) })
        ? 'open'
        : str(payload.status),
    ]
    return parts.filter((p): p is string => Boolean(p)).join(' · ')
  }
  if (entityType === 'disclosure') {
    return [str(payload.kind) ?? '?', str(payload.title) ?? '?', str(payload.model)]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'disclosure_timeline') {
    return [
      str(payload.title) ?? '?',
      `discovered ${str(payload.discovered_on) ?? 'not stated'}`,
      str(payload.disclosed_on) ? `disclosed ${str(payload.disclosed_on)}` : null,
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'ranking') {
    const tokens = num(payload.total_tokens)
    return `${str(payload.model_permaslug) ?? '?'} · ${str(payload.date) ?? '?'} · ${tokens === null ? '?' : countLabel(tokens)} tokens`
  }
  if (entityType === 'recommendation') {
    const verdict =
      payload.present === false
        ? 'vendor sentence no longer on the page'
        : 'vendor sentence on the page'
    return `${str(payload.class) ?? '?'} → ${str(payload.model_slug) ?? '?'} · ${verdict}`
  }
  if (entityType === 'filer') {
    return [
      str(payload.name) ?? '?',
      `CIK ${str(payload.cik) ?? '?'}`,
      `resolved from ${str(payload.resolved_form) ?? '?'} ${str(payload.resolved_file_date) ?? ''}`.trim(),
    ].join(' · ')
  }
  if (entityType === 'report_deadline') {
    const deadline = str(payload.extended_due_date) ?? str(payload.due_date) ?? '?'
    return [
      str(payload.name) ?? '?',
      `${str(payload.form) ?? '?'} for the period ended ${str(payload.period_end) ?? '?'}`,
      `due ${deadline}`,
      str(payload.status)?.replace('_', ' '),
      str(payload.filed_date) ? `filed ${str(payload.filed_date)}` : null,
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'offering') {
    const low = num(payload.price_low)
    const high = num(payload.price_high)
    const price = num(payload.price)
    const amendment = num(payload.amendment_no)
    return [
      str(payload.entity_name) ?? '?',
      `${str(payload.form) ?? '?'}${amendment === null ? '' : ` (Amendment No. ${amendment})`}`,
      price !== null
        ? `priced at ${money(price)}`
        : low !== null && high !== null
          ? `range ${money(low)}–${money(high)}`
          : 'range blank',
      str(payload.symbol),
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'statement') {
    const lines = Array.isArray(payload.lines) ? payload.lines : []
    return [
      str(payload.entity_name) ?? '?',
      str(payload.form),
      `statement of operations ${str(payload.start) ?? '?'} → ${str(payload.end) ?? '?'}`,
      `${lines.length} lines`,
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'commitment') {
    return [
      str(payload.entity_name) ?? '?',
      str(payload.form),
      `${String(payload.schedule ?? '?').replace(/_/g, ' ')}${str(payload.as_of) ? ` as of ${str(payload.as_of)}` : ''}`,
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'concentration') {
    const customers = Array.isArray(payload.customers) ? payload.customers.length : 0
    return [
      str(payload.entity_name) ?? '?',
      str(payload.form),
      `${payload.basis === 'accounts_receivable' ? 'receivables' : 'revenue'} concentration · ${customers} customers at 10% or more`,
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'equity_sales') {
    const sales = Array.isArray(payload.sales) ? payload.sales.length : 0
    return [str(payload.entity_name) ?? '?', str(payload.form), `${sales} preferred-stock sales`]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'shares') {
    return [str(payload.entity_name) ?? '?', str(payload.form), 'share counts in “The Offering”']
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'risk_factors') {
    const sections = Array.isArray(payload.sections) ? payload.sections : []
    const headings = sections.reduce(
      (n: number, s: unknown) =>
        n +
        (typeof s === 'object' &&
        s !== null &&
        Array.isArray((s as { headings?: unknown }).headings)
          ? (s as { headings: unknown[] }).headings.length
          : 0),
      0,
    )
    return [str(payload.entity_name) ?? '?', str(payload.form), `${headings} risk-factor headings`]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'revenue') {
    const val = num(payload.val)
    return [
      str(payload.entity_name) ?? str(payload.cik) ?? '?',
      str(payload.tag),
      `${str(payload.start) ?? '?'} → ${str(payload.end) ?? '?'}`,
      val === null ? '?' : `USD ${countLabel(val)}`,
      str(payload.form),
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  if (entityType === 'gpu_price') {
    const median = num(payload.median)
    const providers = str(payload.providers)?.split(', ').length ?? null
    return [
      `${str(payload.gpu) ?? '?'} rental median`,
      median === null ? '?' : `${money(median)} per GPU-hour`,
      providers === null ? null : `${providers} providers`,
      str(payload.as_of),
    ]
      .filter((p): p is string => Boolean(p))
      .join(' · ')
  }
  // The observation rules store the line themselves, built from the same row's figures.
  if (
    [
      'adoption_series',
      'data_center',
      'rate_limit',
      'pay_band',
      'capability',
      'token_claim',
      'deal_score',
      'revenue_score',
      'supplier_passage',
    ].includes(entityType)
  ) {
    return str(payload.summary) ?? entityType
  }
  return entityType
}

function toChangeView(row: typeof tables.changes.$inferSelect, maps: AttributionMaps): ChangeView {
  const before = parseJson(row.before_json)
  const after = parseJson(row.after_json)
  const who = changeAttribution(row.entity_type, row.provider, after ?? before, maps)
  return {
    id: row.id,
    entity_key: row.entity_key,
    entity_type: row.entity_type as ChangeView['entity_type'],
    provider: row.provider as ProviderId,
    change_type: row.change_type as ChangeView['change_type'],
    detected_at: row.detected_at,
    summary: summarize(row.entity_type, after ?? before),
    diff: row.change_type === 'modified' ? fieldDiff(before, after) : [],
    // Only where they say something the provider doesn't: a hiring alert cites 150 rows.
    ...(row.provider === 'other' && who.labs.length ? { labs: who.labs } : {}),
    ...(who.company ? { company: who.company } : {}),
    source_url: row.source_url,
    fetched_at: row.fetched_at,
  }
}

/** The permalink's reading of a change: the whole record, both sides. */
function toChangeDetail(
  row: typeof tables.changes.$inferSelect,
  maps: AttributionMaps,
): ChangeDetailView {
  return {
    ...toChangeView(row, maps),
    fields: fieldTable(parseJson(row.before_json), parseJson(row.after_json)),
  }
}

async function changesById<T>(
  db: PipelineDb,
  ids: readonly string[],
  view: (row: typeof tables.changes.$inferSelect) => T,
): Promise<Map<string, T>> {
  const rows = await db.select().from(tables.changes).where(inIds(tables.changes.id, ids))
  return new Map(rows.map((row) => [row.id, view(row)]))
}

function parseChangeIds(text: string): string[] {
  try {
    const ids = JSON.parse(text) as unknown
    return Array.isArray(ids) ? ids.map(String) : []
  } catch {
    return []
  }
}

/** Alert rows with their cited change rows resolved through `view`. */
async function resolveAlerts<C extends ChangeView>(
  db: PipelineDb,
  rows: readonly (typeof tables.alerts.$inferSelect)[],
  view: (row: typeof tables.changes.$inferSelect) => C,
): Promise<(Omit<AlertView, 'changes'> & { changes: C[] })[]> {
  const parsedIds = rows.map((row) => parseChangeIds(row.change_ids))
  const cited = await changesById(db, [...new Set(parsedIds.flat())], view)
  return rows.map((row, i) => {
    const ids = parsedIds[i]!
    return {
      id: row.id,
      severity: row.severity as AlertSeverity,
      headline: row.headline,
      explanation: row.explanation,
      rule: row.rule as AlertView['rule'],
      created_at: row.created_at,
      change_ids: ids,
      changes: ids.map((id) => cited.get(id)).filter((c): c is C => c !== undefined),
      missing_change_ids: ids.filter((id) => !cited.has(id)),
      source_url: row.source_url,
      fetched_at: row.fetched_at,
    }
  })
}

/** The WHERE for a tier filter; undefined admits every severity. */
const tierWhere = (tier: AlertTierFilter) =>
  tier === 'all' ? undefined : inArray(tables.alerts.severity, severitiesOf(tier))

export interface AlertFilter {
  /** Alerts citing at least one row from this lab, or attributed to it (alert-attribution.ts). */
  lab?: ProviderId
  /** Alerts citing at least one row on this axis. */
  topic?: AlertAxis
  /** Alerts citing at least one row of this listed company, by ticker (NVDA, SPCX, MRVL). */
  company?: string
  /** A `next_cursor` from the previous page: only alerts older than it. */
  cursor?: AlertCursor
}

/** Where a page ended, in the list's own order: created_at descending, then id ascending. */
export interface AlertCursor {
  created_at: string
  id: string
}

// `~` appears in neither an ISO timestamp nor a content-hash id, so it splits a cursor unambiguously.
export const formatAlertCursor = (c: AlertCursor): string => `${c.created_at}~${c.id}`

export function parseAlertCursor(text: string): AlertCursor | null {
  const [created_at, id, extra] = text.split('~')
  return created_at && id && extra === undefined ? { created_at, id } : null
}

/**
 * Lab and topic are not columns on an alert: they are read off the rows it
 * cites (terminal-labs.ts). alert_cites holds each alert's distinct
 * (provider, entity_type) pairs, written by a trigger when the alert is, so
 * the filter is a seek there instead of a walk through every alert's
 * change_ids. "Any cited row matches", like alertLabs: an alert citing two
 * labs is found under both, and lab with topic means one cited row has both.
 * A row's lab by attribution and its company are not in alert_cites: those
 * alerts come in as `attributed`, the ids attributedAlerts matched.
 */
function citesWhere(filter: AlertFilter, attributed: readonly string[] | null) {
  const parts = []
  if (!filter.company && (filter.lab || filter.topic)) {
    const cites = tables.alertCites
    const conds = []
    if (filter.lab) conds.push(eq(cites.provider, filter.lab))
    if (filter.topic) conds.push(inArray(cites.entity_type, [...entityTypesOf(filter.topic)]))
    parts.push(
      sql`${tables.alerts.id} in (select ${cites.alert_id} from ${cites} where ${and(...conds)})`,
    )
  }
  // One bound parameter however many ids: D1 binds at most 100.
  if (attributed !== null) {
    parts.push(
      sql`${tables.alerts.id} in (select value from json_each(${JSON.stringify(attributed)}))`,
    )
  }
  return parts.length > 1 ? or(...parts) : parts[0]
}

// The rows a company or an attributed lab can sit on: what a company files, and every
// provider-'other' row (a data center, a GPU median).
const ATTRIBUTED_TYPES = [
  ...new Set([...entityTypesOf('sec'), ...entityTypesOf('revenue'), 'supplier_passage']),
]

/** Every alert citing a row attribution can place, with its cited rows resolved. */
async function attributionCandidates(
  db: PipelineDb,
  maps: AttributionMaps,
  since?: string,
): Promise<{ id: string; rows: ChangeView[] }[]> {
  const cites = tables.alertCites
  const alerts = await db
    .select({ id: tables.alerts.id, change_ids: tables.alerts.change_ids })
    .from(tables.alerts)
    .where(
      and(
        sql`${tables.alerts.id} in (select ${cites.alert_id} from ${cites} where ${or(
          eq(cites.provider, 'other'),
          inArray(cites.entity_type, ATTRIBUTED_TYPES),
        )})`,
        since ? gte(tables.alerts.created_at, since) : undefined,
      ),
    )
  const ids = alerts.map((a) => ({ id: a.id, changes: parseChangeIds(a.change_ids) }))
  const rows = await changesById(db, [...new Set(ids.flatMap((a) => a.changes))], (row) =>
    toChangeView(row, maps),
  )
  return ids.map((a) => ({
    id: a.id,
    rows: a.changes.flatMap((id) => rows.get(id) ?? []),
  }))
}

/** One cited row meets the whole filter: lab by provider or attribution, topic, company. */
export function rowMatches(
  c: Pick<ChangeView, 'provider' | 'entity_type' | 'labs' | 'company'>,
  filter: AlertFilter,
): boolean {
  if (filter.lab && c.provider !== filter.lab && !c.labs?.includes(filter.lab as LabId)) {
    return false
  }
  if (filter.topic && ENTITY_AXIS[c.entity_type] !== filter.topic) return false
  return !filter.company || c.company === filter.company
}

/** The candidates' ids with a cited row meeting the filter; null when it names no lab or company. */
function attributedAlerts(
  candidates: readonly { id: string; rows: ChangeView[] }[],
  filter: AlertFilter,
): string[] | null {
  if (!filter.lab && !filter.company) return null
  return candidates.filter((a) => a.rows.some((c) => rowMatches(c, filter))).map((a) => a.id)
}

const olderThan = (c: AlertCursor) =>
  or(
    lt(tables.alerts.created_at, c.created_at),
    and(eq(tables.alerts.created_at, c.created_at), gt(tables.alerts.id, c.id)),
  )

export async function queryAlerts(
  db: PipelineDb,
  ctx: QueryContext,
  limit: number,
  tier: AlertTierFilter = 'all',
  filter: AlertFilter = {},
): Promise<AlertsData> {
  const maps = attributionMaps(ctx.whitelist)
  const attributed =
    filter.lab || filter.company
      ? attributedAlerts(await attributionCandidates(db, maps), filter)
      : null
  let where = and(tierWhere(tier), citesWhere(filter, attributed))
  const known = ctx.at === null ? undefined : alertsKnownAt(ctx.at, await judgeCutoffAt(db, ctx.at))
  if (known) {
    where = and(where, known)
    ctx.notes.method.add(ALERTS_METHOD)
  }
  // One extra row says whether an older page exists without a second query.
  const fetched = await db
    .select()
    .from(tables.alerts)
    .where(filter.cursor ? and(where, olderThan(filter.cursor)) : where)
    .orderBy(desc(tables.alerts.created_at), asc(tables.alerts.id))
    .limit(limit + 1)
  const rows = fetched.slice(0, limit)
  const last = rows.at(-1)
  const next_cursor = fetched.length > limit && last ? formatAlertCursor(last) : null
  // Repeats are judged against every alert stored on an alert's day, whatever the filter, so
  // an alert reads the same on every page; the total counts what the list can show.
  const [matching, repeats, views] = await Promise.all([
    db.select({ id: tables.alerts.id }).from(tables.alerts).where(where),
    known ? readRepeatIds(db, known) : repeatIds(db),
    resolveAlerts(db, rows, (row) => toChangeView(row, maps)),
  ])
  // The cursor stays the stored page's last row, so hiding a repeat never skips an alert.
  return {
    ...stampOf(ctx),
    tier,
    rows: views.filter((v) => !repeats.has(v.id)),
    total: matching.filter((a) => !repeats.has(a.id)).length,
    next_cursor,
  }
}

/** One alert by id, its cited rows in full; null when no such alert. */
export async function queryAlert(
  db: PipelineDb,
  ctx: QueryContext,
  id: string,
): Promise<AlertDetailData | null> {
  const rows = await db.select().from(tables.alerts).where(eq(tables.alerts.id, id)).limit(1)
  const maps = attributionMaps(ctx.whitelist)
  const [alert] = await resolveAlerts(db, rows, (row) => toChangeDetail(row, maps))
  return alert ? { ...stampOf(ctx), alert } : null
}

/**
 * Every alert (as of ctx.at, the ones known then), newest first, its cited rows in full, and the ids the list hides as repeats: what
 * the feed (alert-pages.ts) and the permalinks are published from.
 */
export async function queryEveryAlert(
  db: PipelineDb,
  ctx: QueryContext,
): Promise<{ alerts: AlertDetailData['alert'][]; repeats: ReadonlySet<string> }> {
  const maps = attributionMaps(ctx.whitelist)
  const known = ctx.at === null ? undefined : alertsKnownAt(ctx.at, await judgeCutoffAt(db, ctx.at))
  if (known) ctx.notes.method.add(ALERTS_METHOD)
  const [rows, repeats] = await Promise.all([
    db
      .select()
      .from(tables.alerts)
      .where(known)
      .orderBy(desc(tables.alerts.created_at), asc(tables.alerts.id)),
    known ? readRepeatIds(db, known) : repeatIds(db),
  ])
  return { alerts: await resolveAlerts(db, rows, (row) => toChangeDetail(row, maps)), repeats }
}

// ---- overview --------------------------------------------------------------

export const OVERVIEW_ALERTS = 10
export const OVERVIEW_INFO = 8

/**
 * Each lab's newest alert-tier row, newest first. A lab that alerts rarely sits
 * far outside the newest OVERVIEW_ALERTS, and the readout would otherwise say it
 * has none. An alert citing two labs is listed once.
 */
const OVERVIEW_ATTRIBUTION_DAYS = 90

async function newestAlertPerLab(db: PipelineDb, ctx: QueryContext): Promise<AlertView[]> {
  const known = ctx.at === null ? undefined : alertsKnownAt(ctx.at, await judgeCutoffAt(db, ctx.at))
  const maps = attributionMaps(ctx.whitelist)
  // The strip wants each lab's newest alert, so attribution only has to place recent ones:
  // this runs on every home and lab page, and the full scan resolves every cited filing row.
  const since = new Date(
    (ctx.at === null ? ctx.now().getTime() : Date.parse(ctx.at)) -
      OVERVIEW_ATTRIBUTION_DAYS * 86_400_000,
  ).toISOString()
  const candidates = await attributionCandidates(db, maps, since)
  const perLab = await Promise.all(
    LABS.map((lab) =>
      db
        .select()
        .from(tables.alerts)
        .where(
          and(
            tierWhere('alert'),
            citesWhere({ lab }, attributedAlerts(candidates, { lab })),
            known,
          ),
        )
        .orderBy(desc(tables.alerts.created_at), asc(tables.alerts.id))
        .limit(1),
    ),
  )
  const rows = [...new Map(perLab.flat().map((row) => [row.id, row])).values()].sort(
    (a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
  )
  return resolveAlerts(db, rows, (row) => toChangeView(row, maps))
}

export async function queryOverview(db: PipelineDb, ctx: QueryContext): Promise<OverviewData> {
  const [movement, alerts, labAlerts, info, totals, reads] = await Promise.all([
    queryMovement(db),
    queryAlerts(db, ctx, OVERVIEW_ALERTS, 'alert'),
    newestAlertPerLab(db, ctx),
    queryAlerts(db, ctx, OVERVIEW_INFO, 'info'),
    tableCounts(db),
    sourceReads(db).then((r) => r.reads),
  ])
  // "Last checked" is the newest read, not the newest snapshot: a fetch that
  // stored bytes and then failed to parse checked nothing.
  const latest = [...reads.values()].sort(byString).at(-1) ?? null
  return {
    ...stampOf(ctx),
    movement,
    alerts: alerts.rows,
    alert_count: alerts.total,
    lab_alerts: labAlerts,
    info: info.rows,
    info_count: info.total,
    totals,
    latest_fetched_at: latest,
  }
}
