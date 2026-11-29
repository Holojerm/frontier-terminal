// The campus a deal funds, where the issuer's own filing names it
// (layers/credit/server/campuses.ts): on /api/credit's deals, and per site on
// /api/datacenters (layers/credit/server/campus-debt.ts).

/** A tenant or backstop another filing of the same issuer names for the campus. */
export interface CampusParty {
  /** tenant: leases the campus. backstop: stands behind the tenant's rent. */
  role: 'tenant' | 'backstop'
  name: string
  /** The filing's words, verbatim. */
  quote: string
  accession_no: string
  source_url: string
  fetched_at: string
}

export interface CreditCampus {
  /** The subsidiary that issued the notes, as the release names it. */
  issuer_entity: string
  /** The campus, as the release names it. */
  campus: string
  /** Epoch AI's names for the data-center sites it funds; empty when Epoch lists none. */
  sites: string[]
  /** The release's sentence on what the proceeds fund, verbatim. */
  quote: string
  parties: CampusParty[]
}

/** One filed deal behind a site: the notes, the campus link and the filing. */
export interface CampusDebt extends CreditCampus {
  ticker: string
  /** The listed company whose subsidiary issued the notes. */
  company: string
  trade_date: string
  principal_usd: number | null
  notes: {
    label: string
    coupon: number | null
    maturity: string
    /** Percent of principal, when the release states it. */
    price_to_public: number | null
    spread_bp: number | null
    /** derived: the coupon less the Treasury par yield at its tenor, assuming par. */
    spread_basis: string | null
  }[]
  accession_no: string
  source_url: string
  fetched_at: string
}
