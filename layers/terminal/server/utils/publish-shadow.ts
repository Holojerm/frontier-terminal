// The publisher's shadow check: asks the live routes, in process, for the same answers the
// published files give, and reports where they differ. Nothing reads the files yet; this is
// what says they can be read.

import { CALL_COMPANIES } from '#layers/companies/server/calls/curated'

/** The live route of each payload whose name is not its path. */
const PATHS: Record<string, string> = {
  'hiring-history': 'hiring/history',
  'hiring-listed': 'hiring/listed',
  'credit-raises': 'credit/raises',
  'credit-obligations': 'credit/obligations',
}
/** Published for a page that is not a JSON route, or compared below. */
const NOT_ROUTES = new Set([
  'alerts',
  'alert',
  'price-history',
  'call-guidance',
  'data-freshness',
  'digest-sample',
])

const ALERT_QUERIES: { limit: number; tier: AlertTierFilter; filter: AlertFilter }[] = [
  { limit: 200, tier: 'all', filter: {} },
  { limit: 50, tier: 'critical', filter: {} },
  { limit: 500, tier: 'info', filter: {} },
  { limit: 25, tier: 'alert', filter: { topic: 'sec' } },
  { limit: 200, tier: 'all', filter: { topic: 'compute' } },
  { limit: 200, tier: 'all', filter: { company: 'NVDA' } },
  ...LABS.map((lab) => ({ limit: 200, tier: 'all' as const, filter: { lab } })),
  { limit: 200, tier: 'all', filter: { lab: 'openai', topic: 'pricing' } },
]

const SAMPLE = 12

export type Ask = (path: string) => Promise<{ status: number; body: unknown }>

export interface ShadowReport {
  compared: number
  differ: { path: string; at: string }[]
}

/** Where two answers first differ, or null. The stamps move between the two reads, so they don't count. */
export function firstDifference(a: unknown, b: unknown, at = '$'): string | null {
  if (Object.is(a, b)) return null
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return `${at}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) {
    return `${at}: ${a.length} vs ${b.length} rows`
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (key === 'as_of' || key === 'computed_at') continue
    const found = firstDifference(left[key], right[key], `${at}.${key}`)
    if (found) return found
  }
  return null
}

export async function shadowCheck(
  bucket: PublishBucket,
  manifest: Manifest,
  ask: Ask,
): Promise<ShadowReport> {
  const report: ShadowReport = { compared: 0, differ: [] }
  const file = async <T>(name: string, key?: string) => {
    const payload = manifest.payloads[name]
    const found = payload && (await readPublishedFile<T>(bucket, payload, key))
    if (!found) throw new Error(`${name}/${key ?? ''} is not published`)
    return found
  }
  const compare = async (path: string, published: () => Promise<unknown>) => {
    report.compared++
    try {
      const [live, ours] = [await ask(path), await published()]
      const at =
        live.status === 200
          ? firstDifference(live.body, JSON.parse(JSON.stringify(served(ours))))
          : `HTTP ${live.status}`
      if (at) report.differ.push({ path, at })
    } catch (error) {
      report.differ.push({ path, at: errorDetail(error) })
    }
  }

  for (const name of Object.keys(manifest.payloads)) {
    if (!NOT_ROUTES.has(name)) await compare(`/api/${PATHS[name] ?? name}`, () => file(name))
  }
  for (const lab of LABS) {
    await compare(`/api/ground-truth?lab=${lab}`, () => file('ground-truth', lab))
  }

  const calls = () => file<CallGuidanceData>('call-guidance')
  await compare('/api/call-guidance', async () => scopeCallGuidance(await calls(), null))
  for (const ticker of [...CALL_COMPANIES.keys()].slice(0, SAMPLE)) {
    await compare(`/api/call-guidance?ticker=${ticker}`, async () =>
      scopeCallGuidance(await calls(), { ticker }),
    )
  }
  for (const lab of LABS) {
    await compare(`/api/call-guidance?lab=${lab}`, async () => {
      const tied = listedForLab(await file<ListedData>('listed'), lab).companies
      const tickers = tied.map((c) => c.ticker).filter((t) => CALL_COMPANIES.has(t))
      return scopeCallGuidance(await calls(), { lab, tickers })
    })
  }

  const index = await file<AlertIndex>('alerts', ALERT_INDEX_FILE)
  for (const { limit, tier, filter } of ALERT_QUERIES) {
    const query = new URLSearchParams({ limit: String(limit), tier })
    for (const key of ['lab', 'topic', 'company'] as const) {
      if (filter[key]) query.set(key, filter[key])
    }
    let cursor: string | null = null
    // The second page too, which the cursor alone decides.
    for (let page = 0; page < 2; page++) {
      if (cursor) query.set('cursor', cursor)
      const ours: AlertsData = await alertPage(
        index,
        limit,
        tier,
        { ...filter, cursor: (cursor && parseAlertCursor(cursor)) || undefined },
        (key) => file('alerts', key),
      )
      await compare(`/api/alerts?${query}`, async () => ours)
      cursor = ours.next_cursor
      if (!cursor) break
    }
  }

  const every = Math.max(1, Math.floor(index.rows.length / SAMPLE))
  for (const { id } of index.rows.filter((_, i) => i % every === 0)) {
    await compare(`/api/alerts/${id}`, async () => {
      const shard = await file<Record<string, unknown>>('alert', shardOf(id, ALERT_SHARDS))
      return shard[id]
    })
  }
  for (let i = 0; i < SAMPLE; i++) {
    const shard = await file<Record<string, unknown>>('price-history', String(i))
    for (const key of Object.keys(shard).slice(0, 2)) {
      await compare(`/api/prices/${encodeURIComponent(key)}`, async () => shard[key])
    }
  }
  return report
}
