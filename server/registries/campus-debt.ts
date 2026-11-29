// The filed debt behind each data-center site, for the compute layer's /api/datacenters
// and get_datacenters: the credit layer's deals tied to a campus
// (layers/credit/server/campus-debt.ts), in the shape compute shows (SiteDebt). Composed
// here so compute never imports credit; the annotation fails typecheck if they drift.

import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import type { SiteDebt } from '#layers/compute/shared/utils/compute-views'
import { campusDebtBySite as bySite } from '#layers/credit/server/campus-debt'

export { campusDebtStamp } from '#layers/credit/server/campus-debt'

export const campusDebtBySite: (db: PipelineDb) => Promise<Map<string, SiteDebt[]>> = bySite
