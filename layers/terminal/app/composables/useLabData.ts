// Every read the lab page and its tear sheet print, fetched once per lab. Both pages call
// this, so a figure on the sheet is the figure on the page: one query, one window, one
// transform. The sections (components/Lab/) render it in full on the page and compact on
// the sheet.
//
// Each payload is narrowed to the lab in its `transform`, on the server, so the other labs'
// rows never reach the HTML. Every fetch has an explicit per-lab key: Nuxt derives an
// automatic key from the call site, not from what a transform closes over, so all the lab
// pages would share one cache entry and a client-side navigation would render the first
// lab's rows under the second lab's heading. The keys are shared by both pages, so opening
// the sheet from the page reads nothing again.
//
// Every useFetch starts before the one await, and every computed is made before it too: a
// composable loses the component instance after its first await.

import type { ThesisView } from '../../../theses/shared/utils/thesis-types'
import type { IncidentsData } from '../../../reliability/shared/types/incidents'
import type { PricesData } from '../../../pricing/shared/types/prices'

/** Alert-tier rows the page lists; the sheet prints the newest SHEET_ALERTS of them. */
export const LAB_ALERTS = 10
/** Priced SKUs in the page's catalog; the rest are on /prices with the lab preselected. */
const CATALOG_ROWS = 15
/** Incidents the Operations section lists. */
const INCIDENTS_SHOWN = 10

export type LabPrices = PricesData & { lab_skus: number }
export type LabIncidents = IncidentsData & { incident_count: number }

export async function useLabData(lab: LabId) {
  const isThisLab = (id: string) => id === lab
  const stamps = useStamps()
  const config = useRuntimeConfig()
  const siteUrl = config.public.appUrl.replace(/\/+$/, '')

  // No explicit generic on the reshaping fetches: it would pin the data type to the
  // response type, which a transform that adds a field cannot satisfy.
  const prices = useFetch('/api/prices', {
    key: `lab-prices:${lab}`,
    transform: (d: PricesData): LabPrices => {
      const rows = d.rows.filter((r) => r.provider === lab)
      return {
        ...d,
        // Priced rows only, a page of them.
        rows: labCatalogOrder(
          rows.filter((r) => r.input_per_mtok !== null || r.output_per_mtok !== null),
        ).slice(0, CATALOG_ROWS),
        matrix: { ...d.matrix, cells: d.matrix.cells.filter((c) => c.provider === lab) },
        lab_skus: rows.length,
      }
    },
  })
  const revenue = useFetch<RevenueData>('/api/revenue', {
    key: `lab-revenue:${lab}`,
    transform: (d: RevenueData): RevenueData => providersOf(d, isThisLab),
  })
  const rankings = useFetch<RankingsData>('/api/rankings', {
    key: `lab-rankings:${lab}`,
    transform: (d: RankingsData): RankingsData => ({
      ...d,
      top_models: d.top_models.filter((m) => m.provider === lab),
      // The daily series is /rankings' chart; nothing here draws it.
      series: [],
    }),
  })
  const spend = useFetch<SpendData>('/api/spend', {
    key: `lab-spend:${lab}`,
    transform: (d: SpendData): SpendData => ({
      ...providersOf(d, isThisLab),
      excluded: d.excluded.filter((e) => e.provider === lab),
    }),
  })
  const hiring = useFetch<HiringHistoryData>('/api/hiring/history', {
    key: `lab-hiring:${lab}`,
    transform: (d: HiringHistoryData): HiringHistoryData => ({
      ...providersOf(slimArchive(d), isThisLab),
      reach: [],
    }),
  })
  const incidents = useFetch('/api/incidents', {
    key: `lab-incidents:${lab}`,
    transform: (d: IncidentsData): LabIncidents => {
      const rows = d.incidents.filter((i) => i.provider === lab)
      return {
        ...providersOf(d, isThisLab),
        incidents: rows.slice(0, INCIDENTS_SHOWN),
        incident_count: rows.length,
      }
    },
  })
  const releases = useFetch<ReleasesData>('/api/releases', {
    key: `lab-releases:${lab}`,
    transform: (d: ReleasesData): ReleasesData => ({
      ...d,
      rows: d.rows.filter((r) => r.provider === lab),
    }),
  })
  // Narrowed to the lab on the server (the any-cited-row predicate of alertLabs), so
  // `total` is the lab's whole history. The alert tier only: a week of single
  // hiring-board changes would fill the list.
  const alerts = useFetch<AlertsData>('/api/alerts', {
    key: `lab-alerts:${lab}`,
    query: { tier: 'alert', limit: LAB_ALERTS, lab },
    transform: (d: AlertsData): AlertsData => ({ ...d, rows: slimAlerts(d.rows) }),
  })
  // The minor changes read as one line: how many, and the newest.
  const minor = useFetch('/api/alerts', {
    key: `lab-minor:${lab}`,
    query: { tier: 'info', limit: 1, lab },
    transform: ({ total, rows: [newest] }: AlertsData) => ({
      total,
      newest: newest
        ? { id: newest.id, headline: newest.headline, created_at: newest.created_at }
        : null,
    }),
  })
  const adoption = useFetch<AdoptionData>('/api/adoption', {
    key: `lab-adoption:${lab}`,
    transform: (d: AdoptionData): AdoptionData => ({
      ...d,
      // The any-vendor line is the comparison the chart draws the lab against.
      ramp: d.ramp && {
        ...d.ramp,
        series: d.ramp.series.filter((s) => s.key === 'overall' || s.lab === lab),
      },
      downloads: d.downloads.filter((x) => x.lab === lab),
      agent_prs: d.agent_prs.filter((x) => x.lab === lab),
      agent_traffic: d.agent_traffic && {
        ...d.agent_traffic,
        series: d.agent_traffic.series.filter((s) => s.lab === lab),
      },
    }),
  })
  const limits = useFetch<LimitsData>('/api/limits', {
    key: `lab-limits:${lab}`,
    transform: (d: LimitsData): LimitsData => ({
      ...d,
      pages: d.pages.filter((p) => p.lab === lab),
    }),
  })
  const pay = useFetch<PayData>('/api/pay', {
    key: `lab-pay:${lab}`,
    transform: (d: PayData): PayData => ({ ...d, boards: d.boards.filter((b) => b.lab === lab) }),
  })
  const power = useFetch<DataCentersData>('/api/datacenters', {
    key: `lab-power:${lab}`,
    transform: (d: DataCentersData): DataCentersData => ({
      ...d,
      labs: d.labs.filter((l) => l.lab === lab),
      // Every tracked site (~13 KB); only /power's site table reads it.
      site_list: [],
    }),
  })
  const exposure = useFetch<ExposureData>('/api/exposure', {
    key: `lab-exposure:${lab}`,
    transform: (d: ExposureData): ExposureData => ({
      ...d,
      series: d.series.filter((s) => s.group === lab),
      gaps: d.gaps.filter((g) => g.group === lab),
    }),
  })
  const theses = useFetch<ThesesData>('/api/theses', {
    key: `lab-theses:${lab}`,
    // Only a thesis about this lab: the comparison sets name every lab, so a
    // "compared in" line said nothing about this one.
    transform: (d: ThesesData): ThesesData => ({
      ...d,
      theses: d.theses.filter((t: ThesisView) => t.company === lab),
    }),
  })
  // These take `?lab=`, so the server narrows them.
  const truth = useFetch<GroundTruthData>('/api/ground-truth', {
    key: `lab-truth:${lab}`,
    query: { lab },
  })
  // The lab's funding rounds as the press reported them; the series and headlines are /revenue's.
  const reported = useFetch('/api/reported', {
    key: `lab-reported:${lab}`,
    transform: (d: ReportedData) => ({
      as_of: d.as_of,
      computed_at: d.computed_at,
      rounds: d.rounds.filter((r) => r.lab === lab),
    }),
  })
  const listed = useFetch<ListedData>('/api/listed', { key: `lab-listed:${lab}`, query: { lab } })
  const probes = useFetch<ProbesData>('/api/probes', { key: `lab-probes:${lab}`, query: { lab } })
  const disclosures = useFetch('/api/disclosures', {
    key: `lab-disclosures:${lab}`,
    query: { lab },
    // The summary row only; the entries are on /disclosures.
    transform: ({
      entries: _entries,
      ...rest
    }: DisclosuresData): Omit<DisclosuresData, 'entries'> => rest,
  })
  const capability = useFetch<CapabilityData>('/api/capability', {
    key: `lab-capability:${lab}`,
    query: { lab },
  })
  const tokens = useFetch<TokenClaimsData>('/api/token-claims', {
    key: `lab-tokens:${lab}`,
    query: { lab },
  })
  const listedHiring = useFetch('/api/hiring/listed', {
    key: `lab-listed-hiring:${lab}`,
    query: { lab },
    transform: (d: ListedHiringData): NonNullable<ListedPanelInputs['listedHiring']> => ({
      boards: d.boards.map((b) => ({ ...b, weeks: b.weeks.slice(-1), datacenter_roles: [] })),
      cut: d.cut,
      rule: d.rule,
    }),
  })
  const calls = useFetch('/api/call-guidance', {
    key: `lab-calls:${lab}`,
    query: { lab },
    transform: (d: CallGuidanceData) => callsInput(d),
  })

  const all = {
    prices,
    revenue,
    rankings,
    spend,
    hiring,
    incidents,
    releases,
    alerts,
    minor,
    adoption,
    limits,
    pay,
    power,
    exposure,
    theses,
    truth,
    reported,
    listed,
    probes,
    disclosures,
    capability,
    tokens,
    listedHiring,
    calls,
  }

  const summary = computed(() =>
    summarizeLab(lab, {
      prices: prices.data.value,
      revenue: revenue.data.value,
      rankings: rankings.data.value,
      spend: spend.data.value,
      hiring: hiring.data.value,
      incidents: incidents.data.value,
      alerts: alerts.data.value?.rows ?? [],
    }),
  )

  // The sheet's figures, built from the same payloads. The page reads them too, for each
  // section's headline, so the two print one number.
  const sheet = computed(() =>
    buildTearSheet(
      lab,
      {
        prices: prices.data.value,
        revenue: revenue.data.value,
        rankings: rankings.data.value,
        hiring: hiring.data.value,
        incidents: incidents.data.value,
        alerts: alerts.data.value?.rows ?? [],
        exposure: exposure.data.value,
        theses: theses.data.value,
        truth: truth.data.value ? truthInput(truth.data.value) : null,
        rounds: reported.data.value?.rounds ?? null,
        listed: listed.data.value,
        adoption: adoption.data.value,
        pay: pay.data.value,
        limits: limits.data.value,
        datacenters: power.data.value,
        releases: releases.data.value ? releasesInput(releases.data.value, lab) : null,
        spend: spend.data.value,
        probes: probes.data.value,
        disclosures: disclosures.data.value,
        capability: capability.data.value,
        tokens: tokens.data.value,
        listedHiring: listedHiring.data.value,
        calls: calls.data.value,
        siteUrl,
      },
      stamps.style.value,
    ),
  )

  // What the sheet drops and names in its one "Not covered" line (tear-sheet-fold.ts).
  const fold = computed(() => foldSheet(sheet.value))

  const failed = computed(() => anyFailed(Object.values(all)))

  await Promise.all(Object.values(all))

  return { lab, display: LAB_DISPLAY[lab], siteUrl, ...all, summary, sheet, fold, failed }
}

export type LabData = Awaited<ReturnType<typeof useLabData>>
