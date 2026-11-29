// The campus each campus builder's secured notes fund, read by hand from the pricing
// release the credit reader stores (keyed by its accession number), with the release's
// own sentence on the proceeds. Each issuer is a subsidiary holding the campus it names
// (Core Scientific's holds four, whose site companies guarantee the notes), so the link
// is the filing's words, not a match on names. `sites` are Epoch AI's names for the same campus (/api/datacenters),
// and empty where Epoch lists none. A tenant or backstop comes from the issuer's own
// lease 8-K, which names the same campus; none is set where no filing names one.
// test/campus-debt.test.ts checks every quote against the committed filings and every
// site against Epoch's list.

import type { CampusParty, CreditCampus } from '../shared/types/campus-debt'

export interface CampusEntry extends CreditCampus {
  accession_no: string
  ticker: string
}

const EDGAR = 'https://www.sec.gov/Archives/edgar/data'

const FLUIDSTACK_LAKE_MARINER = {
  accession_no: '0001104659-25-078084',
  source_url: `${EDGAR}/1083301/000110465925078084/tm2523008d2_8k.htm`,
  fetched_at: '2026-11-29T16:23:42Z',
}
const FLUIDSTACK_BARBER_LAKE = {
  accession_no: '0000950103-25-012168',
  source_url: `${EDGAR}/1819989/000095010325012168/dp234624_8k.htm`,
  fetched_at: '2026-11-29T16:23:42Z',
}
const FLUIDSTACK_RIVER_BEND = {
  accession_no: '0001104659-25-122052',
  source_url: `${EDGAR}/1964789/000110465925122052/hut-20251217x8k.htm`,
  fetched_at: '2026-11-29T16:23:43Z',
}
const COREWEAVE_ELN_02_03 = {
  accession_no: '0001641172-25-013199',
  source_url: `${EDGAR}/1144879/000164117225013199/form8-k.htm`,
  fetched_at: '2026-11-29T16:24:09Z',
}
const COREWEAVE_ELN_04 = {
  accession_no: '0001493152-25-012458',
  source_url: `${EDGAR}/1144879/000149315225012458/form8-k.htm`,
  fetched_at: '2026-11-29T16:24:09Z',
}

const party = (
  role: CampusParty['role'],
  name: string,
  quote: string,
  filing: Omit<CampusParty, 'role' | 'name' | 'quote'>,
): CampusParty => ({ role, name, quote, ...filing })

export const CAMPUS_DEALS: readonly CampusEntry[] = [
  {
    accession_no: '0001104659-25-100142',
    ticker: 'WULF',
    issuer_entity: 'WULF Compute LLC',
    campus: 'Lake Mariner, Barker, New York',
    sites: ['Anthropic Lake Mariner'],
    quote:
      'WULF Compute intends to use the net proceeds from the Offering to finance a portion of its data center expansion at its Lake Mariner campus in Barker, New York (the “Data Center Expansion”).',
    parties: [
      party(
        'tenant',
        'Fluidstack',
        'Akela Data LLC (“Akela”) had entered into two Datacenter Lease Agreements (the “Fluidstack Leases”) with Fluidstack USA I Inc., a Delaware corporation (“Fluidstack”), pursuant to which Akela has agreed to lease property at the Company’s Lake Mariner data center campus in upstate New York to Fluidstack',
        FLUIDSTACK_LAKE_MARINER,
      ),
      party(
        'backstop',
        'Google',
        'pursuant to which Google has agreed to backstop (the “Google BackStop”) certain obligations of Fluidstack under the Fluidstack Leases.',
        FLUIDSTACK_LAKE_MARINER,
      ),
    ],
  },
  {
    accession_no: '0000950103-25-014401',
    ticker: 'CIFR',
    issuer_entity: 'Cipher Compute LLC',
    campus: 'Barber Lake, Colorado City, Texas',
    sites: ['Anthropic Barber Lake'],
    quote:
      'The Issuer intends to use the net proceeds from the Offering to finance a portion of the construction cost of the Barber Lake Facility, a high-performance computing data center near Colorado City, Texas.',
    parties: [
      party(
        'tenant',
        'Fluidstack',
        'Cipher Barber Lake LLC (“Cipher Barber Lake”) had entered into a Datacenter Lease (the “Fluidstack Lease”) with Fluidstack USA II Inc. (“Fluidstack”), which provides for the development of a data center facility on, and lease to Fluidstack of, Cipher Barber Lake’s facility (the “Facility”) located in Colorado City, Texas',
        FLUIDSTACK_BARBER_LAKE,
      ),
      party(
        'backstop',
        'Google',
        'pursuant to which Google has agreed to backstop (the “Google BackStop”) certain obligations of Fluidstack under the Fluidstack Lease',
        FLUIDSTACK_BARBER_LAKE,
      ),
    ],
  },
  {
    accession_no: '0000950103-26-001659',
    ticker: 'CIFR',
    issuer_entity: 'Black Pearl Compute LLC',
    campus: 'Black Pearl, Wink, Texas',
    sites: [],
    quote:
      'The Issuer intends to use the net proceeds from the offering (1) to finance the remaining cost of the Black Pearl Facility, a high-performance computing data center in Wink, Texas (the “Black Pearl Facility”)',
    parties: [],
  },
  {
    accession_no: '0000950103-26-008678',
    ticker: 'CIFR',
    issuer_entity: 'Stingray Compute LLC',
    campus: 'Stingray',
    sites: [],
    quote:
      'The Issuer intends to use the net proceeds from the offering to (1) finance the remaining cost of the data center (the “Stingray Facility”)',
    parties: [],
  },
  {
    accession_no: '0001493152-25-022506',
    ticker: 'APLD',
    issuer_entity: 'APLD ComputeCo LLC',
    campus: 'Polaris Forge 1, Ellendale, North Dakota',
    sites: ['CoreWeave Ellendale ND'],
    quote:
      'APLD Compute intends to use the net proceeds from the Offering to fund a portion of the construction and associated expenses of its 100 megawatt (“MW”) and 150 MW data centers, ELN-02 and ELN-03 (the “Facilities”), at Applied Digital’s 400 MW Ellendale, North Dakota data center campus (“Polaris Forge 1”)',
    parties: [
      party(
        'tenant',
        'CoreWeave',
        'APLD ELN-02 LLC and APLD ELN-03 LLC, subsidiaries of Applied Digital Corporation, a Nevada corporation (the “Company”), each entered into a datacenter lease (together, the “Datacenter Leases”) with CoreWeave, Inc.',
        COREWEAVE_ELN_02_03,
      ),
    ],
  },
  {
    accession_no: '0001493152-26-008772',
    ticker: 'APLD',
    issuer_entity: 'APLD ComputeCo 2 LLC',
    campus: 'Polaris Forge 2, Harwood, North Dakota',
    sites: [],
    quote:
      'APLD Compute 2 intends to use the net proceeds from the Offering to fund the development and construction of 200 megawatts of critical IT load at Polaris Forge 2, its AI Factory campus in Harwood, North Dakota',
    parties: [],
  },
  {
    accession_no: '0001493152-26-027979',
    ticker: 'APLD',
    issuer_entity: 'APLD ComputeCo 3 LLC',
    campus: 'Polaris Forge 1, Ellendale, North Dakota',
    sites: ['CoreWeave Ellendale ND'],
    quote:
      'APLD ComputeCo 3 intends to use the net proceeds from the Offering to (i) fund the construction and associated expenses of 150 megawatts of critical IT load at the fourth building (“ELN-04”) at Polaris Forge 1, Applied Digital’s AI Factory campus at Ellendale, North Dakota',
    parties: [
      party(
        'tenant',
        'CoreWeave',
        'APLD ELN-02 C LLC, a subsidiary of the Company, and CoreWeave entered into a third datacenter lease (the “Building 4 Lease”) for the full capacity of Building 4 at Polaris Forge 1 (“Building 4”), a 150MW data center to be constructed by the Company.',
        COREWEAVE_ELN_04,
      ),
    ],
  },
  {
    accession_no: '0001859392-26-000074',
    ticker: 'GLXY',
    issuer_entity: 'Galaxy Helios Data Centers II LLC',
    campus: 'Helios, Dickens County, Texas',
    sites: ['Coreweave Helios'],
    quote:
      'The Issuer intends to use the net proceeds from the Offering to finance a portion of the development and construction of two buildings containing eight data halls with a combined total of 400 megawatts (“MW”) of utility capacity and 260 MW of critical IT capacity (the “Project”) to be built on an approximately 260-acre property in Dickens County, Texas',
    parties: [],
  },
  {
    accession_no: '0001104659-26-049810',
    ticker: 'HUT',
    issuer_entity: 'Hut 8 DC LLC',
    campus: 'River Bend, Louisiana',
    sites: ['Anthropic River Bend'],
    quote:
      'The Issuer intends to use the proceeds from the Offering to (i) finance the development and construction of a turnkey data center with 245 megawatts of critical IT capacity and the related substation at Hut 8’s River Bend campus',
    parties: [
      party(
        'tenant',
        'Fluidstack',
        'it entered into a 15-year lease agreement with a subsidiary of Fluidstack Ltd. (“Fluidstack”) for 245 megawatts of IT capacity at the Company’s River Bend data center campus in Louisiana',
        FLUIDSTACK_RIVER_BEND,
      ),
      party(
        'backstop',
        'Google',
        'including a financial backstop provided by Google LLC for all rent and certain other financial obligations under the lease agreement',
        FLUIDSTACK_RIVER_BEND,
      ),
    ],
  },
  {
    accession_no: '0001104659-26-070744',
    ticker: 'HUT',
    issuer_entity: 'Beacon Point DC LLC',
    campus: 'Beacon Point, Nueces County, Texas',
    sites: [],
    quote:
      'to be built on an approximately 521-acre property in Nueces County, Texas (the “Property”) and (2) the construction of the substation located on the Property (together, the “Project”), which data center facility will be leased to a tenant that is a high-investment-grade company (i.e., rated AA- or higher) as of the date hereof',
    parties: [],
  },
  {
    accession_no: '0001193125-26-208905',
    ticker: 'CORZ',
    issuer_entity: 'Core Scientific Finance I LLC',
    campus: 'Dalton, Denton, Marble and Muskogee',
    sites: [
      'CoreWeave Denton TX',
      'CoreWeave Dalton 1 & 2',
      'CoreWeave Marble NC',
      'CoreWeave Muskogee OK',
    ],
    quote:
      'Core Scientific will provide a customary completion guarantee with respect to the development and construction of certain datacenters located in Dalton, Georgia; Denton, Texas; Marble, North Carolina; and Muskogee, Oklahoma (collectively, the “Projects”)',
    parties: [],
  },
]

const BY_ACCESSION: ReadonlyMap<string, CampusEntry> = new Map(
  CAMPUS_DEALS.map((d) => [d.accession_no, d]),
)

/** The campus a stored deal funds, by its accession number, or null where none is read. */
export function campusOf(accession_no: string): CreditCampus | null {
  const e = BY_ACCESSION.get(accession_no)
  if (!e) return null
  return {
    issuer_entity: e.issuer_entity,
    campus: e.campus,
    sites: [...e.sites],
    quote: e.quote,
    parties: e.parties.map((p) => ({ ...p })),
  }
}
