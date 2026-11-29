// The filed debt behind each data-center site: the stored deals campuses.ts ties to a
// campus, by Epoch AI's site name. The compute layer's /api/datacenters reads it through
// server/registries/campus-debt.ts, so neither layer imports the other.

import { inArray } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import type { CampusDebt } from '../shared/types/campus-debt'
import { CAMPUS_DEALS, campusOf } from './campuses'
import { ISSUER_BY_CIK } from './issuers'
import { creditStamp } from './utils/terminal-credit'

/** The cache key a view of campus debt adds to its own: the credit reads. */
export const campusDebtStamp = (db: PipelineDb): Promise<string> => creditStamp(db)

/** Every stored deal campuses.ts ties to a campus, by Epoch site name, newest first. */
export async function campusDebtBySite(db: PipelineDb): Promise<Map<string, CampusDebt[]>> {
  const offerings = await db
    .select()
    .from(tables.debtOfferings)
    .where(
      inArray(
        tables.debtOfferings.accession_no,
        CAMPUS_DEALS.map((d) => d.accession_no),
      ),
    )
  const bySite = new Map<string, CampusDebt[]>()
  if (offerings.length === 0) return bySite
  const tranches = await db
    .select()
    .from(tables.debtTranches)
    .where(
      inArray(
        tables.debtTranches.offering_id,
        offerings.map((o) => o.id),
      ),
    )
    .orderBy(tables.debtTranches.tenor_years)
  for (const o of offerings.sort((a, b) => b.trade_date.localeCompare(a.trade_date))) {
    const campus = campusOf(o.accession_no)
    if (!campus) continue
    const ts = tranches.filter((t) => t.offering_id === o.id)
    const usd = ts.filter((t) => t.currency === 'USD' && t.principal !== null)
    const deal: CampusDebt = {
      ...campus,
      ticker: o.ticker ?? '',
      company: ISSUER_BY_CIK.get(o.cik)?.name ?? o.issuer,
      trade_date: o.trade_date,
      principal_usd: usd.length ? usd.reduce((n, t) => n + t.principal!, 0) : null,
      notes: ts.map((t) => ({
        label: t.label,
        coupon: t.coupon,
        maturity: t.maturity,
        price_to_public: t.price_to_public,
        spread_bp: t.spread_bp,
        spread_basis: t.spread_basis,
      })),
      accession_no: o.accession_no,
      source_url: o.source_url,
      fetched_at: o.fetched_at,
    }
    for (const site of campus.sites) bySite.set(site, [...(bySite.get(site) ?? []), deal])
  }
  return bySite
}
