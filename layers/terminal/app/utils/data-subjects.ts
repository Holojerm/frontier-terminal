// The subjects /data groups its tables under, in the site's navigation order. A table
// not named here lands under Reference; layers/terminal/test/data-subjects.test.ts
// fails until every exported table is placed.

export interface DataSubject {
  id: string
  label: string
  tables: readonly string[]
}

export const DATA_SUBJECTS: readonly DataSubject[] = [
  {
    id: 'labs',
    label: 'The labs',
    tables: [
      'prices_latest',
      'archived_prices',
      'archived_rate_limits',
      'jobs_open',
      'archived_hiring',
      'incidents',
      'archived_incidents',
      'latency_probes',
      'probe_days',
      'disclosures',
      'disclosure_timelines',
      'capability_prices',
      'download_series',
      'token_claims',
      'filers',
      'report_deadlines',
      'revenue_facts',
      'prospectus_statements',
      'prospectus_commitments',
      'prospectus_concentration',
      'prospectus_shares',
      'prospectus_risk_factors',
      'prospectus_equity_sales',
    ],
  },
  {
    id: 'companies',
    label: 'Companies',
    tables: [
      'filed_facts',
      'filed_text_facts',
      'exposure_quarters',
      'dependency_edges',
      'supplier_passages',
      'filed_guidance',
      'call_documents',
      'debt_offerings',
      'debt_tranches',
      'off_balance_obligations',
      'capital_raises',
      'financing_lines',
      'atm_sales',
      'form_d_filings',
      'spv_holdings',
      'listed_jobs',
      'listed_hiring_reads',
    ],
  },
  {
    id: 'infrastructure',
    label: 'Infrastructure',
    tables: [
      'archived_gpu_prices',
      'hardware_prints',
      'power_site_ties',
      'grid_load_days',
      'ercot_large_load_facts',
    ],
  },
  {
    id: 'track-record',
    label: 'Track record',
    tables: [
      'alerts',
      'track_record_candidates',
      'track_record_verdicts',
      'reported_articles',
      'reported_figures',
      'guidance_resolutions',
      'signal_results',
      'forward_calls',
      'forward_call_scores',
      'claim_readings',
      'claim_status_changes',
      'claim_verdicts',
    ],
  },
  {
    id: 'reference',
    label: 'Reference',
    tables: [
      'entity_identifiers',
      'entity_securities',
      'changes',
      'snapshots',
      'source_runs',
      'archive_captures',
      'recipe_observations',
    ],
  },
]

/** Each subject with the tables present in `names`, in the subject's order; strays go to Reference. */
export function groupBySubject<T extends { name: string }>(
  tables: readonly T[],
): { id: string; label: string; tables: T[] }[] {
  const byName = new Map(tables.map((t) => [t.name, t]))
  const placed = new Set(DATA_SUBJECTS.flatMap((s) => s.tables))
  const strays = tables.filter((t) => !placed.has(t.name))
  return DATA_SUBJECTS.map((s) => ({
    id: s.id,
    label: s.label,
    tables: [
      ...s.tables.flatMap((n) => (byName.has(n) ? [byName.get(n)!] : [])),
      ...(s.id === 'reference' ? strays : []),
    ],
  })).filter((s) => s.tables.length > 0)
}
