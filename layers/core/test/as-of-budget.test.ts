// The exact budget on building point-in-time payloads. Each distinct `as_of` is its own cache
// entry, so what matters is that a build is charged before it takes a compute slot, that a
// cached answer is free, and that every route draws on one count.

import { env } from 'cloudflare:test'
import type { H3Event } from 'nitro/h3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'

// A virtual module of the Nitro build; the handler parses it once per isolate.
const yaml = vi.hoisted(() => ({ text: '' }))
vi.mock('raw:~~/sources.yaml', () => ({
  get default() {
    return yaml.text
  },
}))

type Handler = typeof import('../server/utils/terminal-handler')
let terminalPayloadAt: Handler['terminalPayloadAt']

beforeAll(async () => {
  yaml.text = fixtureText('sources.yaml')
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { buildSha: 'as-of-budget' } }))
  // The shared compute gate is a Durable Object of the built Worker; without it the isolate's own runs.
  vi.stubGlobal('__env__', { ...env, COMPUTE_GATE: undefined })
  ;({ terminalPayloadAt } = await import('../server/utils/terminal-handler'))
})

afterAll(() => vi.unstubAllGlobals())

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-20T12:00:00.000Z'), toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

const limit = REQUEST_BUDGETS.anonymous.asOf

/** A request from `ip`, as h3 hands it to a route. */
function eventFrom(ip: string, key: ApiKey | null = null): H3Event {
  const headers = new Headers({ 'cf-connecting-ip': ip })
  const req = { headers }
  return {
    req,
    path: '/api/prices',
    res: { headers: new Headers() },
    context: { terminalApiKey: key, platformRequest: req },
  } as unknown as H3Event
}

let built = 0
const query = async () => ({ rows: [++built] })
const instant = (i: number) => new Date(Date.UTC(2026, 11, 1) + i * 1000).toISOString()
/** 'filed' answers any instant, so an empty store will do. */
const read = (event: H3Event, name: string, i: number) =>
  terminalPayloadAt(name, instant(i), query, '', 'filed', {
    spendMiss: () => spendAsOfMiss(event),
  })

describe('building a point-in-time payload', () => {
  it('is refused past the budget, whichever route asks, before the query runs', async () => {
    const event = eventFrom('203.0.113.20')
    for (let i = 0; i < limit; i++) await read(event, i % 2 ? 'prices' : 'hiring', i)
    const before = built
    await expect(read(event, 'revenue', limit)).rejects.toMatchObject({ statusCode: 429 })
    expect(built).toBe(before)
    // Another address has its own count.
    await expect(read(eventFrom('203.0.113.21'), 'revenue', limit)).resolves.toMatchObject({
      rows: [before + 1],
    })
  })

  it('costs nothing when the payload is already stored', async () => {
    const event = eventFrom('203.0.113.22')
    const first = await read(event, 'cached', 0)
    for (let i = 0; i < limit * 2; i++) expect(await read(event, 'cached', 0)).toEqual(first)
    await expect(read(event, 'cached', 1)).resolves.toBeDefined()
  })

  it('counts a licensee by key, at its tier’s read budget', async () => {
    const key = { id: 'key_0123456789', tier: 'research' } as ApiKey
    const event = eventFrom('203.0.113.23', key)
    for (let i = 0; i <= limit; i++) await spendAsOfMiss(event)
    expect(event.res.headers.get('x-ratelimit-limit')).toBe(String(REQUEST_BUDGETS.research.read))
  })
})
