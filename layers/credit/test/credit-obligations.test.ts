import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'

import { fixtureText, manifest } from '#layers/core/test/pipeline/fixtures'
import type { FetchOutcome, SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import { offBalanceSeverity } from '../server/obligation-alerts'
import { obligationSeries, type ObligationRow } from '../server/obligation-series'
import { feedsDue, periodicFilings, runObligationReads } from '../server/obligations'
import { classify, parseObligations } from '../server/parse/obligations'

// The obligations reader against the filings themselves (fixtures/credit/obligations/,
// fetched 2026-11-29 and trimmed to the blocks that matter; the manifest says how). Every
// figure below is the one the filing itself states.

const read = (name: string, cik: string, form = '10-Q') =>
  parseObligations(fixtureText(`fixtures/credit/obligations/${name}`), { cik, form })
const kinds = (doc: ReturnType<typeof read>) =>
  doc.facts.map((f) => [f.kind, f.as_of, f.value]).sort()

describe('the obligations a filing states', () => {
  it('reads Oracle’s own concept for leases not yet commenced', () => {
    const doc = read('oracle-10q-2026-08-31.html', '1341439')
    expect(doc.period_end).toBe('2026-08-31')
    expect(doc.facts).toHaveLength(1)
    expect(doc.facts[0]).toMatchObject({
      kind: 'lease-not-commenced',
      concept: 'orcl:LesseeOperatingLeaseLeaseNotYetCommencedLeaseCommitments',
      as_of: '2026-08-31',
      value: 288_000_000_000,
    })
    expect(doc.facts[0]!.quote).toContain('$288 billion of additional lease commitments')
    expect(doc.facts[0]!.quote).toContain('fifteen to nineteen years')
  })

  it('reads Microsoft’s generic concept as a lease from its sentence, one number on two tags', () => {
    const doc = read('microsoft-10q-2026-09-30.html', '789019')
    expect(doc.facts.map((f) => f.value)).toEqual([364_600_000_000, 364_600_000_000])
    expect(doc.facts.every((f) => f.kind === 'lease-not-commenced')).toBe(true)
    expect(doc.facts[0]!.quote).toBe(
      'As of September 30, 2026, we had additional leases, primarily for datacenters, that had not yet commenced of $364.6 billion, with some arrangements subject to certain contractual conditions being met.',
    )
  })

  it('reads Meta’s leases, its residual value guarantees and its most it could lose in the ventures', () => {
    const doc = read('meta-10q-2026-09-30.html', '1326801')
    expect(kinds(doc)).toEqual([
      ['lease-not-commenced', '2026-09-30', 355_730_000_000],
      ['residual-value-guarantee', '2025-12-31', 28_091_000_000],
      ['residual-value-guarantee', '2026-09-30', 41_493_000_000],
      ['vie-exposure', '2025-12-31', 45_952_000_000],
      ['vie-exposure', '2025-12-31', 5_580_000_000],
      ['vie-exposure', '2026-09-30', 6_750_000_000],
      ['vie-exposure', '2026-09-30', 68_404_000_000],
    ])
    const rvg = doc.facts.find((f) => f.kind === 'residual-value-guarantee')!
    expect(rvg.concept).toBe(
      'meta:UnrecordedUnconditionalPurchaseObligationResidualValueGuaranteeMaximum',
    )
    expect(rvg.dims).toContain('meta:TheVenturesMember')
    expect(rvg.quote).toBe('Maximum residual value guarantees 41,493 28,091')
  })

  it('reads Alphabet’s backstops, the credit derivatives they are booked as, and its guarantees', () => {
    const doc = read('alphabet-10q-2026-09-30.html', '1652044')
    expect(kinds(doc)).toEqual([
      ['credit-backstop', '2025-12-31', 16_940_000_000],
      ['credit-backstop', '2026-05-31', 10_000_000_000],
      ['credit-backstop', '2026-05-31', 10_000_000_000],
      ['credit-backstop', '2026-09-30', 48_012_000_000],
      ['guarantee', '2026-09-30', 16_200_000_000],
      ['guarantee', '2026-09-30', 6_600_000_000],
      ['lease-not-commenced', '2026-09-30', 130_500_000_000],
    ])
    const crux = doc.facts.find((f) => f.dims.includes('CruxAI'))!
    expect(crux.quote).toContain('Crux AI joint venture')
    const notional = doc.facts.find((f) => f.concept === 'us-gaap:DerivativeNotionalAmount')!
    expect(notional.dims).toContain('us-gaap:CreditRiskContractMember')
  })

  it('reads a credit-risk notional as a backstop only in a filing that says it books backstops so', () => {
    const dims: [string, string][] = [
      ['us-gaap:DerivativeInstrumentRiskAxis', 'us-gaap:CreditRiskContractMember'],
    ]
    expect(classify('us-gaap:DerivativeNotionalAmount', dims, '')).toBeNull()
    expect(
      classify('us-gaap:DerivativeNotionalAmount', dims, '', { backstopDerivatives: true }),
    ).toBe('credit-backstop')
  })

  it('reads NVIDIA’s guarantees: the total, the SB Energy part, and the same guarantee after the period', () => {
    const doc = read('nvidia-10q-2026-07-26.html', '1045810')
    expect(kinds(doc)).toEqual([
      ['guarantee', '2026-07-26', 105_000_000_000],
      ['guarantee', '2026-07-26', 108_500_000_000],
      ['guarantee', '2026-07-26', 3_500_000_000],
      ['guarantee', '2026-08-31', 105_000_000_000],
      ['lease-for-others', '2026-07-26', 20_000_000_000],
      ['lease-not-commenced', '2026-07-26', 25_000_000_000],
      ['vie-exposure', '2026-07-26', 4_700_000_000],
    ])
    const sb = doc.facts.find((f) => f.as_of === '2026-08-31')!
    expect(sb.dims).toContain('us-gaap:SubsequentEventMember')
    expect(sb.quote).toContain('capped at a total of $105 billion')
  })

  it('reads Amazon’s commitments-table row, cells spaced', () => {
    const doc = read('amazon-10q-2026-09-30.html', '1018724')
    expect(doc.facts).toHaveLength(1)
    expect(doc.facts[0]).toMatchObject({ kind: 'lease-not-commenced', value: 164_922_000_000 })
    expect(doc.facts[0]!.quote).toBe(
      'Leases not yet commenced 2,590 12,448 11,477 12,193 11,385 114,829 164,922',
    )
  })

  it('quotes CoreWeave’s sentence with the one it leans on', () => {
    const doc = read('coreweave-10q-2026-09-30.html', '1769628')
    const lease = doc.facts.find((f) => f.kind === 'lease-not-commenced')!
    expect(lease.value).toBe(47_400_000_000)
    expect(lease.quote).toMatch(
      /^As of September 30, 2026, the Company executed additional lease agreements/,
    )
    expect(lease.quote).toContain('associated with such leases is $47.4 billion')
    expect(doc.facts.find((f) => f.dims.includes('SuretyBond'))?.value).toBe(275_000_000)
  })

  it('reads AMD’s leases from its words when no tag states them', () => {
    const doc = read('amd-10q-2026-03-28.html', '2488')
    const lease = doc.facts.find((f) => f.kind === 'lease-not-commenced')!
    expect(lease).toMatchObject({
      concept: null,
      dims: '',
      as_of: '2026-03-28',
      value: 4_400_000_000,
    })
    expect(lease.quote).toContain('leases that have not yet commenced for $4.4 billion')
    expect(doc.facts.find((f) => f.kind === 'guarantee')?.value).toBe(4_100_000_000)
  })

  it('takes nothing from a lessor: Core Scientific’s leases not yet commenced are its income', () => {
    expect(read('core-scientific-10q-2026-09-30.html', '1839341').facts).toEqual([])
    expect(
      classify(
        'us-gaap:UnrecordedUnconditionalPurchaseObligationBalanceSheetAmount',
        [],
        'Our purchase obligations for power equipment were $34 billion.',
      ),
    ).toBeNull()
  })

  it('fails a document that is another company’s or another form', () => {
    const html = fixtureText('fixtures/credit/obligations/oracle-10q-2026-08-31.html')
    expect(() => parseObligations(html, { cik: '789019', form: '10-Q' })).toThrow(/CIK/)
    expect(() => parseObligations(html, { cik: '1341439', form: '10-K' })).toThrow(/10-Q/)
    expect(() => parseObligations('<html></html>', { cik: '1', form: '10-Q' })).toThrow(/inline/)
  })
})

describe('the submissions feed', () => {
  it('lists the original 10-Qs since 2024, not the 8-Ks, Form 4s or older 10-Qs', () => {
    const body = fixtureText('fixtures/credit/obligations/nvidia-submissions.json')
    const filings = periodicFilings(body, '0001045810', '2024-01-01')
    expect(filings.map((f) => f.accession_no)).toEqual([
      '0001045810-26-000075',
      '0001045810-26-000052',
    ])
    expect(filings[0]!.url).toBe(
      manifest.fixtures.find((f) => f.path.endsWith('nvidia-10q-2026-07-26.html'))!.source_url,
    )
    expect(() => periodicFilings(body, '1341439', '2024-01-01')).toThrow(/CIK/)
  })

  it('reads a quarter of the companies’ feeds a run, each every fourth hour', () => {
    const seen = new Set<string>()
    for (let h = 0; h < 4; h++) {
      for (const i of feedsDue(new Date(Date.UTC(2026, 10, 29, h)))) seen.add(i.ticker)
    }
    expect(seen.size).toBe(20)
    expect(feedsDue(new Date(), true)).toHaveLength(20)
  })
})

describe('the series and the rule', () => {
  const row = (over: Partial<ObligationRow>): ObligationRow => ({
    id: Math.random().toString(36),
    cik: '1326801',
    ticker: 'META',
    issuer: 'Meta',
    kind: 'residual-value-guarantee',
    concept: 'meta:X',
    dims: '',
    as_of: '2025-12-31',
    value: 1,
    basis: 'xbrl',
    quote: 'q',
    accession_no: 'a',
    form: '10-Q',
    filed: '2026-01-01',
    period_end: '2025-12-31',
    raw_key: 'k',
    first_seen_at: 't',
    source_url: 'u',
    fetched_at: 't',
    ...over,
  })

  it('keeps a date’s figures from the first filing that stated it, and its largest figure', () => {
    const series = obligationSeries([
      row({ accession_no: 'k', filed: '2026-01-30', value: 28_091e6 }),
      row({ accession_no: 'q3', filed: '2026-10-22', value: 28_000e6 }),
      row({
        accession_no: 'q3',
        filed: '2026-10-22',
        as_of: '2026-09-30',
        period_end: '2026-09-30',
        value: 41_493e6,
      }),
      row({
        accession_no: 'q3',
        filed: '2026-10-22',
        as_of: '2026-10-29',
        period_end: '2026-09-30',
        value: 5e9,
      }),
    ]).get('META|residual-value-guarantee')!
    expect(series.map((p) => [p.as_of, p.value, p.after_period])).toEqual([
      ['2025-12-31', 28_091e6, false],
      ['2026-09-30', 41_493e6, false],
      ['2026-10-29', 5e9, true],
    ])
  })

  it('tiers a rise: half again and $10 billion is notable, double and $50 billion critical', () => {
    expect(offBalanceSeverity(3.5e9, 108.5e9)).toBe('critical')
    expect(offBalanceSeverity(85.2e9, 130.5e9)).toBe('notable')
    expect(offBalanceSeverity(279e9, 355.73e9)).toBeNull()
    expect(offBalanceSeverity(1e9, 9e9)).toBeNull()
  })
})

describe('the obligations reader', () => {
  const NOW = new Date('2026-08-30T12:00:00Z')
  const BY_URL = new Map(
    manifest.fixtures
      .filter((f) => f.path.startsWith('fixtures/credit/obligations/'))
      .map((f) => [f.source_url, f.path]),
  )
  const ok = (text: string): FetchOutcome => ({ ok: true, status: 200, text, bytes: text.length })
  const fetcher: SourceFetcher = async (source) => {
    const path = BY_URL.get(source.url)
    return path ? ok(fixtureText(path)) : { ok: false, status: 404, detail: 'HTTP 404' }
  }
  const raw = { put: async (key: string, body: string) => void (await env.BLOB.put(key, body)) }
  const run = () =>
    runObligationReads(db, { raw, fetcher, now: NOW, allFeeds: true, filingsPerRun: 10 })

  beforeEach(async () => {
    for (const t of [
      schema.obligationFilings,
      schema.offBalanceObligations,
      schema.alerts,
      schema.changes,
      schema.opsEvents,
    ]) {
      await db.delete(t)
    }
  })

  it('finds NVIDIA’s 10-Qs, reads them, and alerts once on its guarantees', async () => {
    const report = await run()
    expect(report.rate_limited).toBe(false)
    expect(report.found).toBe(2)
    // Every other company's feed has no fixture: each is a stated miss, not a failure of the run.
    expect(report.unsearched).toHaveLength(19)
    expect(report.read.map((r) => [r.accession_no, r.status, r.obligations])).toEqual([
      ['0001045810-26-000075', 'read', 7],
      ['0001045810-26-000052', 'read', 3],
    ])
    expect(report.alerts).toBe(1)
    const [alert] = await db.select().from(schema.alerts)
    expect(alert).toMatchObject({ rule: 'off-balance-floor', severity: 'critical' })
    expect(alert!.headline).toBe(
      'NVIDIA’s maximum exposure under guarantees rose to $108.5 billion, from $3.5 billion on January 25, 2026',
    )
    expect(alert!.explanation).toContain('accession 0001045810-26-000075')
    const [change] = await db.select().from(schema.changes)
    expect(change).toMatchObject({ entity_type: 'off_balance_obligation', change_type: 'modified' })

    const again = await run()
    expect(again.found).toBe(0)
    expect(again.read).toEqual([])
    expect(await db.select().from(schema.alerts)).toHaveLength(1)
  })

  it('serves the newest figure inside the period, with every figure stated for it', async () => {
    await run()
    const data = await queryObligations(db)
    const nvda = data.issuers.find((i) => i.ticker === 'NVDA')!
    expect(nvda).toMatchObject({ filings_read: 2, filings_pending: 0 })
    const g = nvda.series.find((s) => s.kind === 'guarantee')!
    expect(g.latest).toMatchObject({
      as_of: '2026-07-26',
      value: 108_500_000_000,
      after_period: false,
    })
    expect(g.latest.figures.map((f) => f.value)).toEqual([108.5e9, 105e9, 3.5e9])
    expect(g.history.map((p) => [p.as_of, p.value, p.after_period])).toEqual([
      ['2026-01-25', 3.5e9, false],
      ['2026-07-26', 108.5e9, false],
      ['2026-08-31', 105e9, true],
    ])
    const lease = nvda.series.find((s) => s.kind === 'lease-not-commenced')!
    expect(lease.history.map((p) => p.value)).toEqual([32.4e9, 25e9])
    // The companies with nothing read yet are not called silent.
    expect(data.gaps.find((g) => g.id === 'none-stated')).toBeUndefined()
    expect(data.issuers.find((i) => i.ticker === 'ORCL')!.series).toEqual([])
  })
})
