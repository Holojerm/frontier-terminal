import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { fillFromFixtures, type FixtureFillReport } from '../server/dev/fixture-fill'
import { fixtureText, raw } from '#layers/core/test/pipeline/fixtures'
import { memoryStore } from '#layers/core/test/pipeline/harness'

// The offline fill, as dev:fixtures and the browser suites run it. The suites
// sweep whatever the fill stores, so a page whose rows the fill stops reaching
// would go back to being checked as an empty state with every gate green.
// These pin the rows the filed-figure pages need: /exposure, /dependencies,
// /ground-truth and /revenue.

// Six polls of every fixture source, then the recipes and theses, in workerd.
const FILL = 120_000

const sourcesYaml = fixtureText('sources.yaml')

// Advances a second per read, so the time-derived snapshot ids stay unique.
let clock = Date.parse('2026-11-20T02:00:00Z')
const now = () => new Date((clock += 1000))
const ctx = () => queryContext(sourcesYaml, null, now)

let report: FixtureFillReport

beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  report = await fillFromFixtures({
    db,
    raw,
    readRaw: async (key) => (await env.BLOB.get(key))?.text() ?? null,
    lock: memoryStore(),
    sourcesYaml,
    read: fixtureText,
    now,
    surveyLockRetry: { retries: 0, delayMs: 0 },
  })
}, FILL)

describe('the fixture fill', () => {
  it('runs every poll and reads every filed-facts document it asks for', () => {
    expect(report.polls.map((p) => p.status)).toEqual(report.polls.map(() => 'ran'))
    expect(report.filed_facts.deferred).toBe(0)
    const failed = report.filed_facts.reads.filter((r) => r.status === 'failed')
    expect(failed).toEqual([])
    const kinds = (kind: string) => report.filed_facts.reads.filter((r) => r.kind === kind)
    expect(kinds('companyfacts').map((r) => r.ticker)).toEqual([
      'MSFT',
      'GOOGL',
      'AMZN',
      'META',
      'ORCL',
    ])
    expect(kinds('instance').map((r) => r.ticker)).toEqual(['MSFT', 'GOOGL', 'AMZN'])
    expect(kinds('release').map((r) => r.ticker)).toEqual(['GOOGL', 'AMZN', 'META', 'ORCL'])
  })

  it('gives /exposure a series per filer and the facts on each lab', async () => {
    const { filers, series } = await queryExposure(db, ctx())
    expect(filers.map((f) => f.ticker).sort()).toEqual(['AMZN', 'GOOGL', 'META', 'MSFT', 'ORCL'])
    for (const f of filers) expect(series.some((s) => s.ticker === f.ticker)).toBe(true)
    expect(series.some((s) => s.group === 'openai' && s.ticker === 'MSFT')).toBe(true)
    expect(series.some((s) => s.group === 'anthropic' && s.ticker === 'AMZN')).toBe(true)
  })

  it('gives /credit the committed term sheets and CoreWeave’s notes', async () => {
    expect(report.credit.rate_limited).toBe(false)
    expect(report.credit.read.filter((r) => r.status === 'failed')).toEqual([])
    const data = await queryCredit(db)
    const oracle = data.issuers.find((i) => i.ticker === 'ORCL')!
    expect(oracle.deals.map((d) => d.spread_5y)).toEqual([115, 275])
    const coreweave = data.issuers.find((i) => i.ticker === 'CRWV')!
    expect(coreweave.deals.length).toBeGreaterThan(0)
  })

  it('gives /credit the committed 10-Qs’ off-balance-sheet obligations', async () => {
    expect(report.obligations.rate_limited).toBe(false)
    expect(report.obligations.read.filter((r) => r.status === 'failed')).toEqual([])
    const data = await queryObligations(db)
    const latest = (ticker: string, kind: ObligationKind) =>
      data.issuers.find((i) => i.ticker === ticker)!.series.find((s) => s.kind === kind)!.latest
    expect(latest('ORCL', 'lease-not-commenced').value).toBe(288e9)
    expect(latest('NVDA', 'guarantee').value).toBe(108.5e9)
    expect(latest('META', 'residual-value-guarantee').value).toBe(41_493e6)
  })

  it('gives /credit the committed raise filings: CoreWeave’s June notes and December shares', async () => {
    expect(report.raises.rate_limited).toBe(false)
    expect(report.raises.read.filter((r) => r.status === 'failed')).toEqual([])
    const data = await queryRaises(db)
    const coreweave = data.issuers.find((i) => i.ticker === 'CRWV')!
    const shares = coreweave.raises.find((r) => r.instrument === 'common-stock')!
    // Its fee exhibit is the feed’s primary document: read through the filing index.
    expect(shares).toMatchObject({ amount: 2_999_999_785, price: 60, warrants: 50_000_000 })
    expect(shares.source_url).toMatch(/coreweave-finalprosupp\.htm$/)
    const notes = coreweave.raises.filter((r) => r.instrument === 'notes' && r.event === 'closed')
    expect(notes.map((n) => [n.currency, n.amount])).toEqual(
      expect.arrayContaining([
        ['USD', 1_250_000_000],
        ['EUR', 2_000_000_000],
      ]),
    )
    expect(coreweave.filings.not_a_raise).toBeGreaterThan(0)
  })

  it('gives /credit the cash-flow check, the at-the-market sales and the Form D rounds', async () => {
    expect(report.financing.rate_limited).toBe(false)
    expect(report.financing.read.map((r) => r.status)).toEqual(
      report.financing.read.map(() => 'read'),
    )
    expect(report.form_d.read.map((r) => r.status)).toEqual(report.form_d.read.map(() => 'read'))
    const data = await queryRaises(db)
    const hut = data.issuers.find((i) => i.ticker === 'HUT')!
    const nine = hut.financing.find((f) => f.period_end === '2026-09-30' && f.months === 9)!
    expect(nine.filed.debt).toBe(7_700_000_000)
    expect(nine.filed.atm).toBe(120_120_000 + 144_088_000)
    expect(hut.atm_sales.length).toBeGreaterThan(0)
    const oracle = data.issuers.find((i) => i.ticker === 'ORCL')!
    expect(oracle.atm_sales.map((a) => a.amount)).toEqual([19_900_000_000])
    const crusoe = data.private.find((p) => p.entity_id === 'crusoe')!
    // The 2024 amendment and the three notices since: four offerings, one notice each.
    expect(crusoe.offerings).toHaveLength(4)
    expect(crusoe.sold_usd).toBeGreaterThan(3_108_543_889)
    expect(data.private.find((p) => p.entity_id === 'lambda')!.sold_usd).toBe(0)
  })

  it('gives /revenue a lab’s prospectus, both registration filings read', async () => {
    const { issuers } = await queryProspectus(db, ctx())
    expect(issuers.map((i) => i.provider)).toEqual(['anthropic'])
    const [anthropic] = issuers
    expect(anthropic!.filings.map((f) => f.form)).toEqual(['S-1/A', 'S-1'])
    expect(anthropic!.statement.lines.length).toBeGreaterThan(0)
    expect(anthropic!.commitments.length).toBeGreaterThan(0)
    expect(anthropic!.concentration.length).toBeGreaterThan(0)
    expect(anthropic!.risk_factors.latest.sections.length).toBeGreaterThan(0)
    expect(anthropic!.risk_factors.diffs.length).toBeGreaterThan(0)

    const revenue = await queryRevenue(db, ctx())
    const lab = revenue.providers.find((p) => p.provider === 'anthropic')
    expect(lab?.periods.length).toBeGreaterThan(0)
  })

  it('gives /dependencies a line in each direction and a sized lab', async () => {
    const { nodes, edges } = await queryDependencies(db, ctx())
    expect(edges.some((e) => e.kind === 'buys')).toBe(true)
    expect(edges.some((e) => e.kind === 'funds')).toBe(true)
    expect(edges.map((e) => e.id)).toEqual(
      expect.arrayContaining(['MSFT>openai:funds', 'AMZN>anthropic:funds']),
    )
    expect(nodes.find((n) => n.id === 'anthropic')?.contracts?.value).toBeGreaterThan(0)
    expect(nodes.find((n) => n.id === 'MSFT')?.capex?.value).toBeGreaterThan(0)
  })

  it('gives /ground-truth guidance to score against a filed year', async () => {
    const { guidance } = await queryGroundTruth(db, ctx())
    expect(guidance.rows.map((r) => r.ticker).sort()).toEqual(['AMZN', 'GOOGL', 'META', 'ORCL'])
  })
})
