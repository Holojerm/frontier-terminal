import { beforeEach, describe, expect, it } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { parseCompanyConcept } from '../../companies/server/calls/actuals'
import {
  allCalls,
  callKey,
  forwardCallViews,
  recordCalls,
  resolveForwardCalls,
} from '../server/signals/forward-calls'
import { guidanceBiasCalls } from '../server/signals/forward-rules'
import { forwardScoreboard } from '../shared/utils/forward-scoreboard'
import { callTitle } from '../shared/utils/signals'

// The 2026-12-07 audit of /signals: Intel's "2030 revenue" call, read from a
// sentence about free cash flow on a 2023 call, and several calls on one
// company, metric and period. Fixtures: what production served that day.

const APP = 'https://frontierterm.com'
const NONE = { providers: [] }

const AUDIT = JSON.parse(fixtureText('fixtures/calls/forward-calls-2026-12-07.json')) as {
  forward_calls: ForwardCall[]
  guidance: {
    ticker: string
    call_date: string
    metric: string
    unit: string
    bound: string
    period_end: string
    low: number
    high: number
    quote: string
    source: string
    source_url: string
    page_url: string
    first_seen_at: string
  }[]
}
const INTC_CONCEPT_URL =
  'https://data.sec.gov/api/xbrl/companyconcept/CIK0000050863/us-gaap/RevenueFromContractWithCustomerExcludingAssessedTax.json'

beforeEach(async () => {
  for (const t of [
    schema.forwardCalls,
    schema.forwardCallScores,
    schema.filedFacts,
    schema.filedGuidance,
    schema.guidanceResolutions,
  ]) {
    await db.delete(t)
  }
})

/** A production call as its stored row, the way the recorder of the day wrote it. */
const rowOf = (c: ForwardCall): typeof schema.forwardCalls.$inferInsert => ({
  id: c.id,
  rule: c.rule,
  kind: c.kind,
  ticker: c.ticker,
  metric: c.metric,
  fiscal_year: c.fiscal_year,
  fiscal_quarter: c.fiscal_quarter,
  period_start: c.period.start,
  period_end: c.period.end,
  label: c.label,
  resolves_from: c.resolves_from,
  methods: JSON.stringify(c.methods),
  inputs: JSON.stringify(c.inputs),
  note: c.note,
  recorded_at: c.recorded,
  source_url: `${APP}/signals#call-${c.id}`,
  fetched_at: c.recorded,
})

const storeAudit = async () => {
  for (const c of AUDIT.forward_calls) await db.insert(schema.forwardCalls).values(rowOf(c))
}

/** The calls that stand from the audit's set: the first per key, with Intel's 2030 call gone. */
const STANDING = [
  // Micron Q1 FY2027: the hand call, and the prints call from the fuller 20-day window
  // (recorded in the same minute as the 10-day one).
  'mu-revenue-fy2027q1',
  'pr-mu-kr-semiconductors-d20-2026-11-30',
  // The hand calls (2026-11-21) came before the guidance rule's.
  'dell-revenue-fy2027',
  'amzn-revenue-2026q4',
  'be-revenue-2026q4',
  // Two guidance calls recorded in one run: the newer guidance stands.
  'gb-orcl-revenue-2027-05-31-2026-06-10',
  'gb-smci-revenue-2027-06-30-2026-11-03',
  'gb-pnw-capex-2026-12-31-2026-11-03',
]
const DROPPED = [
  'gb-intc-revenue-2030-12-31-2023-01-26',
  'pr-mu-kr-semiconductors-d10-2026-11-30',
  'gb-dell-revenue-2027-01-31-2026-09-01',
  'gb-dell-revenue-2027-01-31-2026-11-24',
  'gb-amzn-revenue-2026-12-31-2026-10-29',
  'gb-be-revenue-2026-12-31-2026-10-22',
  'gb-orcl-revenue-2027-05-31-2026-03-10',
  'gb-smci-revenue-2027-06-30-2026-08-11',
  'gb-pnw-capex-2026-12-31-2026-08-04',
]

describe('the audit’s stored calls, read', () => {
  it('fixture: holds the duplicates and Intel’s 2030 call the audit found', () => {
    expect(AUDIT.forward_calls).toHaveLength(37)
    const ids = AUDIT.forward_calls.map((c) => c.id)
    for (const id of [...STANDING, ...DROPPED]) expect(ids).toContain(id)
    const keys = AUDIT.forward_calls.map(callKey)
    expect(new Set(keys).size).toBeLessThan(keys.length)
  })

  it('shows one call per company, metric, period and line: the first recorded', async () => {
    await storeAudit()
    const ids = (await allCalls(db)).map((c) => c.id)
    for (const id of STANDING) expect(ids, id).toContain(id)
    for (const id of DROPPED) expect(ids, id).not.toContain(id)
    expect(ids).toHaveLength(37 - DROPPED.length)
    const views = await forwardCallViews(db)
    expect(new Set(views.map(callKey)).size).toBe(views.length)
    // The scoreboard counts the calls that stand.
    expect(forwardScoreboard(views).open).toBe(views.filter((v) => v.kind === 'forecast').length)
    expect(forwardScoreboard(views).open).toBeLessThan(
      AUDIT.forward_calls.filter((c) => c.kind === 'forecast').length,
    )
  })

  it('scores only the calls that stand', async () => {
    await storeAudit()
    // Micron's Q1 FY2027 revenue, filed after every call on it.
    await db.insert(schema.filedFacts).values({
      id: 'mu-q1-fy2027',
      ticker: 'MU',
      cik: '0000723125',
      concept: 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax',
      dims: '',
      start: '2026-09-01',
      end: '2026-11-30',
      value: 70e9,
      unit: 'USD',
      form: '10-Q',
      filed: '2026-12-18',
      accession_no: '0000723125-26-000100',
      basis: 'companyconcept',
      raw_key: 'k',
      first_seen_at: '2026-12-18T22:00:00Z',
      source_url: 'https://data.sec.gov/x',
      fetched_at: '2026-12-18T22:00:00Z',
    })
    expect(await resolveForwardCalls(db, NONE, new Date('2026-12-20T07:10:00Z'))).toBe(2)
    const scored = new Set((await db.select().from(schema.forwardCallScores)).map((s) => s.call_id))
    expect([...scored].sort()).toEqual([
      'mu-revenue-fy2027q1',
      'pr-mu-kr-semiconductors-d20-2026-11-30',
    ])
  })
})

describe('the audit’s calls, recorded as they came', () => {
  it('writes no second call on a target, and no call beyond the horizon', async () => {
    const runs = new Map<string, ForwardCall[]>()
    for (const c of AUDIT.forward_calls) runs.set(c.recorded, [...(runs.get(c.recorded) ?? []), c])
    for (const [at, calls] of [...runs].sort(([a], [b]) => a.localeCompare(b)))
      await recordCalls(db, calls, APP, new Date(at.length > 10 ? at : `${at}T07:10:00Z`))
    const stored = (await db.select().from(schema.forwardCalls)).map((r) => r.id)
    for (const id of STANDING) expect(stored, id).toContain(id)
    for (const id of DROPPED) expect(stored, id).not.toContain(id)
    // A raised Dell guide the day after: the target is held, so nothing is written.
    const dell = AUDIT.forward_calls.find((c) => c.id === 'gb-dell-revenue-2027-01-31-2026-11-24')!
    const later = { ...dell, id: 'gb-dell-revenue-2027-01-31-2026-12-01', recorded: '2026-12-02' }
    expect(await recordCalls(db, [later], APP, new Date('2026-12-02T07:10:00Z'))).toBe(0)
  })
})

const statement = (
  ticker: string,
  over: Partial<typeof schema.filedGuidance.$inferInsert> = {},
) => {
  const g = AUDIT.guidance.find((x) => x.ticker === ticker)!
  const year = Number(g.period_end.slice(0, 4))
  return {
    id: `g-${ticker}-${Math.random().toString(36).slice(2)}`,
    ticker,
    cik: ticker === 'INTC' ? '0000050863' : '0001996810',
    accession_no: '',
    filed: g.call_date,
    fiscal_year: year,
    low: g.low,
    high: g.high,
    sentence: g.quote,
    raw_key: 'k',
    // Read after the rule began, as Intel's was; GE Vernova's was read the day before.
    first_seen_at: '2026-11-22T22:23:40.639Z',
    source: g.source,
    metric: g.metric,
    unit: g.unit,
    bound: g.bound,
    fiscal_quarter: null,
    period_start: `${year}-01-01`,
    period_end: g.period_end,
    page_url: g.page_url,
    method: 'parser',
    source_url: g.source_url,
    fetched_at: g.first_seen_at,
    ...over,
  }
}

describe('guidance too far out or too small to be a forecast', () => {
  it('records no call on a period ending more than two years after its guidance call', async () => {
    // Intel's 2030 figure, read once 2030 is less than a year off: its call was in 2023.
    await db.insert(schema.filedGuidance).values(statement('INTC'))
    expect(await guidanceBiasCalls(db, new Date('2029-06-01T07:10:00Z'))).toEqual([])
    // GE Vernova's 2028 target from its January 2026 call, read in 2027.
    await db.delete(schema.filedGuidance)
    await db.insert(schema.filedGuidance).values(statement('GEV'))
    expect(await guidanceBiasCalls(db, new Date('2027-03-01T07:10:00Z'))).toEqual([])
    // The same figure guided on a call within two years of 2028's end is a call.
    await db.delete(schema.filedGuidance)
    await db.insert(schema.filedGuidance).values(statement('GEV', { filed: '2027-02-01' }))
    expect(await guidanceBiasCalls(db, new Date('2027-03-01T07:10:00Z'))).toHaveLength(1)
  })

  it('records no call far below the company’s newest filed year when the year before isn’t filed', async () => {
    const facts = parseCompanyConcept(
      fixtureText('fixtures/calls/intc-revenue-companyconcept.json'),
      '0000050863',
    )
    for (const [i, f] of facts.entries())
      await db.insert(schema.filedFacts).values({
        ...f,
        id: `intc-${i}`,
        ticker: 'INTC',
        cik: '0000050863',
        dims: '',
        unit: 'USD',
        basis: 'companyconcept',
        raw_key: `k${i}`,
        first_seen_at: `${f.filed}T22:00:00Z`,
        source_url: INTC_CONCEPT_URL,
        fetched_at: '2026-12-08T03:27:14Z',
      })
    // Intel's $2 billion, as if guided for 2027 on its October 2026 call: 2026
    // isn't filed, and 2025's $52.9 billion makes it a misread.
    const as2027 = { filed: '2026-10-30', fiscal_year: 2027 }
    const at = new Date('2026-11-26T07:10:00Z')
    await db.insert(schema.filedGuidance).values(
      statement('INTC', {
        ...as2027,
        period_start: '2027-01-01',
        period_end: '2027-12-31',
      }),
    )
    expect(await guidanceBiasCalls(db, at)).toEqual([])
    // A figure on Intel's scale is a call.
    await db.delete(schema.filedGuidance)
    await db.insert(schema.filedGuidance).values(
      statement('INTC', {
        ...as2027,
        period_start: '2027-01-01',
        period_end: '2027-12-31',
        low: 55e9,
        high: 55e9,
      }),
    )
    expect(await guidanceBiasCalls(db, at)).toHaveLength(1)
  })
})

describe('callTitle', () => {
  it('names the prints line, so its call does not read as a second copy of the hand call', () => {
    // /signals, 2026-12-09: both Micron Q1 FY2027 rows read "Micron revenue, Q1 FY2027".
    const label = 'Micron revenue, Q1 FY2027'
    expect(callTitle({ label, rule: 'hand' })).toBe(label)
    expect(callTitle({ label, rule: 'prints-ratio' })).toBe(
      'Micron revenue, Q1 FY2027, from monthly prints',
    )
  })
})
