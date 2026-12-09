import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

import * as tables from '#server/db/schema'
import { fixtureText, manifest } from '#layers/core/test/pipeline/fixtures'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import { missing, ok, wipe } from '#layers/core/test/pipeline/harness'
import { parseNport } from '../server/parse/nport'
import { filingText } from '../server/parse/text'
import { SPV_VEHICLES } from '../server/spv'
import { nportHits, runSpvReads, spvSearchUrl } from '../server/spv-reads'
import { queryCampusVehicles } from '../server/utils/terminal-spv'

// The campus vehicles against the filings themselves (fixtures/credit/spv/, fetched
// 2026-12-09): the tenant's, sponsor's and utility's filings that tie each vehicle to its
// campus, two EDGAR full-text searches for the vehicles' holders, and three of the N-PORT
// reports those searches find, cut to the tracked issuers' holdings.

const spv = manifest.fixtures.filter((f) => f.path.startsWith('fixtures/credit/spv/'))
const fixtureFor = (url: string) => spv.find((f) => f.source_url === url)
const PIMCO = 'fixtures/credit/spv/pimco-balanced-nport-2026-09-30.xml'
const ARISTOTLE_Q3 = 'fixtures/credit/spv/aristotle-nport-2026-09-30.xml'
const PREFIXES = SPV_VEHICLES.map((v) => v.cusip6)

describe('the campus-vehicle ties', () => {
  it('quotes each filing word for word, at the fetch the manifest records', () => {
    for (const v of SPV_VEHICLES) {
      expect(
        v.ties.some((t) => t.role === 'issuer'),
        v.id,
      ).toBe(true)
      expect(
        v.ties.some((t) => t.role === 'tenant'),
        v.id,
      ).toBe(true)
      for (const t of v.ties) {
        const f = fixtureFor(t.source_url)
        expect(f, `${v.id} ${t.accession_no}`).toBeDefined()
        expect(t.fetched_at).toBe(f!.fetched_at)
        expect(t.source_url).toContain(t.accession_no.replace(/-/g, ''))
        expect(filingText(fixtureText(f!.path)), `${v.id} ${t.role}`).toContain(t.quote)
      }
    }
  })

  it('names the vehicle in an issuer tie', () => {
    for (const v of SPV_VEHICLES) {
      const issuer = v.ties
        .filter((t) => t.role === 'issuer')
        .map((t) => t.quote)
        .join(' ')
      expect(issuer, v.id).toContain(v.issuer.replace(/ LLC$/, ''))
    }
  })

  it('names only sites Epoch AI lists', () => {
    const epoch = fixtureText('fixtures/recipes/epoch-data-centers.csv')
    for (const site of SPV_VEHICLES.flatMap((v) => v.sites)) {
      expect(epoch.includes(`\n${site},`) || epoch.includes(`\n"${site}",`), site).toBe(true)
    }
  })
})

describe('parseNport', () => {
  it('reads the vehicles’ notes from a fund report, and nothing else', () => {
    const r = parseNport(fixtureText(PIMCO), PREFIXES)
    expect(r.period).toBe('2026-09-30')
    expect(r.series).toBe('PIMCO Balanced Allocation Portfolio')
    expect(r.holdings.map((h) => h.cusip).sort()).toEqual(['076912AA2', '74941YAA0'])
    const rd = r.holdings.find((h) => h.cusip === '74941YAA0')!
    expect(rd).toMatchObject({
      name: 'RD MICHIGAN PROP OWNER I',
      balance: 100_000,
      units: 'PA',
      currency: 'USD',
      value_usd: 92_019.23,
      price: 92.0192,
      coupon: 7.5,
      maturity: '2045-03-30',
      asset_cat: 'DBT',
      fair_value_level: 2,
    })
  })

  it('states Beignet’s notes as Blue Owl’s 10-Q does: 6.581% to 2049', () => {
    const h = parseNport(fixtureText(ARISTOTLE_Q3), ['076912']).holdings
    expect(h).toHaveLength(1)
    expect(h[0]).toMatchObject({ cusip: '076912AA2', coupon: 6.581, maturity: '2049-05-30' })
  })

  it('throws on a body with no report period', () => {
    expect(() => parseNport('<html>Not Found</html>', PREFIXES)).toThrow(/period/)
  })
})

describe('nportHits', () => {
  it('lists each report once, with its filer and period', () => {
    const hits = nportHits(fixtureText('fixtures/credit/spv/efts-beignet-nport.json'))
    expect(hits.map((h) => h.accession_no).sort()).toEqual([
      '0000894189-26-023842',
      '0000894189-26-031849',
      '0001410368-26-126253',
    ])
    const pimco = hits.find((h) => h.accession_no === '0001410368-26-126253')!
    expect(pimco).toMatchObject({ cik: '1047304', period: '2026-09-30', filed: '2026-11-30' })
    expect(pimco.filer).toBe('PIMCO VARIABLE INSURANCE TRUST')
  })

  it('throws on a body that is not a search answer', () => {
    expect(() => nportHits('{"message":"Internal server error"}')).toThrow(/search/)
  })
})

describe('runSpvReads', () => {
  const NOW = new Date('2026-12-09T15:35:00Z')
  const searches: Record<string, string> = {
    beignet: fixtureText('fixtures/credit/spv/efts-beignet-nport.json'),
    'rd-michigan': fixtureText('fixtures/credit/spv/efts-rd-michigan-nport.json'),
  }
  const fetcher: SourceFetcher = async ({ url }) => {
    for (const v of SPV_VEHICLES) if (url === spvSearchUrl(v, NOW)) return ok(searches[v.id]!)
    const f = spv.find((x) => x.source_url === url)
    return f ? ok(fixtureText(f.path)) : missing
  }
  const raw = { put: async (key: string, body: string) => void (await env.BLOB.put(key, body)) }

  beforeAll(async () => {
    await wipe(tables.spvHoldings, tables.spvReports)
    const report = await runSpvReads(db, { raw, fetcher, now: NOW, reportsPerRun: 10 })
    expect(report.rate_limited).toBe(false)
    expect(report.searched).toEqual(['beignet', 'rd-michigan'])
    expect(report.unsearched).toEqual([])
  })

  it('records each report found once, under the first vehicle that finds it', async () => {
    const rows = await db.select().from(tables.spvReports)
    expect(rows.map((r) => r.accession_no).sort()).toEqual([
      '0000894189-26-023842',
      '0000894189-26-031849',
      '0001410368-26-126253',
    ])
    expect(rows.every((r) => r.status === 'read')).toBe(true)
  })

  it('reads every tracked issuer’s holdings from a report, whichever search found it', async () => {
    const vehicles = await queryCampusVehicles(db)
    const beignet = vehicles.find((v) => v.id === 'beignet')!
    expect(beignet.notes).toHaveLength(1)
    const note = beignet.notes[0]!
    expect(note).toMatchObject({ cusip: '076912AA2', coupon: 6.581, maturity: '2049-05-30' })
    expect(note.marks.map((m) => m.period)).toEqual(['2026-09-30', '2026-06-30'])
    expect(note.marks[0]!.funds).toBe(2)
    for (const m of note.marks) {
      expect(m.low).toBeLessThanOrEqual(m.price)
      expect(m.high).toBeGreaterThanOrEqual(m.price)
      for (const h of m.holdings) expect(fixtureFor(h.source_url)).toBeDefined()
    }
    const rd = vehicles.find((v) => v.id === 'rd-michigan')!
    expect(rd.notes.map((n) => n.cusip)).toEqual(['74941YAA0'])
    expect(rd.notes[0]!.marks[0]).toMatchObject({ period: '2026-09-30', price: 92.0192, funds: 1 })
  })

  it('searches again only at the daily hour once a vehicle has reports', async () => {
    const later = new Date('2026-12-09T16:35:00Z')
    const report = await runSpvReads(db, { raw, fetcher, now: later })
    expect(report.searched).toEqual([])
    expect(report.read).toEqual([])
  })
})
