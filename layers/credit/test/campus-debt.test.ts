import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

import { fixtureText, manifest } from '#layers/core/test/pipeline/fixtures'
import type { FetchOutcome, SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import { campusDebtBySite } from '../server/campus-debt'
import { CAMPUS_DEALS } from '../server/campuses'
import { runCreditReads } from '../server/ingest'
import { ISSUER_BY_CIK } from '../server/issuers'
import { parsePricingRelease } from '../server/parse/pricing-release'
import { filingText } from '../server/parse/text'
import { RELEASE_PHRASES } from '../server/search'

// The campus link against the filings themselves (fixtures/credit/, fetched 2026-11-29):
// each campus builder's pricing release, found by the "has priced" search and read by the
// reader, and the lease 8-Ks its tenant and backstop come from.

const credit = manifest.fixtures.filter((f) => f.path.startsWith('fixtures/credit/'))
const fixtureFor = (url: string) => credit.find((f) => f.source_url === url)
const accessionOf = (url: string) => {
  const [, a, b, c] = /\/(\d{10})(\d{2})(\d{6})\/[^/]+$/.exec(url)!
  return `${a}-${b}-${c}`
}
const releases = credit.filter((f) => f.path.includes('-8k-pricing-'))
const releaseOf = (accession_no: string) =>
  releases.find((f) => accessionOf(f.source_url) === accession_no)
const textOf = (path: string) => filingText(fixtureText(path))

describe('the campus map', () => {
  it('quotes each release and lease filing word for word', () => {
    for (const d of CAMPUS_DEALS) {
      const release = releaseOf(d.accession_no)
      expect(release, d.issuer_entity).toBeDefined()
      const text = textOf(release!.path)
      expect(text, d.issuer_entity).toContain(d.quote)
      expect(text, d.issuer_entity).toContain(d.issuer_entity)
      for (const p of d.parties) {
        const lease = fixtureFor(p.source_url)
        expect(lease, `${d.issuer_entity} ${p.role}`).toBeDefined()
        expect(accessionOf(p.source_url)).toBe(p.accession_no)
        expect(p.fetched_at).toBe(lease!.fetched_at)
        expect(textOf(lease!.path), `${d.issuer_entity} ${p.role}`).toContain(p.quote)
        expect(p.quote).toContain(p.name)
      }
    }
  })

  it('names only sites Epoch AI lists', () => {
    const epoch = fixtureText('fixtures/recipes/epoch-data-centers.csv')
    // Added to Epoch's list after the fixture's copy (2026-11-04); on /api/datacenters 2026-11-29.
    const newer = new Set(['Anthropic River Bend'])
    for (const site of CAMPUS_DEALS.flatMap((d) => d.sites).filter((s) => !newer.has(s))) {
      expect(epoch.includes(`\n${site},`) || epoch.includes(`\n"${site}",`), site).toBe(true)
    }
  })

  it('reads a note from every campus release, the issuer a tracked company', () => {
    for (const d of CAMPUS_DEALS) {
      const release = releaseOf(d.accession_no)!
      const cik = /edgar\/data\/(\d+)\//.exec(release.source_url)![1]!
      expect(ISSUER_BY_CIK.get(cik)?.ticker).toBe(d.ticker)
      const date = /(\d{4}-\d{2}-\d{2})/.exec(release.path)![1]!
      expect(parsePricingRelease(textOf(release.path), date).notes, d.issuer_entity).toHaveLength(1)
    }
  })
})

describe('subsidiary pricing releases', () => {
  const read = (name: string) =>
    parsePricingRelease(textOf(`fixtures/credit/${name}`), '2000-01-01').notes[0]!

  it('reads "has priced a $… offering of" notes, with no "aggregate principal amount"', () => {
    expect(read('terawulf-8k-pricing-2025-10-16.html')).toMatchObject({
      principal: 3_200_000_000,
      coupon: 7.75,
      maturity: '2030-07-01',
      price_to_public: 100,
    })
  })

  it('reads an issue price stated as "at a price equal to"', () => {
    expect(read('cipher-8k-pricing-2026-06-09.html')).toMatchObject({
      coupon: 6,
      price_to_public: 99.75,
    })
  })

  it('labels a fully amortizing note and takes its maturity day from the release', () => {
    expect(read('hut8-8k-pricing-2026-04-28.html')).toMatchObject({
      label: '6.192% amortizing notes due 2042',
      maturity: '2042-11-15',
      maturity_precision: 'day',
    })
  })
})

// The reader end to end: the "has priced" search lists every campus release, and only it.
const ok = (text: string): FetchOutcome => ({ ok: true, status: 200, text, bytes: text.length })
const answer = (hits: unknown[]) =>
  JSON.stringify({ hits: { total: { value: hits.length }, hits } })
const PRICED = answer(
  releases
    .filter((f) => CAMPUS_DEALS.some((d) => d.accession_no === accessionOf(f.source_url)))
    .map((f) => {
      const [, cik, file] = /edgar\/data\/(\d+)\/\d+\/([^/]+)$/.exec(f.source_url)!
      return {
        _id: `${accessionOf(f.source_url)}:${file}`,
        _source: {
          ciks: [cik!.padStart(10, '0')],
          display_names: [`CIK ${cik}`],
          form: '8-K',
          file_type: 'EX-99.1',
          file_date: /(\d{4}-\d{2}-\d{2})/.exec(f.path)![1],
        },
      }
    }),
)
const fetcher: SourceFetcher = async ({ url }) => {
  if (url.startsWith('https://efts.sec.gov/')) {
    const priced = url.includes(`q=${encodeURIComponent(RELEASE_PHRASES[1])}`)
    return ok(priced && !url.includes('from=') ? PRICED : answer([]))
  }
  if (url.startsWith('https://home.treasury.gov/')) {
    const year = /rates\.csv\/(\d{4})\//.exec(url)?.[1]
    if (year === '2026' || year === '2025') {
      return ok(fixtureText(`fixtures/credit/treasury-par-curve-${year}.csv`))
    }
    return { ok: false, status: 404, detail: 'HTTP 404' }
  }
  const f = fixtureFor(url)
  return f ? ok(fixtureText(f.path)) : { ok: false, status: 404, detail: 'HTTP 404' }
}

describe('the filed debt behind each site', () => {
  beforeAll(async () => {
    for (const t of [
      schema.creditDocuments,
      schema.debtOfferings,
      schema.debtTranches,
      schema.treasuryParCurve,
      schema.alerts,
      schema.changes,
      schema.opsEvents,
    ]) {
      await db.delete(t)
    }
    const report = await runCreditReads(db, {
      raw: { put: async (key: string, body: string) => void (await env.BLOB.put(key, body)) },
      fetcher,
      now: new Date('2026-11-29T12:00:00Z'),
      trackedPerRun: 50,
      sweep: false,
    })
    expect(report.unsearched).toEqual([])
    expect(report.read.map((r) => r.status)).toEqual(CAMPUS_DEALS.map(() => 'read'))
  })

  it('puts each deal on the sites its release names, newest first', async () => {
    const bySite = await campusDebtBySite(db)
    expect(bySite.get('CoreWeave Ellendale ND')!.map((d) => d.issuer_entity)).toEqual([
      'APLD ComputeCo 3 LLC',
      'APLD ComputeCo LLC',
    ])
    for (const site of ['CoreWeave Denton TX', 'CoreWeave Muskogee OK']) {
      expect(bySite.get(site)!.map((d) => d.issuer_entity)).toEqual([
        'Core Scientific Finance I LLC',
      ])
    }
    const lake = bySite.get('Anthropic Lake Mariner')![0]!
    expect(lake).toMatchObject({ ticker: 'WULF', company: 'TeraWulf', principal_usd: 3.2e9 })
    expect(lake.parties.map((p) => `${p.role}:${p.name}`)).toEqual([
      'tenant:Fluidstack',
      'backstop:Google',
    ])
    expect(lake.notes[0]).toMatchObject({ coupon: 7.75, spread_basis: 'derived' })
    // A campus Epoch doesn't list (Black Pearl) is on no site.
    expect([...bySite.values()].flat().some((d) => d.campus.startsWith('Black Pearl'))).toBe(false)
  })

  it('derives no spread for an amortizing or discounted note', async () => {
    const bySite = await campusDebtBySite(db)
    expect(bySite.get('Anthropic River Bend')![0]!.notes[0]!.spread_bp).toBe(null)
    expect(
      bySite.get('CoreWeave Ellendale ND')!.find((d) => d.issuer_entity === 'APLD ComputeCo LLC')!
        .notes[0]!,
    ).toMatchObject({ price_to_public: 97, spread_bp: null })
  })

  it('names the campus on /api/credit’s deals', async () => {
    const data = await queryCredit(db)
    const cipher = data.issuers.find((i) => i.ticker === 'CIFR')!
    expect(cipher.deals.map((d) => d.campus?.campus)).toEqual([
      'Barber Lake, Colorado City, Texas',
      'Black Pearl, Wink, Texas',
      'Stingray',
    ])
    expect(cipher.deals[1]!.campus!.sites).toEqual([])
  })
})
