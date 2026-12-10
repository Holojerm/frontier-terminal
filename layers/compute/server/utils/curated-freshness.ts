// When this layer's hand-read files (server/curated/) were last read at their sources, as
// freshness checks the shell runs with the others
// (layers/terminal/server/utils/terminal-freshness.ts). Each limit is how long that
// file's facts can go unread, from how often its sources change.

import frontierContractsJson from '../curated/frontier-contracts.json'
import gridAreasJson from '../curated/grid-areas.json'
import printTiesJson from '../curated/print-ties.json'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * A contract's value, capacity or term is restated in its parties' next 8-K or
 * quarterly report, and a new contract between a lab and a cloud has been announced
 * every month or two. Sixty days unread is about one of each missed, inside a quarter.
 */
export const FRONTIER_CONTRACTS_REREAD_MS = 60 * DAY_MS

export const frontierContractsCheckOf = (
  contracts: readonly { fetched_at: string }[],
): FreshnessCheck =>
  handReadCheck({
    key: 'frontier-contracts',
    label:
      'The hand-read compute contracts (layers/compute/server/curated/frontier-contracts.json)',
    kind: 'frontier_contracts_stale',
    maxAgeMs: FRONTIER_CONTRACTS_REREAD_MS,
    path: '/api/utilization',
    reads: contracts.map((c) => c.fetched_at),
  })

export const frontierContractsCheck = frontierContractsCheckOf(frontierContractsJson.contracts)

/**
 * EIA-861 is one file a year, posted each October for the year before. A year after
 * any read a newer year is out, or about to be; a utility's balancing authority
 * rarely moves, so nothing is lost by waiting that long.
 */
export const GRID_AREAS_REREAD_MS = 365 * DAY_MS

export const gridAreasCheckOf = (table: { fetched_at: string }): FreshnessCheck =>
  handReadCheck({
    key: 'grid-areas',
    label: 'The EIA-861 utility map (layers/compute/server/curated/grid-areas.json)',
    kind: 'grid_areas_stale',
    maxAgeMs: GRID_AREAS_REREAD_MS,
    path: '/api/grid-load',
    reads: [table.fetched_at],
  })

export const gridAreasCheck = gridAreasCheckOf(gridAreasJson)

/**
 * How long past its due date a tie's source may go unread. A 10-K's date moves by two
 * or three weeks from one year to the next, and a large filer has 60 days from its
 * year end, so 45 days past the anniversary the next one is on EDGAR.
 */
export const PRINT_TIES_GRACE_MS = 45 * DAY_MS

type TieSource = Pick<PrintTie, 'source_kind' | 'source_title' | 'published' | 'fetched_at'>

/**
 * When a tie's source is due a re-read. An annual filing or report is replaced by
 * the next year's, a year after it was published, whenever we last read it; a company
 * statement has no successor, so it is due a year after its last read.
 */
export function tieDueAt(tie: TieSource): string {
  const from = new Date(
    tie.source_kind === 'company_statement' ? tie.fetched_at : `${tie.published}T00:00:00.000Z`,
  )
  from.setUTCFullYear(from.getUTCFullYear() + 1)
  return from.toISOString()
}

/** Owed from the first tie whose source is due, which the event names. */
export const printTiesCheckOf = (ties: readonly TieSource[]): FreshnessCheck => ({
  key: 'print-ties',
  label: 'The hand-read hardware ties (layers/compute/server/curated/print-ties.json)',
  kind: 'print_ties_stale',
  maxAgeMs: PRINT_TIES_GRACE_MS,
  path: '/api/prints',
  async evidence() {
    const first = ties
      .map((tie) => ({ tie, due: tieDueAt(tie) }))
      .sort((a, b) => (a.due < b.due ? -1 : 1))[0]
    if (!first) return { owedSince: null }
    const { tie, due } = first
    return {
      owedSince: due,
      note:
        tie.source_kind === 'company_statement'
          ? `“${tie.source_title}” was last read ${tie.fetched_at.slice(0, 10)}`
          : `${tie.source_title} was published ${tie.published}, so the next year’s is due`,
    }
  },
})

export const printTiesCheck = printTiesCheckOf(printTiesJson.ties as readonly TieSource[])
