import { beforeEach, describe, expect, it } from 'vitest'

import { JUDGE_EXCLUDED_ENTITY_TYPES } from '#layers/core/server/pipeline/judge/pending'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import curated from '../server/curated/token-claims.json'
import { extractVolumes, perDay, volumesIn } from '../server/tokens/extract'
import { curatedClaims } from '../server/tokens/curated'
import { readCallTokens, syncTokenPages } from '../server/tokens/ingest'
import { TOKEN_CLAIM_RULE, writeTokenClaimAlerts } from '../server/tokens/alerts'

// The token-claims ledger: the call-text reader on sentences from Microsoft's and Alphabet's
// own transcripts (read 2026-12-05), the reader over a held document, the hand-read pages,
// the payload, and the rule.

const v = (s: string) => volumesIn(s).map((x) => [x.tokens, x.per, x.qualifier])

describe('volumesIn', () => {
  it('reads each stated volume with its period and qualifier', () => {
    expect(
      v(
        'We processed over 100 trillion tokens this quarter, up 5X year-over-year – including a record 50 trillion tokens last month alone.',
      ),
    ).toEqual([
      [100e12, 'quarter', 'more_than'],
      [50e12, 'month', 'exact'],
    ])
    // The figure after the word, with the period after the figure.
    expect(
      v(
        'And when we look narrowly at just the number of tokens served by Foundry APIs, we processed over 500 trillion this year, up over 7X.',
      ),
    ).toEqual([[500e12, 'year', 'more_than']])
    expect(
      v(
        'Our first-party model APIs are now processing nearly 32 billion tokens per minute, 40% more than last quarter and more than four times what we processed a year ago.',
      ),
    ).toEqual([[32e9, 'minute', 'nearly']])
    expect(
      v('Our model APIs are now processing approximately 22 billion tokens per minute.'),
    ).toEqual([[22e9, 'minute', 'about']])
    expect(v('We now process over 1,300 trillion monthly tokens across our surfaces.')).toEqual([
      [1300e12, 'month', 'more_than'],
    ])
  })

  it('keeps "by our customers" but drops the figure it compares against', () => {
    expect(
      v(
        'Our first party models now process more than 16 billion tokens per minute via direct API use by our customers, up from 10 billion last quarter .',
      ),
    ).toEqual([[16e9, 'minute', 'more_than']])
  })

  it('leaves out customer counts, milestones, per-GPU figures, forecasts and other units', () => {
    for (const s of [
      'Over the past 12 months, 330 Google Cloud customers each processed over one trillion tokens.',
      'Over the last 12 months, more than 2,000 enterprises consumed over 100 billion tokens.',
      '35 reached the ten trillion token milestone.',
      'All up, over 300 customers are on track to process over one trillion tokens on Foundry this year, accelerating 30% quarter-over-quarter.',
      'Maia 200 is already delivering up to 1.7 times more tokens per watt across AI experiences in Teams and Copilot.',
      'Revenue was $5 billion this quarter and we served more tokens than ever.',
      'We trained on 15 trillion tokens.',
    ]) {
      expect(volumesIn(s), s).toEqual([])
    }
  })

  it('keeps one claim per figure and period across a document, and spreads it per day', () => {
    const s = {
      text: 'Our model APIs are now processing approximately 22 billion tokens per minute.',
    }
    expect(extractVolumes([s, s])).toHaveLength(1)
    expect(perDay(22e9, 'minute')).toBe(22e9 * 1440)
    expect(perDay(19e12, 'to_date')).toBeNull()
  })
})

describe('the hand-read pages', () => {
  it('parse, each quote at most 25 words, figures positive', () => {
    const claims = curatedClaims(curated)
    for (const c of claims) {
      expect(c.quote.split(/\s+/).length, c.url).toBeLessThanOrEqual(25)
      expect(c.published <= c.read_at.slice(0, 10), c.url).toBe(true)
    }
  })

  it('refuse a quote over 25 words and an unknown period', () => {
    const one = {
      company: 'Example',
      lab: null,
      url: 'https://example.com/post',
      published: '2026-11-01',
      read_at: '2026-12-05T12:00:00Z',
      quote: 'We serve 7 trillion tokens a day.',
      tokens: 7e12,
      per: 'day',
      qualifier: 'exact',
      scope: 'all inference',
    }
    expect(curatedClaims({ _comment: '', claims: [one] })).toHaveLength(1)
    expect(() =>
      curatedClaims({ _comment: '', claims: [{ ...one, quote: 'word '.repeat(26).trim() }] }),
    ).toThrow(/25 words/)
    expect(() => curatedClaims({ _comment: '', claims: [{ ...one, per: 'hour' }] })).toThrow()
  })
})

const ALPHABET_Q3 = [
  'Our first-party model APIs are now processing nearly 32 billion tokens per minute, 40% more than last quarter and more than four times what we processed a year ago.',
  'Over the past 12 months, more than 2,600 customers have used at least 100 billion tokens.',
]
const ALPHABET_Q2 = [
  'Our model APIs are now processing approximately 22 billion tokens per minute.',
]

const doc = (over: Partial<typeof schema.callDocuments.$inferInsert>) => ({
  id: `doc-${Math.random().toString(36).slice(2)}`,
  ticker: 'GOOGL',
  call_date: '2026-10-28',
  period_label: 'Q3 2026',
  fiscal_year: 2026,
  fiscal_quarter: 3,
  kind: 'transcript',
  url: 'https://example.com/googl-q3.pdf',
  page_url: 'https://abc.xyz/investor/events/q3-2026',
  status: 'read',
  first_seen_at: '2026-10-28T23:00:00Z',
  source_url: 'https://example.com/googl-q3.pdf',
  fetched_at: '2026-10-28T23:00:00Z',
  ...over,
})

const texts = new Map<string, string>()
const readRaw = async (key: string) => texts.get(key) ?? null
const hold = (key: string, sentences: readonly string[]) =>
  texts.set(
    key,
    JSON.stringify({
      url: key,
      sentences: sentences.map((text) => ({ text, page: 1, at_ms: null, speaker: null })),
    }),
  )

beforeEach(async () => {
  texts.clear()
  for (const t of [schema.alerts, schema.changes, schema.tokenClaims, schema.callDocuments])
    await db.delete(t)
})

describe('readCallTokens', () => {
  it('reads each held text once, newest call first, one claim for the release and the call', async () => {
    hold('calls/googl/q3', ALPHABET_Q3)
    hold('calls/googl/q3-release', ALPHABET_Q3.slice(0, 1))
    hold('calls/googl/q2', ALPHABET_Q2)
    await db.insert(schema.callDocuments).values([
      doc({ raw_key: 'calls/googl/q3' }),
      doc({ raw_key: 'calls/googl/q3-release', kind: 'exhibit', page_url: null }),
      doc({
        raw_key: 'calls/googl/q2',
        call_date: '2026-07-22',
        url: 'https://example.com/googl-q2.pdf',
      }),
      // Not read yet, so not this reader's.
      doc({ status: 'pending', raw_key: null }),
    ])
    const now = new Date('2026-10-29T06:00:00Z')
    expect(await readCallTokens(db, { readRaw, now })).toEqual({ documents: 3, claims: 3 })
    const rows = await db.select().from(schema.tokenClaims)
    // The release and the transcript state the same figure on the same day: one row.
    expect(rows.map((r) => [r.stated_on, r.tokens, r.per, r.lab]).sort()).toEqual([
      ['2026-07-22', 22e9, 'minute', 'google'],
      ['2026-10-28', 32e9, 'minute', 'google'],
    ])
    expect(rows.find((r) => r.stated_on === '2026-10-28')).toMatchObject({
      stated_by: 'Alphabet',
      ticker: 'GOOGL',
      qualifier: 'nearly',
      origin: 'call',
    })
    expect(await readCallTokens(db, { readRaw, now })).toEqual({ documents: 0, claims: 0 })
  })

  it('serves the claims newest first, cut to one lab', async () => {
    hold('calls/googl/q3', ALPHABET_Q3)
    hold('calls/msft', [
      'We processed over 100 trillion tokens this quarter, up 5X year-over-year – including a record 50 trillion tokens last month alone.',
    ])
    await db.insert(schema.callDocuments).values([
      doc({ raw_key: 'calls/googl/q3' }),
      doc({
        ticker: 'MSFT',
        call_date: '2025-04-30',
        raw_key: 'calls/msft',
        url: 'https://example.com/msft',
      }),
    ])
    await readCallTokens(db, { readRaw, now: new Date('2026-10-29T06:00:00Z') })
    const ctx = queryContext(fixtureText('sources.yaml'), null)
    const data = await queryTokenClaims(db, ctx)
    expect(data.rows.map((r) => [r.company, r.per])).toEqual([
      ['Alphabet', 'minute'],
      // Same day: the larger daily figure first (50 trillion in a month beats 100 in a quarter).
      ['Microsoft', 'month'],
      ['Microsoft', 'quarter'],
    ])
    expect(data.companies.map((c) => [c.company, c.claims, c.latest.per])).toEqual([
      ['Alphabet', 1, 'minute'],
      ['Microsoft', 2, 'month'],
    ])
    expect(tokenClaimText(data.rows[0]!)).toBe('nearly 32 billion tokens a minute')
    const google = tokenClaimsForLab(data, 'google')
    expect(google.rows.map((r) => r.company)).toEqual(['Alphabet'])
    expect(tokenClaimsForLab(data, 'anthropic').rows).toEqual([])
  })
})

describe('syncTokenPages', () => {
  it('mirrors the file and deletes a page row whose entry left it', async () => {
    await db.insert(schema.tokenClaims).values({
      id: 'gone',
      stated_by: 'Example',
      stated_on: '2026-01-01',
      tokens: 1e12,
      per: 'day',
      qualifier: 'exact',
      quote: 'One trillion tokens a day.',
      origin: 'page',
      first_seen_at: '2026-01-02T00:00:00Z',
      source_url: 'https://example.com',
      fetched_at: '2026-01-02T00:00:00Z',
    })
    const n = await syncTokenPages(db, new Date('2026-12-05T12:00:00Z'))
    const rows = await db.select().from(schema.tokenClaims)
    expect(n).toBe(curatedClaims(curated).length)
    expect(rows).toHaveLength(n)
    expect(rows.every((r) => r.origin === 'page')).toBe(true)
  })
})

describe('the token-claims rule', () => {
  it('alerts once on a fresh claim, beside the previous figure over the same period', async () => {
    hold('calls/googl/q2', ALPHABET_Q2)
    await db
      .insert(schema.callDocuments)
      .values(
        doc({ raw_key: 'calls/googl/q2', call_date: '2026-07-22', url: 'https://example.com/q2' }),
      )
    // The backfill: a claim first held now but stated months ago is not news.
    const backfill = new Date('2026-10-20T06:00:00Z')
    await readCallTokens(db, { readRaw, now: backfill })
    expect((await writeTokenClaimAlerts(db, backfill)).written).toBe(0)

    hold('calls/googl/q3', ALPHABET_Q3)
    await db.insert(schema.callDocuments).values(doc({ raw_key: 'calls/googl/q3' }))
    const now = new Date('2026-10-29T06:00:00Z')
    await readCallTokens(db, { readRaw, now })
    expect(await writeTokenClaimAlerts(db, now)).toEqual({ written: 1, findings: 1 })

    const [alert] = await db.select().from(schema.alerts)
    expect(alert).toMatchObject({
      rule: TOKEN_CLAIM_RULE,
      severity: 'notable',
      headline:
        'Alphabet states nearly 32 billion tokens a minute, against about 22 billion tokens a minute on Jul 22, 2026',
    })
    expect(alert!.explanation).toContain('on its earnings call of Oct 28, 2026')
    const [change] = await db.select().from(schema.changes)
    expect(change).toMatchObject({
      entity_type: 'token_claim',
      change_type: 'modified',
      provider: 'google',
    })
    const ctx = queryContext(fixtureText('sources.yaml'), null, () => now)
    const feed = await queryAlerts(db, ctx, 20, 'alert', { topic: 'demand' })
    expect(feed.rows.map((a) => a.rule)).toEqual([TOKEN_CLAIM_RULE])

    expect((await writeTokenClaimAlerts(db, now)).written).toBe(0)
    // Days later the same claim is no longer fresh.
    expect((await writeTokenClaimAlerts(db, new Date('2026-11-05T06:00:00Z'))).findings).toBe(0)
  })

  it('keeps its rows from the judge', () => {
    expect(JUDGE_EXCLUDED_ENTITY_TYPES).toContain('token_claim')
  })
})
