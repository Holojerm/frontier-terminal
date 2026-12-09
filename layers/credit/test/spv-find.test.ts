import { beforeEach, describe, expect, it } from 'vitest'

import * as tables from '#server/db/schema'
import { fixtureText, manifest } from '#layers/core/test/pipeline/fixtures'
import type { SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import { missing, ok, wipe } from '#layers/core/test/pipeline/harness'
import { filingText } from '../server/parse/text'
import { SPV_VEHICLES } from '../server/spv'
import {
  documentHits,
  issuerNumber,
  noteSearch,
  runSpvFinds,
  sameIssuer,
  searchUrl,
  spvExcerpts,
  spvVehicles,
  tenantOf,
  vehicleKey,
} from '../server/spv-find'
import {
  applySpvReadings,
  checkSpvTie,
  publishGate,
  spvReview,
  type JudgeSpvReading,
} from '../server/spv-review'
import { runSpvReads } from '../server/spv-reads'
import { queryCampusVehicles } from '../server/utils/terminal-spv'

// The campus-vehicle finder end to end on a made-up filing: EDGAR full-text search finds a
// sponsor's 10-Q naming a new vehicle, it is offered to the judge, what the judge sends back
// is checked against the stored filing, the vehicle is tied, and a fund's N-PORT report gives
// its notes' issuer number only under its own name. Then the pure checks against the real
// filings and fund reports in fixtures/credit/spv/.

const NOW = new Date('2027-02-10T07:05:00Z')
const DOC_ID = '0009999999-27-000012:gumbo-20261231.htm'
const DOC_URL =
  'https://www.sec.gov/Archives/edgar/data/9999999/000999999927000012/gumbo-20261231.htm'
const NPORT_URL =
  'https://www.sec.gov/Archives/edgar/data/1111111/000111111127000003/primary_doc.xml'

const SPONSOR_10K = `<html><body>
<p>Item 1. Business. We invest in net-leased real estate.</p>
<p>Gumbo Campus Owner LLC (the Gumbo JV) was formed to develop a data center campus leased to and operated by Meta Platforms, Inc. in Lafayette Parish, Louisiana.</p>
<p>In November 2026, Gumbo Campus Owner LLC issued $ 9,000,000 in senior secured notes with an interest rate of 6.9 % and a maturity date of June 30, 2050.</p>
<p>Meta Platforms, Inc. leases the data center campus in Lafayette Parish, Louisiana from the Gumbo JV under a 20-year lease.</p>
<p>Meta Platforms, Inc. provided a residual value guarantee to the Gumbo JV for the first 16 years.</p>
</body></html>`

const search = (hits: object[]) => JSON.stringify({ hits: { total: { value: hits.length }, hits } })
const SEARCH = search([
  {
    _id: DOC_ID,
    _source: {
      ciks: ['0009999999'],
      display_names: ['Example Net Lease Trust  (CIK 0009999999)'],
      form: '10-K',
      file_type: '10-K',
      file_date: '2027-02-03',
    },
  },
  // A PDF exhibit and an S-4 are not read.
  {
    _id: '0009999999-27-000012:deck.pdf',
    _source: { ciks: ['0009999999'], form: '10-K', file_type: 'EX-99.1', file_date: '2027-02-03' },
  },
  {
    _id: '0009999999-27-000013:s4.htm',
    _source: { ciks: ['0009999999'], form: 'S-4', file_type: 'S-4', file_date: '2027-02-04' },
  },
])
const NPORT_SEARCH = search([
  {
    _id: '0001111111-27-000003:primary_doc.xml',
    _source: {
      adsh: '0001111111-27-000003',
      ciks: ['0001111111'],
      display_names: ['Example Income Fund  (CIK 0001111111)'],
      form: 'NPORT-P',
      period_ending: '2026-12-31',
      file_date: '2027-02-01',
    },
  },
])

const holding = (name: string, cusip: string) =>
  `<invstOrSec><name>${name}</name><lei>N/A</lei><title>${name} 6.9% 06/30/2050</title><cusip>${cusip}</cusip><balance>250000</balance><units>PA</units><curCd>USD</curCd><valUSD>247500</valUSD><assetCat>DBT</assetCat><fairValLevel>2</fairValLevel><debtSec><maturityDt>2050-06-30</maturityDt><annualizedRt>6.9</annualizedRt></debtSec></invstOrSec>`
const nport = (...holdings: string[]) =>
  `<edgarSubmission><formData><genInfo><seriesName>Example Income Fund</seriesName><repPdDate>2026-12-31</repPdDate></genInfo><invstOrSecs>${holdings.join('')}</invstOrSecs></formData></edgarSubmission>`

function fakes(nportXml: string) {
  const raw = new Map<string, string>()
  const fetched: string[] = []
  const fetcher: SourceFetcher = async ({ url }) => {
    fetched.push(url)
    if (url.includes('forms=NPORT-P')) return ok(NPORT_SEARCH)
    if (url.startsWith('https://efts.sec.gov/'))
      return url.includes('leased%20to') ? ok(SEARCH) : ok(search([]))
    if (url === DOC_URL) return ok(SPONSOR_10K)
    if (url === NPORT_URL) return ok(nportXml)
    return missing
  }
  return {
    fetched,
    raw,
    deps: {
      fetcher,
      now: NOW,
      raw: {
        put: async (key: string, text: string) => void raw.set(key, text),
        get: async (key: string) => raw.get(key) ?? null,
      },
    },
    readRaw: async (key: string) => raw.get(key) ?? null,
  }
}

const GOOD: JudgeSpvReading = {
  document_id: DOC_ID,
  vehicles: [
    {
      issuer: 'Gumbo Campus Owner LLC',
      campus: 'Lafayette Parish, Louisiana',
      tenant: 'Meta Platforms, Inc.',
      ties: [
        {
          role: 'issuer',
          quote:
            'Gumbo Campus Owner LLC (the Gumbo JV) was formed to develop a data center campus leased to and operated by Meta Platforms, Inc. in Lafayette Parish, Louisiana.',
        },
        {
          role: 'tenant',
          quote:
            'Meta Platforms, Inc. leases the data center campus in Lafayette Parish, Louisiana from the Gumbo JV under a 20-year lease.',
        },
        // Not in the filing: dropped.
        {
          role: 'support',
          quote: 'Meta Platforms, Inc. guarantees the Gumbo JV’s notes in full until maturity.',
        },
      ],
    },
  ],
}

describe('finding a campus vehicle through the judge', () => {
  beforeEach(async () => {
    await wipe(
      tables.spvDocuments,
      tables.spvFoundVehicles,
      tables.spvFoundTies,
      tables.spvReports,
      tables.spvHoldings,
    )
  })

  it('searches, offers the document, checks the readings, ties the vehicle and publishes it on its notes', async () => {
    const f = fakes(nport(holding('GUMBO CAMPUS OWNER LLC', '36211QAA4')))
    const first = await runSpvFinds(db, f.deps)
    expect(first.searched).toHaveLength(4)
    expect(first.found).toBe(1)
    expect(first.read).toEqual([{ document_id: DOC_ID, status: 'read', excerpts: 1 }])

    const offered = await spvReview(db, f.readRaw)
    expect(offered).toHaveLength(1)
    expect(offered[0]).toMatchObject({
      document_id: DOC_ID,
      form: '10-K',
      filer: 'Example Net Lease Trust',
    })
    expect(offered[0]!.known.map((k) => k.issuer)).toEqual(SPV_VEHICLES.map((v) => v.issuer))
    expect(offered[0]!.tenants).toContain('Meta')
    expect(offered[0]!.excerpts[0]).toContain('Gumbo Campus Owner LLC')

    const applied = await applySpvReadings(db, f.readRaw, [GOOD], NOW)
    expect(applied.accepted).toBe(2)
    expect(applied.tied).toEqual(['Gumbo Campus Owner LLC'])
    expect(applied.rejected).toEqual([
      { reason: 'quote-not-in-document', detail: expect.any(String), document_id: DOC_ID },
    ])
    // Answered once: the document is not offered again.
    expect(await spvReview(db, f.readRaw)).toEqual([])
    expect((await spvVehicles(db)).map((v) => v.id)).toEqual(SPV_VEHICLES.map((v) => v.id))

    const second = await runSpvFinds(db, { ...f.deps, now: new Date('2027-02-10T08:05:00Z') })
    expect(second.searched).toEqual([])
    expect(second.notes).toEqual([
      { vehicle_key: 'gumbo campus owner', status: 'published', detail: '36211Q' },
    ])
    const found = (await spvVehicles(db)).find((v) => v.found)!
    expect(found).toMatchObject({
      issuer: 'Gumbo Campus Owner LLC',
      tenant: 'Meta',
      tenant_ticker: 'META',
      cusip6: '36211Q',
      search: 'Gumbo Campus',
      campus: 'Lafayette Parish, Louisiana',
    })
    expect(found.ties.map((t) => t.role)).toEqual(['issuer', 'tenant'])
    expect(found.ties[0]).toMatchObject({
      filer: 'Example Net Lease Trust',
      form: '10-K',
      source_url: DOC_URL,
    })

    const views = await queryCampusVehicles(db)
    expect(views.find((v) => v.issuer === 'Gumbo Campus Owner LLC')?.found).toBe(true)
    expect(views.filter((v) => !v.found).map((v) => v.id)).toEqual(SPV_VEHICLES.map((v) => v.id))

    // The N-PORT reader now reads the new vehicle's holders too.
    const reads = await runSpvReads(db, { ...f.deps, searchAll: true })
    expect(reads.searched).toContain(found.id)
  })

  it('keeps a lookalike unpublished: no fund holds notes under its name', async () => {
    const f = fakes(nport(holding('GUMBO HOLDINGS LLC', '36299ZAB1')))
    await runSpvFinds(db, f.deps)
    await applySpvReadings(db, f.readRaw, [GOOD], NOW)
    const run = await runSpvFinds(db, { ...f.deps, now: new Date('2027-02-10T08:05:00Z') })
    expect(run.notes).toEqual([
      {
        vehicle_key: 'gumbo campus owner',
        status: 'tied',
        detail: 'Example Income Fund N-PORT: no holding filed under Gumbo Campus Owner LLC',
      },
    ])
    expect((await spvVehicles(db)).some((v) => v.found)).toBe(false)
  })

  it('ties nothing without a tenant tie, for an untracked tenant, or for a vehicle already listed', async () => {
    const f = fakes(nport())
    await runSpvFinds(db, f.deps)
    const issuerOnly: JudgeSpvReading = {
      document_id: DOC_ID,
      vehicles: [
        { ...GOOD.vehicles[0]!, ties: [GOOD.vehicles[0]!.ties[0]!] },
        { ...GOOD.vehicles[0]!, issuer: 'Gumbo JV', tenant: 'OpenAI' },
        { ...GOOD.vehicles[0]!, issuer: 'Beignet Investor LLC' },
      ],
    }
    const applied = await applySpvReadings(db, f.readRaw, [issuerOnly], NOW)
    expect(applied.tied).toEqual([])
    expect(applied.known).toBe(1)
    expect(applied.rejected.map((r) => r.reason)).toEqual(['tenant-not-tracked'])
    const [v] = await db.select().from(tables.spvFoundVehicles)
    expect(v).toMatchObject({ vehicle_key: 'gumbo campus owner', status: 'found' })
  })

  it('rejects a document it did not offer', async () => {
    const f = fakes(nport())
    const applied = await applySpvReadings(
      db,
      f.readRaw,
      [{ document_id: 'x:y.htm', vehicles: [] }],
      NOW,
    )
    expect(applied.rejected).toEqual([
      { reason: 'not-offered', detail: 'x:y.htm', document_id: 'x:y.htm' },
    ])
  })
})

describe('the checks against the real filings', () => {
  const spv = manifest.fixtures.filter((f) => f.path.startsWith('fixtures/credit/spv/'))
  const textOf = (url: string) =>
    filingText(fixtureText(spv.find((f) => f.source_url === url)!.path))

  it('passes every hand-read tie as the judge would send it', () => {
    for (const v of SPV_VEHICLES) {
      for (const t of v.ties) {
        // The quote names the vehicle as the filing writes it, which spv.ts shortens.
        const issuer = t.quote.includes('Beignet JV') ? 'Beignet JV' : v.issuer.replace(/ LLC$/, '')
        const vehicle = {
          issuer,
          campus: v.campus.split(',')[0]!.replace(' Parish', ''),
          tenant: v.tenant,
        }
        const filerIsTenant = t.filer.startsWith(v.tenant)
        const campus = t.quote.includes('Saline')
          ? 'Saline'
          : t.quote.includes('Richland')
            ? 'Richland Parish'
            : vehicle.campus
        const failed = checkSpvTie(
          { role: t.role, quote: t.quote },
          { ...vehicle, campus },
          textOf(t.source_url),
          filerIsTenant,
        )
        // A support tie names its tenant only as "we" or "Oracle Corporation".
        if (t.role === 'support' && !filerIsTenant && !t.quote.includes(v.tenant)) continue
        expect(failed, `${v.id} ${t.role}`).toBeNull()
      }
    }
  })

  it('drops a quote that is not in the filing, or that misses what its role needs', () => {
    const blueOwl = SPV_VEHICLES[0]!.ties[0]!
    const text = textOf(blueOwl.source_url)
    const v = { issuer: 'Beignet JV', campus: 'Richland Parish', tenant: 'Meta Platforms' }
    expect(
      checkSpvTie(
        { role: 'issuer', quote: `${blueOwl.quote} It also owns a casino.` },
        v,
        text,
        false,
      )?.reason,
    ).toBe('quote-not-in-document')
    expect(
      checkSpvTie(
        { role: 'issuer', quote: blueOwl.quote },
        { ...v, issuer: 'Colossus AcquireCo' },
        text,
        false,
      )?.reason,
    ).toBe('issuer-not-in-quote')
    expect(checkSpvTie({ role: 'tenant', quote: blueOwl.quote }, v, text, false)?.reason).toBe(
      'campus-not-in-quote',
    )
    expect(checkSpvTie({ role: 'support', quote: blueOwl.quote }, v, text, false)?.reason).toBe(
      'role-not-in-quote',
    )
  })

  it('finds each hand-read vehicle’s issuer number under the name its funds file it by', () => {
    for (const path of [
      'fixtures/credit/spv/pimco-balanced-nport-2026-09-30.xml',
      'fixtures/credit/spv/aristotle-nport-2026-09-30.xml',
    ]) {
      const xml = fixtureText(path)
      const beignet = issuerNumber(xml, 'Beignet Investor LLC')
      expect(beignet, path).toMatchObject({ cusip6: '076912' })
    }
    expect(
      issuerNumber(
        fixtureText('fixtures/credit/spv/pimco-balanced-nport-2026-09-30.xml'),
        'RD Michigan Property Owner 1 LLC',
      ),
    ).toMatchObject({ cusip6: '74941Y' })
    expect(
      issuerNumber(
        fixtureText('fixtures/credit/spv/pimco-balanced-nport-2026-09-30.xml'),
        'Colossus AcquireCo LLC',
      ),
    ).toEqual({ none: 'no holding filed under Colossus AcquireCo LLC' })
  })
})

describe('the pure parts', () => {
  it('compares names without case, punctuation or suffix, and fund shortenings word by word', () => {
    expect(vehicleKey('Beignet Investor, LLC')).toBe('beignet investor')
    expect(sameIssuer('RD MICHIGAN PROP OWNER I', 'RD Michigan Property Owner 1 LLC')).toBe(true)
    expect(sameIssuer('BEIGNET INVESTOR LLC', 'Beignet Investor LLC')).toBe(true)
    expect(sameIssuer('BEIGNET HOLDINGS LLC', 'Beignet Investor LLC')).toBe(false)
    expect(sameIssuer('RD MICHIGAN PROP OWNER II', 'RD Michigan Property Owner 1 LLC')).toBe(false)
    expect(sameIssuer('RD MI PROP OWNER 1', 'RD Michigan Property Owner 1 LLC')).toBe(false)
    expect(noteSearch('RD Michigan Property Owner 1 LLC')).toBe('RD Michigan')
    expect(noteSearch('Beignet Investor LLC')).toBe('Beignet Investor')
  })

  it('resolves a tenant only to a company the credit reader tracks', () => {
    expect(tenantOf('Meta Platforms, Inc.')?.ticker).toBe('META')
    expect(tenantOf('Oracle')?.ticker).toBe('ORCL')
    expect(tenantOf('Amazon Web Services')?.ticker).toBe('AMZN')
    expect(tenantOf('OpenAI')).toBeNull()
    expect(tenantOf('xAI')).toBeNull()
  })

  it('ties a vehicle only on an issuer tie that links it and a tenant tie for the same campus', () => {
    const issuer = {
      role: 'issuer',
      links: true,
      campus: 'Richland Parish, Louisiana',
      tenant_ticker: 'META',
    }
    const tenant = {
      role: 'tenant',
      links: false,
      campus: 'Richland Parish',
      tenant_ticker: 'META',
    }
    expect(publishGate([issuer, tenant])).toBe(true)
    expect(publishGate([{ ...issuer, links: false }, tenant])).toBe(false)
    expect(publishGate([issuer, { ...tenant, campus: 'Saline Township' }])).toBe(false)
    expect(publishGate([issuer, { ...tenant, tenant_ticker: 'ORCL' }])).toBe(false)
    expect(publishGate([issuer])).toBe(false)
  })

  it('reads only main documents and contract or release exhibits', () => {
    expect(documentHits(SEARCH).map((d) => d.document_id)).toEqual([DOC_ID])
    expect(() => documentHits('{"error":"x"}')).toThrow(/search/)
    expect(searchUrl(['a b', 'c'], '2026-01-01', '2026-02-01')).toContain('q=%22a%20b%22%20%22c%22')
  })

  it('cuts excerpts around the phrase and merges those that overlap', () => {
    const text = `${'x '.repeat(2000)}a data center campus leased to Meta ${'y '.repeat(200)} data center campus leased to Oracle ${'z '.repeat(2000)}`
    const ex = spvExcerpts(text, ['data center campus leased to'])
    expect(ex).toHaveLength(1)
    expect(ex[0]).toContain('leased to Meta')
    expect(ex[0]).toContain('leased to Oracle')
  })
})
