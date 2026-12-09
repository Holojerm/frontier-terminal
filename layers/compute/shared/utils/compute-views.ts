// The payloads behind the recipe-read compute panels: /api/datacenters and
// /api/utilization.

import type { LabId, Prov, RecipeCitation } from '../../../core/shared/types/common'

export interface DataCentersData {
  as_of: string | null
  snapshot: string | null
  sites: number
  total_mw: number
  total_h100e: number
  labs: {
    lab: LabId
    mw: number
    h100e: number
    sites: number
    /** Counted sites this lab shares with another named user, a lab or a company. */
    shared: number
    /**
     * Sites counted because Epoch names the lab the owner (#confident or #likely) and a
     * user only at #speculative, with no other user named.
     */
    by_owner: number
    /** The site names, largest first. */
    names: string[]
    /**
     * Sites Epoch names this lab a user of that another tracked lab owns or also uses, and
     * this lab doesn't own: not in `mw`, which counts each site for one lab. Largest first.
     */
    elsewhere: { name: string; mw: number; labs: LabId[] }[]
  }[]
  /**
   * Labs Epoch names as a user only at #speculative. One that also owns such a site has a
   * `labs` row counted by owner; the rest are a stated gap.
   */
  speculative_only: LabId[]
  /** Every site in the snapshot, largest first: Epoch's owner and users verbatim, confidence tags included. */
  site_list: {
    name: string
    mw: number
    h100e: number | null
    owner: string
    users: string
    country: string
    /** The filed debt behind the site: notes whose filing names its campus, newest first. */
    debt: SiteDebt[]
  }[]
  /** What the debt on the sites can't show. */
  debt_gaps: { id: string; title: string; reason: string }[]
  source: RecipeCitation | null
  caveat: string
}

/**
 * One filed deal behind a site, as the credit layer reads it (its campus-debt.ts, composed
 * by server/registries/campus-debt.ts, which typechecks the two shapes against each other).
 */
export interface SiteDebt {
  ticker: string
  /** The listed company whose subsidiary issued the notes. */
  company: string
  /** The subsidiary that issued them, as the release names it. */
  issuer_entity: string
  /** The campus, as the release names it. */
  campus: string
  /** Epoch's names for the sites the deal funds. */
  sites: string[]
  /** The release's words on what the proceeds fund. */
  quote: string
  trade_date: string
  principal_usd: number | null
  notes: {
    label: string
    coupon: number | null
    maturity: string
    price_to_public: number | null
    spread_bp: number | null
    spread_basis: string | null
  }[]
  /** The tenant and backstop the issuer's lease filing names, each with its words. */
  parties: {
    role: 'tenant' | 'backstop'
    name: string
    quote: string
    accession_no: string
    source_url: string
    fetched_at: string
  }[]
  accession_no: string
  source_url: string
  fetched_at: string
}

// ── Compute utilization: spot prices, implied load, revenue per MW ──────────

/** A pair of bounds. The site prints both ends and never a midpoint. */
export interface Bounds {
  low: number
  high: number
}

export interface SpotProviderRow extends Prov {
  provider: string
  provider_name: string
  gpu: string
  /** USD per GPU-hour: the median of the provider's rows that print a spot price. */
  on_demand: number
  spot: Bounds
  /** Spot ÷ on-demand, 0 to 1. Near 1 means little spare capacity is on offer. */
  ratio: Bounds
  rows: number
}

export interface ImpliedModelRow {
  /** The benchmark's own model name. */
  model: string
  results: number
  /** Tokens per second on one H100-equivalent: our division, not an MLPerf metric. */
  slowest: { per_h100e: number; result_id: string; accelerator: string }
  fastest: { per_h100e: number; result_id: string; accelerator: string }
  /** H100-equivalents the stated volume would keep busy at those two speeds. */
  h100e_busy: Bounds
  /** That load as a share of the fleet: fastest result over the fleet's 95th percentile, slowest over its 5th. */
  share: Bounds
}

/** One round's fastest result for a chip, benchmark and accelerator count. Unverified by MLCommons. */
export interface MlperfRoundResult {
  /** Tokens per second per accelerator: our division, not an MLPerf metric. */
  per_accelerator: number
  result_id: string
  submitter: string | null
  system: string | null
}

export interface MlperfRoundsRow {
  /** The chip as the newest round names it, without a system's "(x87)" count. */
  accelerator: string
  model: string
  /** The system size every round's result shares. */
  accelerators: number
  /** One entry per round in `rounds`, oldest first; null where that round has no such result. */
  results: (MlperfRoundResult | null)[]
  /** The newest result over the one before it, less one: 0.25 is 25% more tokens per second. */
  change: number
}

/** A disclosed compute contract, hand-read from the parties' own filing or release. */
export interface FrontierContractRow extends Prov {
  id: string
  buyer: string
  seller: string
  /** YYYY-MM-DD, the day the deal was made public. */
  announced: string
  value_usd: number
  /** fixed: a stated total. up_to: a ceiling. at_least: a floor. per_month: a monthly fee. */
  value_kind: 'fixed' | 'up_to' | 'at_least' | 'per_month'
  capacity_mw: number | null
  gpus: number | null
  /** The chip, or chips separated by commas where the source names a mix. */
  gpu_model: string | null
  term_years: number | null
  /** The longer end where the source gives the term as a range. */
  term_years_max: number | null
  /** The source's own words for the term. */
  term_text: string | null
  source_title: string
  publisher: string
  /** The source's sentences that hold each figure, verbatim. */
  quotes: string[]
  /** Pages a figure the main source lacks was read from. */
  other_source_urls: string[]
  note: string | null
  /** H100-equivalents the contract covers: its GPUs at Epoch's rating, else its power at the site average. */
  h100e: (Bounds & { basis: 'gpus' | 'mw' }) | null
  /** The value spread evenly over the term, per H100-equivalent hour; null with no term or capacity. */
  usd_per_h100e_hour: Bounds | null
  /** Why there is no rate. */
  missing: string | null
  /** The on-demand price per H100e-hour in the week of the announcement, low and high across H100 and B200 (or the named chip's alone). */
  on_demand_then: { date: string; basis: 'live' | 'archived'; usd_per_h100e_hour: Bounds } | null
  /** The rate over that on-demand price: the low end against the dearer on-demand price. */
  against_on_demand: Bounds | null
}

export interface UtilizationData {
  as_of: string | null
  spot: {
    providers: SpotProviderRow[]
    /** How many providers must print a spot price for one GPU before a combined figure is shown. */
    providers_needed: number
    /** Per GPU: the median across providers, or null below the quorum. */
    combined: { gpu: string; providers: number; ratio: Bounds | null }[]
    method: string
    caveat: string
  }
  implied: {
    lab: LabId
    tokens: {
      quarter: string
      period_end: string
      per_minute: number
      /** "nearly", "over", … as the release words it, or null for a bare figure. */
      qualifier: string | null
      /** The release's sentence, verbatim. */
      sentence: string
      source: RecipeCitation
    }
    history: { quarter: string; period_end: string; per_minute: number; qualifier: string | null }[]
    fleet: {
      label: string
      date: string
      h100e: { p5: number; median: number; p95: number }
      source: RecipeCitation
    }
    models: ImpliedModelRow[]
    /** Results left out because Epoch rates no H100-equivalent for their accelerator. */
    unrated_results: number
    benchmark: { round: string; footnote: string; source: RecipeCitation }
    chip_ratings: RecipeCitation
    method: string
    caveat: string
  } | null
  /** Every stored MLPerf round side by side; null until two rounds are stored. */
  benchmark_rounds: {
    /** Oldest first. */
    rounds: string[]
    rows: MlperfRoundsRow[]
    /** Chips in a stored round with no like-for-like result in another. */
    accelerators_left_out: number
    /** Results from systems that mix chips, which have no one chip to divide by. */
    mixed_results: number
    footnote: string
    sources: RecipeCitation[]
    method: string
  } | null
  coreweave: {
    quarters: {
      quarter: string
      period_end: string
      revenue_usd: number
      active_mw: number
      qualifier: string | null
      /** Revenue ÷ the average of active power at the quarter's start and end; null for the first quarter stored. */
      revenue_per_mw: number | null
    }[]
    /** The newest quarter's revenue as a share of what its power would bill at CoreWeave's list prices today. */
    floor: {
      quarter: string
      share: Bounds
      h100e_per_mw: number
      list_usd_per_h100e_hour: Bounds
    } | null
    sources: RecipeCitation[]
    method: string
    caveat: string
  } | null
  /** Frontier-scale capacity against one GPU on demand, all in USD per H100-equivalent hour. */
  frontier_scale: {
    /** Today's on-demand median per GPU, put on Epoch's H100-equivalent scale. */
    on_demand: {
      gpu: string
      usd_per_gpu_hour: number
      providers: number
      h100e: number
      usd_per_h100e_hour: number
    }[]
    /** CoreWeave's filed revenue per average active MW, spread over the H100e a MW holds. Oldest first. */
    coreweave: { quarter: string; period_end: string; usd_per_h100e_hour: number }[]
    /** Newest announcement first. */
    contracts: FrontierContractRow[]
    /** Epoch AI's H100-equivalents per MW, summed over the sites it tracks. */
    h100e_per_mw: number
    sources: RecipeCitation[]
    method: string
    caveat: string
  } | null
  demand_shape: {
    window: { from: string; to: string }
    days: number
    mean_tokens: number
    peak_tokens: number
    peak_date: string
    /** Average day ÷ busiest day. */
    ratio: number
    source: Prov | null
    citation: string | null
    caveat: string
  } | null
}
