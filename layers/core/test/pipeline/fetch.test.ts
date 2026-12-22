import { afterEach, describe, expect, it, vi } from 'vitest'

// The fetch stage with a scripted `fetch`: nothing here reaches the network.

const APP = { appUrl: 'https://frontier-terminal.example', secContactEmail: '' }
const WITH_EMAIL = { ...APP, secContactEmail: 'owner@example.com' }

const EDGAR: FetchSource = {
  source_id: 'edgar-fts',
  url: 'https://efts.sec.gov/LATEST/search-index?q=%22Anthropic%22&forms=S-1',
  ext: 'json',
}
const XAI: FetchSource = {
  source_id: 'xai-models-md',
  url: 'https://docs.x.ai/developers/models.md',
  ext: 'md',
}

/** A fetch that answers from a script and records what it was asked. */
function scripted(responses: (Response | Error)[]) {
  const calls: {
    url: string
    userAgent: string | null
    authorization: string | null
    redirect: RequestRedirect | undefined
    aborts: boolean
  }[] = []
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      userAgent: new Headers(init?.headers).get('user-agent'),
      authorization: new Headers(init?.headers).get('authorization'),
      redirect: init?.redirect,
      // Every attempt must carry a deadline; the value is the platform's to keep.
      aborts: init?.signal instanceof AbortSignal,
    })
    const next = responses.shift()
    if (next === undefined) throw new Error('script exhausted')
    if (next instanceof Error) throw next
    return next
  }) as typeof globalThis.fetch
  return { fetch, calls }
}

const sleeps: number[] = []
const sleep = async (ms: number) => {
  sleeps.push(ms)
}

describe('userAgentFor', () => {
  it('names the project and its URL for ordinary hosts', () => {
    expect(userAgentFor(XAI.url, APP)).toBe(
      'Mozilla/5.0 (compatible; FrontierTerminal/1.0; +https://frontier-terminal.example)',
    )
  })

  it('uses the SEC contact form for sec.gov hosts, and refuses without an address', () => {
    expect(userAgentFor(EDGAR.url, WITH_EMAIL)).toBe('FrontierTerminal owner@example.com')
    expect(userAgentFor('https://data.sec.gov/submissions/CIK0001181412.json', APP)).toBeNull()
    expect(userAgentFor(EDGAR.url, { ...APP, secContactEmail: '   ' })).toBeNull()
  })
})

describe('createFetcher', () => {
  it('never fetches an SEC host anonymously', async () => {
    const { fetch, calls } = scripted([new Response('{}')])
    const outcome = await createFetcher({ ...APP, fetch, sleep })(EDGAR)
    expect(outcome).toEqual({ ok: false, status: null, detail: SEC_CONTACT_UNSET })
    expect(calls).toHaveLength(0)
  })

  it('sends the contact UA to SEC once configured', async () => {
    const { fetch, calls } = scripted([new Response('{"hits":{}}', { status: 200 })])
    const outcome = await createFetcher({ ...WITH_EMAIL, fetch, sleep })(EDGAR)
    expect(outcome).toMatchObject({ ok: true, status: 200, text: '{"hits":{}}', bytes: 11 })
    expect(calls).toMatchObject([
      { url: EDGAR.url, userAgent: 'FrontierTerminal owner@example.com', aborts: true },
    ])
  })

  it('retries a 5xx with backoff and returns the eventual body', async () => {
    sleeps.length = 0
    const { fetch, calls } = scripted([
      new Response('down', { status: 503 }),
      new Response('# models', { status: 200 }),
    ])
    const outcome = await createFetcher({ ...APP, fetch, sleep })(XAI)
    expect(outcome).toMatchObject({ ok: true, text: '# models' })
    expect(calls).toHaveLength(2)
    expect(sleeps).toEqual([500])
  })

  it('does not retry a 429 in the tick; the refresh backs the source off instead', async () => {
    sleeps.length = 0
    const { fetch, calls } = scripted([new Response('slow down', { status: 429 })])
    const outcome = await createFetcher({ ...APP, fetch, sleep })(XAI)
    expect(outcome).toEqual({ ok: false, status: 429, detail: RATE_LIMITED_DETAIL })
    expect(calls).toHaveLength(1)
    expect(sleeps).toEqual([])
  })

  it('reports a long Retry-After for the cooldown, and sits out a short one in the tick', async () => {
    sleeps.length = 0
    const long = scripted([new Response('', { status: 429, headers: { 'Retry-After': '1800' } })])
    expect(await createFetcher({ ...APP, fetch: long.fetch, sleep })(XAI)).toEqual({
      ok: false,
      status: 429,
      detail: 'HTTP 429 (Retry-After 1800s)',
      retryAfterMs: 1_800_000,
    })
    expect(long.calls).toHaveLength(1)
    expect(sleeps).toEqual([])

    const short = scripted([
      new Response('', { status: 429, headers: { 'Retry-After': '2' } }),
      new Response('# models'),
    ])
    expect(await createFetcher({ ...APP, fetch: short.fetch, sleep })(XAI)).toMatchObject({
      ok: true,
      text: '# models',
    })
    // The server's wait replaces the fixed backoff rather than adding to it.
    expect(sleeps).toEqual([2000])
  })

  it('reads GitHub’s rate-limit 403 as a 429, and any other GitHub 403 as a refusal', async () => {
    const SEARCH: FetchSource = {
      source_id: 'github-prs-jules',
      url: 'https://api.github.com/search/issues?q=is%3Apr&per_page=1',
      ext: 'json',
    }
    const options = { ...APP, githubToken: 'ghp-test', sleep }
    const secondary = scripted([
      new Response('', { status: 403, headers: { 'Retry-After': '60' } }),
    ])
    expect(await createFetcher({ ...options, fetch: secondary.fetch })(SEARCH)).toEqual({
      ok: false,
      status: 429,
      detail: 'HTTP 429 (GitHub’s 403 rate limit, Retry-After 60s)',
      retryAfterMs: 60_000,
    })
    const primary = scripted([
      new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
    ])
    expect(await createFetcher({ ...options, fetch: primary.fetch })(SEARCH)).toEqual({
      ok: false,
      status: 429,
      detail: 'HTTP 429 (GitHub’s 403 rate limit, x-ratelimit-remaining 0)',
    })
    const refused = scripted([
      new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '29' } }),
    ])
    expect(await createFetcher({ ...options, fetch: refused.fetch })(SEARCH)).toEqual({
      ok: false,
      status: 403,
      detail: 'HTTP 403 (x-ratelimit-remaining 29)',
    })
    // Retry-After on another host's 403 is that host's business.
    const other = scripted([new Response('', { status: 403, headers: { 'Retry-After': '60' } })])
    expect(await createFetcher({ ...APP, fetch: other.fetch, sleep })(XAI)).toMatchObject({
      status: 403,
    })
  })

  it('treats "Retry-After: 0" as no wait beyond the fixed backoff', async () => {
    sleeps.length = 0
    const { fetch, calls } = scripted([
      new Response('', { status: 429, headers: { 'Retry-After': '0' } }),
      new Response('', { status: 429, headers: { 'Retry-After': '0' } }),
      new Response('ok'),
    ])
    expect(await createFetcher({ ...APP, fetch, sleep })(XAI)).toMatchObject({ ok: true })
    expect(calls).toHaveLength(3)
    expect(sleeps).toEqual([500, 2000])
  })

  it('reads Retry-After as seconds or as an HTTP date, and nothing else', () => {
    expect(parseRetryAfter('120')).toBe(120_000)
    expect(
      parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT', Date.parse('2026-10-21T07:27:00Z')),
    ).toBe(60_000)
    expect(
      parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT', Date.parse('2026-10-21T08:00:00Z')),
    ).toBe(0)
    expect(parseRetryAfter(null)).toBeNull()
    expect(parseRetryAfter('soon')).toBeNull()
  })

  it('says where a redirect led', async () => {
    const response = new Response('ok')
    Object.defineProperties(response, {
      redirected: { value: true },
      url: { value: 'https://example.com/successor.md' },
    })
    const { fetch } = scripted([response])
    expect(await createFetcher({ ...APP, fetch, sleep })(XAI)).toMatchObject({
      ok: true,
      moved_to: 'https://example.com/successor.md',
    })
  })

  it('does not retry a 4xx — that is the source’s answer', async () => {
    const { fetch, calls } = scripted([new Response('gone', { status: 404 })])
    const outcome = await createFetcher({ ...APP, fetch, sleep })(XAI)
    expect(outcome).toEqual({ ok: false, status: 404, detail: 'HTTP 404' })
    expect(calls).toHaveLength(1)
  })

  it('gives up after three attempts when fetch keeps throwing', async () => {
    sleeps.length = 0
    const { fetch, calls } = scripted([
      new Error('ECONNRESET'),
      new Error('ECONNRESET'),
      new Error('ECONNRESET'),
    ])
    const outcome = await createFetcher({ ...APP, fetch, sleep })(XAI)
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.detail).toBe('fetch threw: Error: ECONNRESET after 3 attempts')
    expect(calls).toHaveLength(FETCH_ATTEMPTS)
    expect(sleeps).toEqual([500, 2000])
  })

  it('counts bytes, not code units', async () => {
    const { fetch } = scripted([new Response('€')])
    const outcome = await createFetcher({ ...APP, fetch, sleep })(XAI)
    expect(outcome).toMatchObject({ ok: true, bytes: 3 })
  })

  it('gives every attempt a deadline, and follows redirects when nothing is at stake', async () => {
    const { fetch, calls } = scripted([new Response('# models')])
    await createFetcher({ ...APP, fetch, sleep })(XAI)
    expect(calls[0]).toMatchObject({ aborts: true, redirect: 'follow' })
  })

  describe('per-attempt deadline', () => {
    afterEach(() => vi.restoreAllMocks())

    it('is FETCH_TIMEOUT_MS, or the source’s own fetch_timeout_s when it sets one', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')
      const { fetch } = scripted([new Response('# models'), new Response('# models')])
      const fetcher = createFetcher({ ...APP, fetch, sleep })
      await fetcher(XAI)
      await fetcher({ ...XAI, timeout_ms: 60_000 })
      expect(timeout.mock.calls).toEqual([[FETCH_TIMEOUT_MS], [60_000]])
    })
  })
})

// The key is chosen from the URL we were handed. Following a redirect would
// hand it to whichever host answered — the fetch spec strips Authorization
// across origins, but a secret should not rest on someone else's invariant.
describe('createFetcher, credentialed', () => {
  const KEYED: FetchSource = {
    source_id: 'openrouter-rankings-daily',
    url: 'https://openrouter.ai/api/v1/datasets/rankings-daily',
    ext: 'json',
  }
  const WITH_KEY = { ...APP, openrouterApiKey: 'or-test-key' }

  it('refuses to chase a redirect, and never asks fetch to follow one', async () => {
    const { fetch, calls } = scripted([new Response('', { status: 302 })])
    const outcome = await createFetcher({ ...WITH_KEY, fetch, sleep })(KEYED)
    expect(outcome).toEqual({ ok: false, status: 302, detail: REDIRECT_REFUSED })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ redirect: 'manual', authorization: 'Bearer or-test-key' })
  })

  it('still serves a plain 200', async () => {
    const { fetch } = scripted([new Response('{"rankings":[]}')])
    const outcome = await createFetcher({ ...WITH_KEY, fetch, sleep })(KEYED)
    expect(outcome).toMatchObject({ ok: true, status: 200, text: '{"rankings":[]}' })
  })
})

describe('readCappedBody', () => {
  it('returns the body when it fits', async () => {
    expect(await readCappedBody(new Response('abc'), 3)).toEqual({ text: 'abc', bytes: 3 })
  })

  it('abandons a body that runs over the cap mid-stream', async () => {
    expect(await readCappedBody(new Response('abcdef'), 3)).toBeNull()
  })

  it('refuses on a declared content-length before reading anything', async () => {
    const response = new Response('short', {
      headers: { 'content-length': String(MAX_BODY_BYTES + 1) },
    })
    expect(await readCappedBody(response, MAX_BODY_BYTES)).toBeNull()
    // Untouched: the refusal cost nothing.
    expect(response.bodyUsed).toBe(false)
  })

  it('reports the oversized source as a failed run, without retrying it', async () => {
    const { fetch, calls } = scripted([
      new Response('short', { headers: { 'content-length': String(MAX_BODY_BYTES + 1) } }),
    ])
    const outcome = await createFetcher({ ...APP, fetch, sleep })(XAI)
    expect(outcome).toEqual({ ok: false, status: 200, detail: BODY_TOO_LARGE })
    expect(calls).toHaveLength(1)
  })
})
