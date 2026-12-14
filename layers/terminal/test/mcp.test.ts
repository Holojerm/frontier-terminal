import { env } from 'cloudflare:test'
import { drizzle } from 'drizzle-orm/d1'
import { beforeAll, describe, expect, it } from 'vitest'

import * as schema from '~~/server/db/schema'
import handlerSource from '~~/layers/core/server/utils/terminal-handler.ts?raw'
import { runRefresh } from '../../core/server/pipeline/refresh'
import { CALL_TICKERS } from '#layers/companies/server/calls/curated'
import { suppliersStamp } from '#layers/companies/server/suppliers/store'
import { gridLoadStamp } from '#layers/compute/server/power/grid-query'
import { powerSitesStamp } from '#layers/compute/server/power/stamp'
import { printsStamp } from '#layers/compute/server/prints/store'
import { EPOCH_ECI } from '#layers/models/server/recipes/epoch-eci'
import { listedHiringStamp } from '#layers/talent/server/listed-hiring/query'
import { THESES } from '../../theses/server/theses/registry'
import {
  fixtureFetcher,
  fixtureText,
  ftsWithSpcxFiling,
  manifest,
  raw,
} from '#layers/core/test/pipeline/fixtures'

// The MCP endpoint over HTTP, as a client speaks it: a legacy (2025-era)
// `initialize`, then tools/list and tools/call, each a stateless POST with
// a JSON response. The store is seeded the way production is — the
// committed fixtures pushed through runRefresh — so every tool result
// carries live provenance, and one scenario fires the S-1 floor rule so
// there is an alert to fetch by id.

const db = drizzle(env.DB, { schema })
const sourcesYaml = fixtureText('sources.yaml')
const ALL_IDS = includeSources(sourcesYaml, manifest.fixtures).map((s) => s.source_id)

const ftsWithNewS1 = () => ftsWithSpcxFiling('S-1')

let tick = Date.parse('2026-09-07T10:00:00Z')
const now = () => new Date((tick += 1000))
const FIXED_NOW = () => new Date('2026-09-07T12:00:00Z')

const LLMS = '# Frontier Terminal\n\n> A fixture llms.txt.\n'

const deps: McpDeps = {
  db,
  // terminalPayload and terminalPayloadAt without the KV cache, enveloped as they are.
  serve: async (_name, query) =>
    served(await query(queryContext(sourcesYaml, (await terminalStamps(db)).poll, FIXED_NOW))),
  serveAt: async (_name, at, query) => {
    await assertKnowable(db, at)
    const ctx = queryContext(sourcesYaml, await pollStampAt(db, at), FIXED_NOW, at)
    const data = await query(ctx)
    return (
      data === null ? null : served({ ...data, point_in_time: pointInTimeMeta(at, ctx.notes) })
    ) as never
  },
  llmsTxt: LLMS,
  appUrl: 'https://example.com',
  status: {
    buildSha: 'abc123',
    buildDate: '2026-09-07',
    scheduledTasks: { '0 */6 * * *': ['poll:survey'] },
  },
}

const handler = createTerminalMcpHandler(deps)

const LEGACY_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  'mcp-protocol-version': '2025-06-18',
}

let nextId = 1
function rpc(method: string, params: Record<string, unknown> = {}): Request {
  return new Request('https://example.com/mcp', {
    method: 'POST',
    headers: LEGACY_HEADERS,
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  })
}

interface RpcResponse {
  result?: Record<string, unknown>
  error?: { code: number; message: string }
}

async function call(method: string, params: Record<string, unknown> = {}): Promise<RpcResponse> {
  const response = await handler(rpc(method, params))
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('application/json')
  return (await response.json()) as RpcResponse
}

interface ToolResult {
  content: { type: string; text?: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

async function tool(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  const { result, error } = await call('tools/call', { name, arguments: args })
  expect(error).toBeUndefined()
  return result as unknown as ToolResult
}

beforeAll(async () => {
  const run = (ids: readonly string[], fetcher: SourceFetcher) =>
    runRefresh({ db, raw, fetcher, sourcesYaml, now }, 'survey', ids)
  await run(ALL_IDS, fixtureFetcher())
  // A new S-1 on EDGAR trips the deterministic floor rule: one alert.
  await run(['edgar-fts'], fixtureFetcher({ 'edgar-fts': ftsWithNewS1() }))
})

describe('the transport', () => {
  it('answers initialize with the server identity and its capabilities, as JSON', async () => {
    const { result } = await call('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '0' },
    })
    expect(result).toMatchObject({
      protocolVersion: expect.any(String),
      serverInfo: { name: 'frontier-terminal' },
      capabilities: { tools: expect.any(Object), resources: expect.any(Object) },
    })
    expect(String(result!.instructions)).toContain('Not investment advice')
  })

  it('is stateless: GET (the SSE stream) and DELETE (session end) are 405', async () => {
    for (const method of ['GET', 'DELETE']) {
      const response = await handler(
        new Request('https://example.com/mcp', { method, headers: LEGACY_HEADERS }),
      )
      expect(response.status).toBe(405)
    }
  })

  it('refuses an unknown method in-band, not with an HTTP error', async () => {
    const { error } = await call('tools/nope')
    expect(error).toMatchObject({ code: -32601 })
  })
})

describe('tools/list', () => {
  it('lists every tool, all read-only, each with documentation an analyst’s agent can act on', async () => {
    const { result } = await call('tools/list')
    const tools = result!.tools as {
      name: string
      title: string
      description: string
      annotations: unknown
    }[]
    expect(tools.map((t) => t.name).sort()).toEqual([
      'describe',
      'get_adoption',
      'get_alert',
      'get_alerts',
      'get_call_guidance',
      'get_capability',
      'get_capital_raises',
      'get_coverage',
      'get_credit',
      'get_datacenters',
      'get_dependencies',
      'get_disclosures',
      'get_exposure',
      'get_gpu_prices',
      'get_grid_load',
      'get_ground_truth',
      'get_hardware_prints',
      'get_hiring',
      'get_hiring_history',
      'get_identifiers',
      'get_incidents',
      'get_listed_companies',
      'get_listed_hiring',
      'get_off_balance_obligations',
      'get_overview',
      'get_parents',
      'get_pay',
      'get_power_sites',
      'get_price_history',
      'get_prices',
      'get_probes',
      'get_prospectus',
      'get_rankings',
      'get_rate_limits',
      'get_releases',
      'get_reliability',
      'get_reported',
      'get_revenue',
      'get_signals',
      'get_spend',
      'get_status',
      'get_suppliers',
      'get_theses',
      'get_token_claims',
      'get_track_record',
      'get_utilization',
    ])
    for (const t of tools) {
      expect(t.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
        title: t.title,
      })
      expect(t.title, t.name).toMatch(/\S/)
      expect(t.description.length).toBeGreaterThan(80)
    }
    const hiring = tools.find((t) => t.name === 'get_hiring')!
    expect(hiring.description).toContain('SpaceX')
    expect(hiring.description).toContain('no public')
    expect(tools.find((t) => t.name === 'get_prices')!.description).toContain('OpenRouter')
    // The number's limits travel with the tool, in the audit's terms.
    expect(tools.find((t) => t.name === 'get_rankings')!.description).toContain('NOT market share')
    // A disclosure count is never a safety ranking, and the tool says so.
    expect(tools.find((t) => t.name === 'get_disclosures')!.description).toContain(
      'no ranking of labs',
    )
    expect(tools.find((t) => t.name === 'get_rankings')!.description).toContain('CC BY 4.0')
    expect(tools.find((t) => t.name === 'get_incidents')!.description).toContain(
      'Meta, Alibaba and Moonshot AI have NO incident history',
    )
    expect(tools.find((t) => t.name === 'get_hiring_history')!.description).toContain(
      'RECONSTRUCTED',
    )
    expect(tools.find((t) => t.name === 'get_releases')!.description).toContain('EXCLUDED')
    // Every data tool ends with the provenance rule (describe and get_status serve no rows).
    for (const t of tools.filter((x) => !['describe', 'get_status'].includes(x.name))) {
      expect(t.description, t.name).toContain('source_url')
    }
    expect(tools.find((t) => t.name === 'get_datacenters')!.description).toContain(
      'don’t add up to the total',
    )
    expect(tools.find((t) => t.name === 'get_grid_load')!.description).toContain(
      'never a utilization rate',
    )
    expect(tools.find((t) => t.name === 'get_reported')!.description).toContain('get_revenue')
    // A new-issue spread is the day the deal priced, and the tool says so.
    expect(tools.find((t) => t.name === 'get_credit')!.description).toContain(
      'not where the bonds trade now',
    )
    // The figures overlap, and the tool says they are never added up.
    expect(tools.find((t) => t.name === 'get_off_balance_obligations')!.description).toContain(
      'never a sum',
    )
    // A loan's commitment and a program's cap are not money raised, and the tool says so.
    expect(tools.find((t) => t.name === 'get_capital_raises')!.description).toContain(
      'not what was drawn',
    )
    // The cash-flow check names what widens its gap rather than netting it.
    expect(tools.find((t) => t.name === 'get_capital_raises')!.description).toContain(
      'never netted',
    )
  })

  it('names every data tool in the server instructions', async () => {
    const { result } = await call('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '0' },
    })
    const instructions = result!.instructions as string
    for (const name of [
      'get_theses',
      'get_utilization',
      'get_datacenters',
      'get_power_sites',
      'get_grid_load',
      'get_hardware_prints',
      'get_call_guidance',
      'get_reported',
      'get_adoption',
      'get_rate_limits',
      'get_pay',
      'get_listed_hiring',
      'get_parents',
      'get_signals',
      'get_credit',
      'get_off_balance_obligations',
      'get_capital_raises',
    ]) {
      expect(instructions, name).toContain(name)
    }
  })

  it('serves llms.txt as a resource and as the describe tool', async () => {
    const list = await call('resources/list')
    const resources = list.result!.resources as { uri: string }[]
    expect(resources.map((r) => r.uri)).toEqual(['https://example.com/llms.txt'])

    const read = await call('resources/read', { uri: 'https://example.com/llms.txt' })
    const contents = read.result!.contents as { text: string; mimeType: string }[]
    expect(contents[0]).toMatchObject({ text: LLMS, mimeType: 'text/markdown' })

    const described = await tool('describe')
    expect(described.content[0]!.text).toBe(LLMS)
  })
})

describe('tools/call', () => {
  it('get_overview: the signal band, with provenance on every cited row', async () => {
    const { content, structuredContent } = await tool('get_overview')
    // The text block is the same payload, for clients that ignore structuredContent.
    expect(JSON.parse(content[0]!.text!)).toEqual(structuredContent)
    const overview = structuredContent as {
      as_of: string
      movement: { recent: { sec: number }; window_hours: number }
      alerts: { source_url: string; fetched_at: string; changes: { source_url: string }[] }[]
      alert_count: number
      info_count: number
    }
    expect(overview.as_of).toMatch(/^2026-09-07T10:/)
    expect(overview.movement.window_hours).toBe(24)
    expect(overview.movement.recent.sec).toBe(1)
    expect(overview.alert_count).toBe(1)
    expect(overview.info_count).toBe(0)
    expect(overview).not.toHaveProperty('ticker')
    const [alert] = overview.alerts
    expect(alert!.source_url).toMatch(/^https:\/\//)
    expect(alert!.fetched_at).toMatch(/^2026-/)
    expect(alert!.changes[0]!.source_url).toMatch(/^https:\/\/efts\.sec\.gov\//)
  })

  it('get_prices: the catalog and the matrix, narrowed by provider without losing provenance', async () => {
    const all = (await tool('get_prices')).structuredContent as {
      rows: { provider: string; source_url: string; fetched_at: string }[]
      matrix: { providers: string[]; cells: { provider: string }[] }
      counts: { total: number }
      cross_check: { source_id: string } | null
    }
    expect(all.matrix.providers).toEqual([
      'openai',
      'anthropic',
      'google',
      'xai',
      'meta',
      'mistral',
      'deepseek',
      'alibaba',
      'moonshot',
    ])
    expect(all.cross_check?.source_id).toBe('openrouter-models')
    for (const row of all.rows) {
      expect(row.source_url).toMatch(/^https:\/\//)
      expect(row.fetched_at).toMatch(/^2026-/)
    }

    const xai = (await tool('get_prices', { provider: 'xai' })).structuredContent as typeof all
    expect(xai.rows.length).toBeGreaterThan(0)
    expect(xai.rows.every((r) => r.provider === 'xai')).toBe(true)
    expect(xai.matrix.providers).toEqual(['xai'])
    expect(xai.matrix.cells.every((c) => c.provider === 'xai')).toBe(true)
    expect(xai.counts.total).toBe(xai.rows.length)
    expect(xai.counts.total).toBeLessThan(all.counts.total)
  })

  it('get_hiring: counts from the current set, and Meta is an honest cut', async () => {
    const meta = (await tool('get_hiring', { provider: 'meta' })).structuredContent as {
      providers: { provider: string; feed: string; total: number; reason: string | null }[]
    }
    expect(meta.providers).toHaveLength(1)
    expect(meta.providers[0]).toMatchObject({
      provider: 'meta',
      feed: 'no_public_feed',
      total: 0,
    })
    expect(meta.providers[0]!.reason).toBeTruthy()

    const xai = (await tool('get_hiring', { provider: 'xai' })).structuredContent as {
      providers: { total: number; caveat: string | null; company_names: string[] }[]
    }
    expect(xai.providers[0]!.total).toBe(42)
    expect(xai.providers[0]!.caveat).toContain('SpaceXSI')
  })

  it('get_alerts and get_alert: the same alert by list, by tier, by severity, and by id', async () => {
    const listed = (await tool('get_alerts', { limit: 5 })).structuredContent as {
      tier: string
      rows: { id: string; severity: string; rule: string }[]
      total: number
    }
    expect(listed.tier).toBe('all')
    expect(listed.total).toBe(1)
    expect(listed.rows[0]).toMatchObject({ rule: 's1-floor', severity: 'critical' })

    const minor = (await tool('get_alerts', { tier: 'info' })).structuredContent as typeof listed
    expect(minor).toMatchObject({ tier: 'info', rows: [], total: 0 })
    // `ticker` is the tier's old name, still accepted.
    const legacy = (await tool('get_alerts', { tier: 'ticker' })).structuredContent as typeof listed
    expect(legacy).toMatchObject({ tier: 'info', rows: [], total: 0 })

    const critical = (await tool('get_alerts', { severity: 'critical' }))
      .structuredContent as typeof listed
    expect(critical.rows.map((r) => r.id)).toEqual([listed.rows[0]!.id])
    const info = (await tool('get_alerts', { severity: 'info' })).structuredContent as typeof listed
    expect(info.rows).toEqual([])

    const one = (await tool('get_alert', { id: listed.rows[0]!.id })).structuredContent as {
      alert: { id: string; changes: { entity_key: string; fields: unknown[] }[] }
    }
    expect(one.alert.id).toBe(listed.rows[0]!.id)
    expect(one.alert.changes[0]!.entity_key).toBe('filing:0001628280-26-099999')
    expect(one.alert.changes[0]!.fields.length).toBeGreaterThan(0)

    const missing = await tool('get_alert', { id: 'nope' })
    expect(missing.isError).toBe(true)
  })

  it('get_price_history: one SKU’s series from the baseline, and an unknown key is an error', async () => {
    const key = 'model:xai:grok-4.6:standard'
    const history = (await tool('get_price_history', { key })).structuredContent as {
      entity_key: string
      provider: string
      model_slug: string
      removed: boolean
      points: {
        kind: string
        input_per_mtok: number | null
        source_url: string
        fetched_at: string
      }[]
    }
    expect(history).toMatchObject({
      entity_key: key,
      provider: 'xai',
      model_slug: 'grok-4.6',
      removed: false,
    })
    // One poll so far, nothing changed: the current row is the whole series.
    expect(history.points.map((p) => [p.kind, p.input_per_mtok])).toEqual([['current', 2]])
    expect(history.points[0]!.source_url).toBe('https://docs.grok.com/developers/models.md')
    expect(history.points[0]!.fetched_at).toMatch(/^2026-09-07T10:/)

    const missing = await tool('get_price_history', { key: 'model:xai:nope' })
    expect(missing.isError).toBe(true)
    expect(missing.content[0]!.text).toContain('get_prices')
  })

  it('get_hiring_history: the current set reconstructed per day, Meta an honest cut, filterable', async () => {
    const all = (await tool('get_hiring_history')).structuredContent as {
      window_days: number
      log: { changes: number }
      providers: {
        provider: string
        feed: string
        dates: string[]
        total: number[]
        series_from: string | null
        baseline_at: string | null
        caveat: string | null
        sources: { source_url: string; fetched_at: string }[]
      }[]
    }
    expect(all.window_days).toBe(30)
    expect(all.log.changes).toBe(0)
    expect(all.providers.map((p) => p.provider)).toEqual([
      'openai',
      'anthropic',
      'google',
      'xai',
      'meta',
      'mistral',
      'deepseek',
      'alibaba',
      'moonshot',
    ])
    const meta = all.providers[4]!
    expect(meta).toMatchObject({ feed: 'no_public_feed', dates: [], total: [] })

    const xai = (await tool('get_hiring_history', { provider: 'xai' }))
      .structuredContent as typeof all
    expect(xai.providers).toHaveLength(1)
    expect(xai.providers[0]).toMatchObject({
      provider: 'xai',
      feed: 'ok',
      dates: ['2026-09-07'],
      total: [42],
    })
    expect(xai.providers[0]!.series_from).toMatch(/^2026-09-07T10:/)
    expect(xai.providers[0]!.baseline_at).toMatch(/^2026-09-07T10:/)
    expect(xai.providers[0]!.caveat).toContain('SpaceXSI')
    expect(xai.providers[0]!.sources[0]!.source_url).toMatch(/^https:\/\//)
  })

  it('get_releases: a store with only baselines has no releases, and says where the log begins', async () => {
    const releases = (await tool('get_releases')).structuredContent as {
      rows: unknown[]
      excluded_baseline: number
      log_from: string | null
      total?: number
    }
    expect(releases.rows).toEqual([])
    expect(releases.excluded_baseline).toBe(0)
    expect(releases.log_from).toMatch(/^2026-09-07T10:/)
    expect(releases.total).toBeUndefined()

    const limited = (await tool('get_releases', { limit: 5 })).structuredContent as typeof releases
    expect(limited).toMatchObject({ rows: [], total: 0 })
  })

  it('get_incidents: five feeds with provenance, Meta a stated cut, filterable', async () => {
    const all = (await tool('get_incidents')).structuredContent as {
      window_to: string
      window_days: number
      providers: {
        provider: string
        feed: string
        reason: string | null
        last_window: number
        open: { incident_id: string }[]
        sources: { source_url: string; fetched_at: string }[]
      }[]
      incidents: {
        provider: string
        source_url: string
        fetched_at: string
        incident_url: string
      }[]
    }
    expect(all.window_to).toMatch(/^2026-09-07T10:/)
    expect(all.window_days).toBe(30)
    expect(all.providers.map((p) => [p.provider, p.feed])).toEqual([
      ['openai', 'ok'],
      ['anthropic', 'ok'],
      ['google', 'ok'],
      ['xai', 'ok'],
      ['meta', 'no_public_feed'],
      ['mistral', 'ok'],
      ['deepseek', 'ok'],
      ['alibaba', 'no_public_feed'],
      ['moonshot', 'no_public_feed'],
    ])
    expect(all.providers[4]!.reason).toContain('current state')
    expect(all.incidents.length).toBeGreaterThan(0)
    for (const i of all.incidents) {
      expect(i.source_url).toMatch(/^https:\/\//)
      expect(i.fetched_at).toMatch(/^2026-/)
      expect(i.incident_url).toMatch(/^https:\/\//)
    }

    const openai = (await tool('get_incidents', { provider: 'openai' }))
      .structuredContent as typeof all
    expect(openai.providers.map((p) => p.provider)).toEqual(['openai'])
    expect(openai.providers[0]!.open.map((i) => i.incident_id)).toEqual([
      '01M20PYYYGRT9303VHAPA7YNT2',
    ])
    expect(openai.incidents.every((i) => i.provider === 'openai')).toBe(true)
    expect(openai.incidents.length).toBeLessThan(all.incidents.length)
  })

  it('get_rankings: OpenRouter share with the CC BY 4.0 citation and its as_of', async () => {
    const rankings = (await tool('get_rankings')).structuredContent as {
      status: string
      source: { source_id: string; license: string | null; caveat: string | null }
      provenance: { source_url: string; fetched_at: string } | null
      meta: { as_of: string | null; citation: string | null; coverage: { days: number } }
      shares: { provider: string; share: number | null }[]
    }
    expect(rankings.status).toBe('ok')
    expect(rankings.source.source_id).toBe('openrouter-rankings-daily')
    expect(rankings.source.license).toContain('CC BY 4.0')
    expect(rankings.source.caveat).toContain('not market share')
    expect(rankings.provenance!.source_url).toBe(
      'https://openrouter.ai/api/v1/datasets/rankings-daily',
    )
    expect(rankings.meta.as_of).toBe('2026-09-09T12:00:03.352Z')
    expect(rankings.meta.citation).toBe(
      'Source: OpenRouter (openrouter.ai/rankings), as of 2026-09-09T12:00:03.352Z. Licensed under CC BY 4.0.',
    )
    expect(rankings.meta.coverage.days).toBe(30)
    const total = rankings.shares.reduce((n, s) => n + (s.share ?? 0), 0)
    expect(total).toBeCloseTo(1, 6)
  })

  it('as_of: a point-in-time payload says how it was rebuilt; a bad or too-early instant is a tool error', async () => {
    const later = new Date(Date.parse('2026-09-07T11:00:00Z')).toISOString()
    const alerts = (await tool('get_alerts', { as_of: '2026-09-07T11:00:00Z' }))
      .structuredContent as {
      total: number
      point_in_time: { requested: string; method: string[]; unverified: string[] }
    }
    expect(alerts.total).toBe(1)
    expect(alerts.point_in_time.requested).toBe(later)
    expect(alerts.point_in_time.method.join(' ')).toContain('created_at')

    const prices = (await tool('get_prices', { provider: 'xai', as_of: later }))
      .structuredContent as {
      rows: unknown[]
      point_in_time: { unverified: string[] }
    }
    expect(prices.rows.length).toBeGreaterThan(0)
    expect(prices.point_in_time.unverified).toEqual([])

    const early = await tool('get_hiring', { as_of: '2026-09-07T09:00:00Z' })
    expect(early.isError).toBe(true)
    expect(early.content[0]!.text).toContain('before the first snapshot')
    const vague = await tool('get_revenue', { as_of: '2026-09-07' })
    expect(vague.isError).toBe(true)
    expect(vague.content[0]!.text).toContain('timezone')
  })

  it('carries schema_version, as the JSON routes do', async () => {
    // Both payload doors return through served(), so a tool result is
    // enveloped exactly like the route's; this fake does the same.
    for (const door of ['terminalPayload', 'terminalPayloadAt']) {
      const body = handlerSource.split(`export async function ${door}`)[1]!.split('\n}\n')[0]!
      expect(body).toMatch(/return served\(/)
    }
    const now = (await tool('get_prices')).structuredContent!
    expect(now.schema_version).toBe(SCHEMA_VERSION)
    expect(Object.keys(now)[0]).toBe('schema_version')
    const then = (await tool('get_alerts', { as_of: '2026-09-07T11:00:00Z' })).structuredContent!
    expect(then.schema_version).toBe(SCHEMA_VERSION)
  })

  it('rejects arguments the schema does not allow', async () => {
    const { error, result } = await call('tools/call', {
      name: 'get_alerts',
      arguments: { limit: ALERT_SEARCH_DEPTH + 1 },
    })
    // Either an in-band JSON-RPC error or an isError result is a refusal; a
    // payload is not.
    expect(error !== undefined || (result as unknown as ToolResult).isError === true).toBe(true)
  })

  it('get_coverage: every registered source, with the audit’s caveats, and the cuts', async () => {
    const coverage = (await tool('get_coverage')).structuredContent as {
      sources: {
        source_id: string
        caveat: string | null
        newest_snapshot: { source_url: string } | null
      }[]
      cuts: { id: string }[]
      exports: { name: string }[]
    }
    // 46 polled, plus xAI's two retired boards.
    expect(coverage.sources).toHaveLength(48)
    expect(coverage.sources.find((s) => s.source_id === 'openrouter-models')!.caveat).toContain(
      'never source of record',
    )
    expect(
      coverage.sources
        .filter((s) => !s.source_id.startsWith('xai-greenhouse'))
        .every((s) => s.newest_snapshot !== null),
    ).toBe(true)
    expect(coverage.cuts.map((c) => c.id)).toContain('meta-hiring')
    expect(coverage.exports.map((e) => e.name)).toContain('alerts')
  })

  it('get_status: the same payload as /api/status', async () => {
    const status = (await tool('get_status')).structuredContent as {
      status: string
      build: { sha: string }
      migrations: { pending: string[] }
      crons: Record<string, string[]>
      sources: Record<string, string>
    }
    expect(status.status).toBe('ok')
    expect(status.build.sha).toBe('abc123')
    expect(status.migrations.pending).toEqual([])
    expect(status.crons).toEqual(deps.status.scheduledTasks)
    expect(Object.keys(status.sources)).toContain('edgar-fts')
  })

  it('get_theses: every thesis with its claims and statuses, narrowed by thesis id', async () => {
    const all = (await tool('get_theses')).structuredContent as {
      theses: { id: string; claims: { status: string; kill_condition: string }[] }[]
      caveat: string
    }
    expect(all.theses.map((t) => t.id)).toEqual(THESES.map((t) => t.id))
    for (const claim of all.theses.flatMap((t) => t.claims)) {
      expect(['holding', 'weakening', 'broken', 'unresolved']).toContain(claim.status)
      expect(claim.kill_condition.length).toBeGreaterThan(10)
    }
    expect(all.caveat).toContain('investment advice')
    const one = (await tool('get_theses', { thesis: 'compute' })).structuredContent as {
      theses: { id: string }[]
    }
    expect(one.theses.map((t) => t.id)).toEqual(['compute'])
    const { error, result } = await call('tools/call', {
      name: 'get_theses',
      arguments: { thesis: 'nope' },
    })
    expect(error !== undefined || (result as unknown as ToolResult).isError === true).toBe(true)
  })

  it('get_rate_limits and get_power_sites: caveats travel with the payload, and a lab filter narrows', async () => {
    const limits = (await tool('get_rate_limits', { provider: 'openai' })).structuredContent as {
      pages: { lab: string }[]
      caveat: string
    }
    expect(limits.pages.every((p) => p.lab === 'openai')).toBe(true)
    expect(limits.caveat).toContain('Google and Mistral publish no per-model limits')
    const power = (await tool('get_power_sites', { provider: 'anthropic' })).structuredContent as {
      sites: { labs: string[] }[]
      tickers: { labs: string[] }[]
      caveat: string
    }
    expect(power.sites.every((s) => s.labs.includes('anthropic'))).toBe(true)
    expect(power.tickers.every((t) => t.labs.includes('anthropic'))).toBe(true)
    expect(power.caveat).toContain('Epoch AI')
  })

  // Each route's variant as its file under server/api passes it, by cache name.
  // A route's own stamp is a read, so it runs inside the fallback and the
  // last-good pointer is keyed on the name alone.
  const ROUTES: Record<string, { tool: string; args?: Record<string, unknown>; variant: Variant }> =
    {
      utilization: {
        tool: 'get_utilization',
        variant: () => recipeRunsStamp(db, UTILIZATION_RECIPES),
      },
      datacenters: { tool: 'get_datacenters', variant: () => dataCentersStamp(db) },
      'power-sites': { tool: 'get_power_sites', variant: () => powerSitesStamp(db) },
      'grid-load': { tool: 'get_grid_load', variant: () => gridLoadStamp(db) },
      prints: { tool: 'get_hardware_prints', variant: () => printsStamp(db) },
      'gpu-prices': { tool: 'get_gpu_prices', variant: () => gpuRunsStamp(db) },
      adoption: {
        tool: 'get_adoption',
        variant: () => recipeRunsStamp(db, ADOPTION_RECIPE_IDS),
      },
      limits: { tool: 'get_rate_limits', variant: () => recipeRunsStamp(db, LIMIT_RECIPE_IDS) },
      pay: { tool: 'get_pay', variant: () => recipeRunsStamp(db, PAY_RECIPE_IDS) },
      'hiring-listed': { tool: 'get_listed_hiring', variant: () => listedHiringStamp(db) },
      parents: { tool: 'get_parents', variant: () => recipeRunsStamp(db, PARENT_RECIPE_IDS) },
      suppliers: { tool: 'get_suppliers', variant: () => suppliersStamp(db) },
      listed: { tool: 'get_listed_companies', variant: () => listedStamp(db) },
      'token-claims': { tool: 'get_token_claims', variant: () => tokenClaimsStamp(db) },
      'call-guidance': {
        tool: 'get_call_guidance',
        args: { ticker: CALL_TICKERS[0] },
        variant: { input: CALL_TICKERS[0]!, stamp: () => callGuidanceStamp(db) },
      },
      reported: { tool: 'get_reported', variant: () => reportedStamp(db) },
      'ground-truth': {
        tool: 'get_ground_truth',
        variant: { input: '', stamp: () => reportedStamp(db) },
      },
      credit: { tool: 'get_credit', variant: () => creditStamp(db) },
      'credit-obligations': {
        tool: 'get_off_balance_obligations',
        variant: () => obligationsStamp(db),
      },
      'credit-raises': { tool: 'get_capital_raises', variant: () => raisesStamp(db) },
      signals: { tool: 'get_signals', variant: () => signalsStamp(db) },
      capability: {
        tool: 'get_capability',
        variant: () => recipeRunsStamp(db, [EPOCH_ECI.id]),
      },
      incidents: { tool: 'get_incidents', variant: () => incidentArchiveStamp(db) },
      probes: { tool: 'get_probes', variant: () => probesStamp(db) },
      coverage: { tool: 'get_coverage', variant: () => recipeRunsStamp(db) },
      reliability: { tool: 'get_reliability', variant: () => reliabilityStamp(db) },
      theses: { tool: 'get_theses', variant: '' },
    }

  /** The variant each tool hands `serve`, by cache name. */
  async function variantsPassed(): Promise<Map<string, Variant>> {
    const seen = new Map<string, Variant>()
    const recording = createTerminalMcpHandler({
      ...deps,
      serve: async (name, query, variant) => {
        seen.set(name, variant ?? '')
        return deps.serve(name, query, variant)
      },
    })
    for (const { tool: name, args = {} } of Object.values(ROUTES)) {
      const response = await recording(rpc('tools/call', { name, arguments: args }))
      const body = (await response.json()) as RpcResponse
      expect((body.result as unknown as ToolResult).isError, name).toBeUndefined()
    }
    return seen
  }

  // terminal-handler.ts › cacheName, with the fixture's build.
  const cacheName = (name: string, variant: string) =>
    `${name}@${deps.status.buildSha}${variant ? `:${variant}` : ''}`

  it('reads each tool through its JSON route’s KV entry: the same name and resolved variant', async () => {
    const seen = await variantsPassed()
    const resolved = (variant: Variant) => variantKey(variant, (read) => read())
    for (const [route, { tool: name, variant }] of Object.entries(ROUTES)) {
      expect(seen.has(route), name).toBe(true)
      expect(await resolved(seen.get(route)!), name).toBe(await resolved(variant))
    }
  })

  it('keeps one last-good pointer per route: a tool’s lastGoodKey is its route’s', async () => {
    const seen = await variantsPassed()
    const pointer = (name: string, variant: Variant) =>
      lastGoodKey(cacheName(name, variantInput(variant)))
    for (const [route, { tool: name, variant }] of Object.entries(ROUTES)) {
      expect(pointer(route, seen.get(route)!), name).toBe(pointer(route, variant))
    }
    // A stamp handed over as a string would be input: a pointer per stamp.
    expect(pointer('reported', seen.get('reported')!)).toBe(lastGoodKey(cacheName('reported', '')))
    expect(pointer('call-guidance', seen.get('call-guidance')!)).toBe(
      lastGoodKey(cacheName('call-guidance', CALL_TICKERS[0]!)),
    )
  })

  it('answers the route through a D1 fault with the entry its tool computed', async () => {
    const map = new Map<string, unknown>()
    const store: CacheStore = {
      get: async (key) => map.get(key) ?? null,
      set: async (key, value) => {
        map.set(key, value)
      },
    }
    let stamp = 't1'
    // What terminalPayload does: the stamp-keyed entry inside the fallback, the
    // pointer keyed on the variant's input.
    const serve: McpDeps['serve'] = async (name, query, variant = '') => {
      const lastGood = lastGoodKey(cacheName(name, variantInput(variant)))
      const { value } = await freshOrLastGood(store, lastGood, async () => {
        const key = await variantKey(variant, (read) => withDatabaseFault(read)())
        return cachedTerminal(
          store,
          cacheName(name, key),
          stamp,
          () => deps.serve(name, withDatabaseFault(query)),
          { lastGood },
        )
      })
      return value
    }
    const viaTool = createTerminalMcpHandler({ ...deps, serve })
    const response = await viaTool(rpc('tools/call', { name: 'get_reported', arguments: {} }))
    const fromTool = ((await response.json()) as RpcResponse).result as unknown as ToolResult
    expect(fromTool.isError).toBeUndefined()

    const pointers = [...map.keys()].filter((key) => key.startsWith('terminal-last-good:'))
    expect(pointers).toEqual([lastGoodKey(cacheName('reported', ''))])
    expect(map.get(pointers[0]!)).toMatchObject({
      key: terminalCacheKey(cacheName('reported', await reportedStamp(db)), 't1'),
    })

    // A poll moves the stamp, and D1 refuses the route's own stamp read.
    stamp = 't2'
    const d1Down = async (): Promise<never> => {
      throw Object.assign(new Error('Failed query: select max("fetched_at") from "articles"'), {
        cause: new Error('D1_ERROR: Network connection lost.'),
      })
    }
    const fromRoute = await serve('reported', (ctx) => queryReported(db, ctx), d1Down)
    expect(JSON.parse(JSON.stringify(fromRoute))).toEqual(fromTool.structuredContent)
  })
})

describe('the context argument', () => {
  it('every tool offers an optional, documented context argument', async () => {
    const { result } = await call('tools/list')
    const tools = result!.tools as {
      name: string
      inputSchema: { properties?: Record<string, { description?: string }>; required?: string[] }
    }[]
    for (const t of tools) {
      expect(t.inputSchema.properties?.context?.description, t.name).toContain('no names, emails')
      expect(t.inputSchema.required ?? [], t.name).not.toContain('context')
    }
  })

  it('is accepted and never reaches the tool: the payload is the same with or without it', async () => {
    const context = 'which labs publish rate limits'
    const bare = await tool('get_rate_limits', { provider: 'openai' })
    const withContext = await tool('get_rate_limits', { provider: 'openai', context })
    expect(withContext.structuredContent).toEqual(bare.structuredContent)
    const described = await tool('describe', { context })
    expect(described.isError).toBeUndefined()
    expect(described.content[0]!.text).toBe(LLMS)
  })
})
