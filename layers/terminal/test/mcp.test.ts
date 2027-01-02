import { env } from 'cloudflare:test'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import * as schema from '~~/server/db/schema'
import { runRefresh } from '../../core/server/pipeline/refresh'
import { PAYLOADS } from '#server/registries/payloads'
import { THESES } from '../../theses/server/theses/registry'
import {
  fixtureFetcher,
  fixtureText,
  ftsWithSpcxFiling,
  manifest,
  raw,
} from '#layers/core/test/pipeline/fixtures'
import { memoryStore } from '#layers/core/test/pipeline/harness'

// A virtual module of the Nitro build, which the digest's input reads.
const yaml = vi.hoisted(() => ({ text: '' }))
vi.mock('raw:~~/sources.yaml', () => ({
  get default() {
    return yaml.text
  },
}))

// The MCP endpoint over HTTP, as a client speaks it: a legacy (2025-era)
// `initialize`, then tools/list and tools/call, each a stateless POST with
// a JSON response. The store is seeded the way production is — the
// committed fixtures pushed through runRefresh — so every tool result
// carries live provenance, and one scenario fires the S-1 floor rule so
// there is an alert to fetch by id.

const db = drizzle(env.DB, { schema })
const sourcesYaml = fixtureText('sources.yaml')
yaml.text = sourcesYaml
const ALL_IDS = includeSources(sourcesYaml, manifest.fixtures).map((s) => s.source_id)

const ftsWithNewS1 = () => ftsWithSpcxFiling('S-1')

let tick = Date.parse('2026-09-07T10:00:00Z')
const now = () => new Date((tick += 1000))
const FIXED_NOW = () => new Date('2026-09-07T12:00:00Z')

const LLMS = '# Frontier Terminal\n\n> A fixture llms.txt.\n'

const bucket = env.BLOB as unknown as PublishBucket
const EPOCH = 'mcp-test'

const deps: McpDeps = {
  db,
  // The files a publish of the fixture store makes, as the route reads them.
  published: async () => {
    const stored = await readManifest(bucket, EPOCH)
    return setOf(stored!.manifest, async (hash) => (await bucket.get(fileKey(hash)))!.text())
  },
  publishedAt: (name, at, read, key) => answerAt(name, at, read, key, bucket),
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
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: { buildSha: 'abc123', appName: 'Test', appUrl: 'https://example.com' },
  }))
  const result = await publish({
    db,
    bucket,
    lock: memoryStore(),
    epoch: EPOCH,
    sourcesYaml,
    payloads: PAYLOADS,
    now: FIXED_NOW,
  })
  expect(result.status).toBe('published')
  // The next day's first tick, before anything else is published.
  const kept = await keepVersions({
    db,
    bucket,
    lock: memoryStore(),
    epoch: EPOCH,
    sourcesYaml,
    payloads: PAYLOADS,
    now: () => new Date('2026-09-08T00:05:00Z'),
    keep: 'missing',
    budgetMs: 120_000,
  })
  expect(kept).toMatchObject({ status: 'done', failed: [] })
}, 120_000)
afterAll(() => vi.unstubAllGlobals())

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

  it('as_of: the payload as it stood at the last midnight, which it names', async () => {
    const live = (await tool('get_prices', { provider: 'xai' })).structuredContent!
    const then = (await tool('get_prices', { provider: 'xai', as_of: '2026-09-08T09:00:00+02:00' }))
      .structuredContent!
    expect(then).toMatchObject({
      rows: live.rows,
      as_of: live.as_of,
      point_in_time: {
        requested: '2026-09-08T07:00:00.000Z',
        version: '2026-09-08T00:00:00.000Z',
        method: [expect.stringContaining('as it stood on the site')],
        unverified: [],
        license: 'CC-BY-4.0',
      },
    })
    const alerts = await tool('get_alerts', { as_of: '2026-09-08T00:00:00Z' })
    expect(alerts.structuredContent).toMatchObject({ total: 1 })
    const sku = { key: 'model:xai:grok-4.7:standard', as_of: '2026-09-08T00:00:00Z' }
    expect((await tool('get_price_history', sku)).structuredContent).toMatchObject({
      point_in_time: { version: '2026-09-08T00:00:00.000Z' },
    })
  })

  it('as_of: a bad or too-early instant is a tool error', async () => {
    const early = await tool('get_revenue', { as_of: '2026-09-07T11:00:00Z' })
    expect(early.isError).toBe(true)
    expect(early.content[0]!.text).toContain('first day we can answer for (2026-09-08T00:00:00')
    const vague = await tool('get_revenue', { as_of: '2026-09-07' })
    expect(vague.isError).toBe(true)
    expect(vague.content[0]!.text).toContain('timezone')
    const unknown = { key: 'model:xai:grok-0:standard', as_of: '2026-09-08T00:00:00Z' }
    expect((await tool('get_price_history', unknown)).isError).toBe(true)
  })

  it('carries schema_version, as the JSON routes do', async () => {
    const now = (await tool('get_prices')).structuredContent!
    expect(now.schema_version).toBe(SCHEMA_VERSION)
    expect(Object.keys(now)[0]).toBe('schema_version')
    const then = (await tool('get_alerts', { as_of: '2026-09-08T11:00:00Z' })).structuredContent!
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
    expect(coverage.sources).toHaveLength(49)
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

  it('answers every tool from the published files: none but get_status reads D1', async () => {
    const reads: string[] = []
    const noDb = new Proxy({} as McpDeps['db'], {
      get: (_, property) => {
        reads.push(String(property))
        throw new Error('a tool reached for D1')
      },
    })
    const offline = createTerminalMcpHandler({ ...deps, db: noDb })
    const { result } = await call('tools/list')
    const alert = (await tool('get_alerts')).structuredContent as { rows: { id: string }[] }
    const args: Record<string, Record<string, unknown>> = {
      get_alert: { id: alert.rows[0]!.id },
      get_price_history: { key: 'model:xai:grok-4.5:standard' },
    }
    const names = (result!.tools as { name: string }[]).map((t) => t.name)
    for (const name of names.filter((n) => n !== 'get_status')) {
      const response = await offline(rpc('tools/call', { name, arguments: args[name] ?? {} }))
      const { error } = (await response.json()) as RpcResponse
      expect(error, name).toBeUndefined()
      expect(reads, name).toEqual([])
    }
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
