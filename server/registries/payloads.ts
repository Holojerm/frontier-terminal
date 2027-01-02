// Every payload the publisher builds (layers/core/server/utils/publisher.ts), in build order:
// the app's composition root for published data. One route's answer is one entry; a family
// (each alert, each SKU) is one entry whose files are its shards.
//
// An entry rebuilds when the terminal stamp moves, which every poll does, and when its own
// `stamp` does. `stamp` is therefore only for writes that land between polls and that the
// terminal stamp (terminal-cache.ts › terminalStamps) does not see.
//
// An entry with `asOf` also answers `as_of`, so its `build` must read every table as of ctx.at.
// Raise its `rev` when that past has to be built again.

import manifest from '~~/fleet.json'

import { ADOPTION_RECIPE_IDS, queryAdoption } from '#layers/adoption/server/utils/terminal-adoption'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { queryRankings } from '#layers/adoption/server/utils/terminal-rankings'
import { querySpend } from '#layers/adoption/server/utils/terminal-spend'
import { alertsVersion } from '#layers/alerts/server/pipeline/stored-repeats'
import { ALERT_SHARDS, alertFiles } from '#layers/alerts/server/utils/alert-pages'
import { queryEveryAlert, queryOverview } from '#layers/alerts/server/utils/terminal-alerts'
import { suppliersStamp } from '#layers/companies/server/suppliers/store'
import {
  callGuidanceStamp,
  queryAllCallGuidance,
} from '#layers/companies/server/utils/terminal-call-guidance'
import { queryDependencies } from '#layers/companies/server/utils/terminal-dependencies'
import { filingDays, queryExposure } from '#layers/companies/server/utils/terminal-exposure'
import { PARENT_RECIPE_IDS, queryParents } from '#layers/companies/server/utils/terminal-parents'
import { queryProspectus } from '#layers/companies/server/utils/terminal-prospectus'
import { queryRevenue } from '#layers/companies/server/utils/terminal-revenue'
import { querySuppliers } from '#layers/companies/server/utils/terminal-suppliers'
import {
  queryTokenClaims,
  tokenClaimsStamp,
} from '#layers/companies/server/utils/terminal-token-claims'
import { gridLoadStamp, queryGridLoad } from '#layers/compute/server/power/grid-query'
import { powerSitesStamp } from '#layers/compute/server/power/stamp'
import { printsStamp } from '#layers/compute/server/prints/store'
import {
  dataCentersStamp,
  queryDataCenters,
  queryPowerSites,
} from '#layers/compute/server/utils/terminal-datacenters'
import { gpuRunsStamp, queryGpuPrices } from '#layers/compute/server/utils/terminal-gpu'
import { queryPrints } from '#layers/compute/server/utils/terminal-prints'
import { SINGLE_FILE, sharded } from '#layers/core/server/utils/published'
import type { Publishable } from '#layers/core/server/utils/publisher'
import {
  queryCoverage,
  queryDataFreshness,
  recipeRunsStamp,
  stampOf,
} from '#layers/core/server/utils/terminal-db'
import { creditStamp, queryCredit } from '#layers/credit/server/utils/terminal-credit'
import {
  obligationsStamp,
  queryObligations,
} from '#layers/credit/server/utils/terminal-obligations'
import { queryRaises, raisesStamp } from '#layers/credit/server/utils/terminal-raises'
import { EPOCH_ECI } from '#layers/models/server/recipes/epoch-eci'
import { queryCapability } from '#layers/models/server/utils/terminal-capability'
import { queryDisclosures } from '#layers/models/server/utils/terminal-disclosures'
import { queryReleases } from '#layers/models/server/utils/terminal-releases'
import { queryGroundTruths } from '#layers/press/server/utils/terminal-ground-truth'
import { queryReported, reportedStamp } from '#layers/press/server/utils/terminal-reported'
import { queryTrackRecord } from '#layers/press/server/utils/terminal-track-record'
import { LIMIT_RECIPE_IDS, queryLimits } from '#layers/pricing/server/utils/terminal-limits'
import { queryPriceHistories, queryPrices } from '#layers/pricing/server/utils/terminal-prices'
import { repoSlug, workflowRunsUrl } from '#layers/reliability/server/pipeline/reliability/deploys'
import {
  incidentArchiveStamp,
  queryIncidents,
} from '#layers/reliability/server/utils/terminal-incidents'
import { probesStamp, queryProbes } from '#layers/reliability/server/utils/terminal-probes'
import {
  queryReliability,
  reliabilityStamp,
} from '#layers/reliability/server/utils/terminal-reliability'
import { querySignals, signalsStamp } from '#layers/signals/server/utils/terminal-signals'
import { listedHiringStamp, queryListedHiring } from '#layers/talent/server/listed-hiring/query'
import { queryHiring, queryHiringHistory } from '#layers/talent/server/utils/terminal-hiring'
import { PAY_RECIPE_IDS, queryPay } from '#layers/talent/server/utils/terminal-pay'
import { listedStamp, queryListed } from '#layers/terminal/server/utils/terminal-listed'
import {
  UTILIZATION_RECIPES,
  queryUtilization,
} from '#layers/terminal/server/utils/terminal-utilization-query'
import { buildThesisDigest } from '#layers/theses/server/theses/digest'
import { loadDigestInput } from '#layers/theses/server/utils/digest-input'
import { queryTheses } from '#layers/theses/server/utils/terminal-theses'

/** Files the SKU histories are spread over. */
export const SKU_SHARDS = 64

/** What each payload of one file holds, by name. */
export interface PayloadTypes {
  overview: OverviewData
  prices: PricesData
  limits: LimitsData
  hiring: HiringData
  'hiring-history': HiringHistoryData
  'hiring-listed': ListedHiringData
  pay: PayData
  revenue: RevenueData
  prospectus: ProspectusData
  exposure: ExposureData
  dependencies: DependenciesData
  parents: ParentsData
  suppliers: SuppliersData
  'token-claims': TokenClaimsData
  /** Every statement: a reader's are cut from it (scopeCallGuidance). */
  'call-guidance': CallGuidanceData
  listed: ListedData
  reported: ReportedData
  'track-record': TrackRecordData
  /** A file per lab beside the one for all of them. */
  'ground-truth': GroundTruthData
  incidents: IncidentsData
  probes: ProbesData
  reliability: ReliabilityData
  rankings: RankingsData
  spend: SpendData
  adoption: AdoptionData
  utilization: UtilizationData
  'gpu-prices': GpuPricesData
  datacenters: DataCentersData
  'power-sites': PowerSitesData
  'grid-load': GridLoadData
  prints: PrintsData
  credit: CreditData
  'credit-raises': RaisesData
  'credit-obligations': ObligationsData
  releases: ReleasesData
  capability: CapabilityData
  disclosures: DisclosuresData
  theses: ThesesData
  signals: SignalsData
  coverage: CoverageData
  'data-freshness': DataFreshness
  'digest-sample': { html: string }
}

/** What one member of each sharded family holds. The alert list has its own files (alert-pages.ts). */
export interface PayloadFamilies {
  alert: AlertDetailData
  'price-history': PriceHistoryData
}

const one = <K extends keyof PayloadTypes>(
  name: K,
  query: (...args: Parameters<Publishable['build']>) => Promise<PayloadTypes[K]>,
  stamp?: Publishable['stamp'],
  asOf?: Publishable['asOf'],
): Publishable => ({
  name,
  stamp,
  asOf,
  build: async (db, ctx) => ({ [SINGLE_FILE]: await query(db, ctx) }),
})

const reliabilityOptions = () => {
  const repoUrl = manifest.links.github ?? ''
  const slug = repoSlug(repoUrl)
  return {
    buildSha: useRuntimeConfig().public.buildSha || null,
    repoUrl,
    runsUrl: slug ? workflowRunsUrl(slug) : '',
  }
}

/** A version a day since the store's first fetch (payload-versions.ts). */
const DAILY = { rev: 1 }
/** And at each Internet Archive capture before it. */
const FROM_PRICE_ARCHIVE = { rev: 1, earlier: (db: PipelineDb) => captureDays(db, 'pricing') }
const FROM_JOB_ARCHIVE = { rev: 1, earlier: (db: PipelineDb) => captureDays(db, 'hiring') }

export const PAYLOADS: readonly Publishable[] = [
  one('overview', queryOverview),
  {
    name: 'alerts',
    asOf: DAILY,
    stamp: alertsVersion,
    ownStampOnly: true,
    build: async (db, ctx) => {
      const { alerts, repeats } = await queryEveryAlert(db, ctx)
      // The list shows each cited row's changed fields; only the permalink carries all of them.
      const views = alerts.map((a) => ({
        ...a,
        changes: a.changes.map(({ fields: _, ...change }) => change),
      }))
      return alertFiles(views, repeats, stampOf(ctx))
    },
  },
  {
    name: 'alert',
    stamp: alertsVersion,
    ownStampOnly: true,
    build: async (db, ctx) => {
      const { alerts } = await queryEveryAlert(db, ctx)
      return sharded(
        alerts.map((alert) => [alert.id, { ...stampOf(ctx), alert }] as const),
        ALERT_SHARDS,
      )
    },
  },
  one('prices', queryPrices, undefined, FROM_PRICE_ARCHIVE),
  {
    name: 'price-history',
    asOf: FROM_PRICE_ARCHIVE,
    build: async (db, ctx) => sharded(await queryPriceHistories(db, ctx), SKU_SHARDS),
  },
  one('limits', queryLimits, (db) => recipeRunsStamp(db, LIMIT_RECIPE_IDS)),
  one('hiring', queryHiring, undefined, FROM_JOB_ARCHIVE),
  one('hiring-history', queryHiringHistory, undefined, FROM_JOB_ARCHIVE),
  one('hiring-listed', (db, ctx) => queryListedHiring(db, ctx.now()), listedHiringStamp),
  one('pay', queryPay, (db) => recipeRunsStamp(db, PAY_RECIPE_IDS)),
  one('revenue', queryRevenue, undefined, DAILY),
  one('prospectus', queryProspectus),
  one('exposure', queryExposure, undefined, { rev: 1, earlier: filingDays }),
  one('dependencies', queryDependencies),
  one('parents', queryParents, (db) => recipeRunsStamp(db, PARENT_RECIPE_IDS)),
  one('suppliers', querySuppliers, suppliersStamp),
  one('token-claims', queryTokenClaims, tokenClaimsStamp, DAILY),
  one('call-guidance', queryAllCallGuidance, callGuidanceStamp, DAILY),
  one('listed', queryListed, listedStamp),
  one('reported', queryReported, reportedStamp, DAILY),
  one('track-record', queryTrackRecord, undefined, DAILY),
  {
    name: 'ground-truth',
    asOf: DAILY,
    stamp: reportedStamp,
    build: async (db, ctx) => {
      const { all, labs } = await queryGroundTruths(db, ctx)
      return { [SINGLE_FILE]: all, ...labs }
    },
  },
  one('incidents', queryIncidents, incidentArchiveStamp),
  one('probes', queryProbes, probesStamp),
  one(
    'reliability',
    (db, ctx) => queryReliability(db, ctx, reliabilityOptions()),
    async (db) => [await reliabilityStamp(db), useRuntimeConfig().public.buildSha].join('@'),
  ),
  one('rankings', queryRankings),
  one('spend', querySpend),
  one('adoption', queryAdoption, (db) => recipeRunsStamp(db, ADOPTION_RECIPE_IDS)),
  one('utilization', queryUtilization, (db) => recipeRunsStamp(db, UTILIZATION_RECIPES)),
  one('gpu-prices', queryGpuPrices, gpuRunsStamp),
  one('datacenters', queryDataCenters, dataCentersStamp),
  one('power-sites', queryPowerSites, powerSitesStamp),
  one('grid-load', queryGridLoad, gridLoadStamp),
  one('prints', queryPrints, printsStamp),
  one('credit', queryCredit, creditStamp),
  one('credit-raises', queryRaises, raisesStamp),
  one('credit-obligations', queryObligations, obligationsStamp),
  one('releases', queryReleases),
  one('capability', queryCapability, (db) => recipeRunsStamp(db, [EPOCH_ECI.id])),
  one('disclosures', queryDisclosures),
  one('theses', queryTheses),
  one('signals', querySignals, signalsStamp),
  one('coverage', queryCoverage, (db) => recipeRunsStamp(db)),
  one('data-freshness', queryDataFreshness),
  one('digest-sample', async (_db, ctx) => {
    const { appName, appUrl } = useRuntimeConfig().public
    const input = await loadDigestInput(ctx.now())
    return { html: buildThesisDigest({ ...input, appName, appUrl, audience: 'public' }).html }
  }),
]
