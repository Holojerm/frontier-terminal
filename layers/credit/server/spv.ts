// The campus vehicles whose debt no tracked company files: a joint venture or landlord that
// sold its own notes, under Rule 144A, to fund a campus a tracked company leases. The issuer
// files nothing with the SEC, so two kinds of filing stand in for it. A tie: a filing by the
// tenant, the equity sponsor or the campus's utility that names the vehicle, the campus and
// the tenant, quoted word for word. And the holders: every registered fund reports each bond
// it holds on Form N-PORT, with its CUSIP, coupon, maturity, the principal held and the
// fund's fair value, so the notes' terms and their price each quarter come from the holders'
// filings (spv-reads.ts).
//
// The judge finds more (spv-find.ts, spv-review.ts) and spvVehicles() lists them beside these.
// A vehicle is added here only with a tie. A name that only looks right is not one: Colossus
// AcquireCo LLC, held by infrastructure funds, is a pipeline loan in Ares's own schedule, not
// xAI's. `cusip6` is the issuer's CUSIP number, the first six characters of each note's CUSIP,
// and is what a holding is matched on; `search` is the phrase EDGAR's full-text search finds
// the vehicle's holders' reports by. `sites` are Epoch AI's names for the campus.
// test/spv.test.ts checks every quote against the committed filings and every site against
// Epoch's list.

import type { SpvTie } from '../shared/types/credit'

export interface SpvVehicle {
  id: string
  /** The vehicle that issued the notes, as its tie names it. */
  issuer: string
  search: string
  cusip6: string
  /** The listed company that leases the campus. */
  tenant: string
  tenant_ticker: string
  campus: string
  sites: string[]
  ties: SpvTie[]
  /** True for a vehicle the judge found and the Worker published (spv-find.ts), not read by hand. */
  found?: boolean
}

const EDGAR = 'https://www.sec.gov/Archives/edgar/data'

const BLUE_OWL_ORENT_10Q = {
  filer: 'Blue Owl Real Estate Net Lease Trust',
  form: '10-Q',
  accession_no: '0001944366-25-000126',
  source_url: `${EDGAR}/1944366/000194436625000126/osnl-20250930.htm`,
  fetched_at: '2026-12-09T15:10:37Z',
}
const META_10Q_2025Q3 = {
  filer: 'Meta Platforms, Inc.',
  form: '10-Q',
  accession_no: '0001628280-25-047240',
  source_url: `${EDGAR}/1326801/000162828025047240/meta-20250930.htm`,
  fetched_at: '2026-12-09T15:15:03Z',
}
const DTE_RESULTS_2025 = {
  filer: 'DTE Energy Company',
  form: '8-K exhibit 99.1',
  accession_no: '0000936340-26-000051',
  source_url: `${EDGAR}/936340/000093634026000051/exhibit991-123125.htm`,
  fetched_at: '2026-12-09T15:11:54Z',
}
const DTE_SALINE_SUPPLY = {
  filer: 'DTE Energy Company',
  form: '10-K exhibit 10.1',
  accession_no: '0000936340-26-000054',
  source_url: `${EDGAR}/936340/000093634026000054/a20251231exhibit101.htm`,
  fetched_at: '2026-12-09T15:10:37Z',
}

export const SPV_VEHICLES: readonly SpvVehicle[] = [
  {
    id: 'beignet',
    issuer: 'Beignet Investor LLC',
    search: 'Beignet',
    cusip6: '076912',
    tenant: 'Meta Platforms',
    tenant_ticker: 'META',
    campus: 'Richland Parish, Louisiana',
    sites: ['Meta Hyperion'],
    ties: [
      {
        role: 'issuer',
        ...BLUE_OWL_ORENT_10Q,
        quote:
          'Beignet JV was formed to facilitate the funding and development of a data center campus leased to and operated by Meta Platforms, Inc.',
      },
      {
        role: 'issuer',
        ...BLUE_OWL_ORENT_10Q,
        quote:
          'Beignet Investor issued $ 27,293,849 in senior secured notes with an interest rate of 6.581 % and a maturity date of May 30, 2049.',
      },
      {
        role: 'tenant',
        ...META_10Q_2025Q3,
        quote:
          'In October 2025, we entered into a joint venture (the Venture) with an affiliate of funds managed by Blue Owl Capital, Inc. (the Investor) to co-develop a new data center campus in Richland Parish, Louisiana.',
      },
      {
        role: 'support',
        ...META_10Q_2025Q3,
        quote:
          'we provided a residual value guarantee for the first 16 years of operations whereby we would make a capped cash payment to the Venture',
      },
    ],
  },
  {
    id: 'rd-michigan',
    issuer: 'RD Michigan Property Owner 1 LLC',
    search: 'RD Michigan',
    cusip6: '74941Y',
    tenant: 'Oracle',
    tenant_ticker: 'ORCL',
    campus: 'Saline, Michigan',
    sites: ['OpenAI Stargate Michigan'],
    ties: [
      {
        role: 'issuer',
        ...DTE_SALINE_SUPPLY,
        quote:
          'located at or near Saline, Michigan (the “ Data Center Location ”), for which RD Michigan Property Owner 1 LLC (“ RD Michigan ”) is the developer, land owner and lessor',
      },
      {
        role: 'tenant',
        ...DTE_RESULTS_2025,
        quote:
          'to provide 1.4 gigawatts of load to power Oracle’s new data center in Saline Township, MI',
      },
      {
        role: 'support',
        ...DTE_SALINE_SUPPLY,
        quote:
          'a guaranty substantially in the form set forth in Exhibit B (“ Customer Parent Guaranty ”) from Oracle Corporation',
      },
    ],
  },
]
