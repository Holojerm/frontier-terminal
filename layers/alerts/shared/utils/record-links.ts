// Where each part of an alert permalink links: a cited record to its own page, a change's
// entity type to the dataset page that holds it, a severity to the alerts filtered to it,
// and a field value to the filter or record it names. One URL per record, so the "read on"
// links and the cards below them agree. Filters are the query parameters each page already
// reads (/alerts' ?tier=, /incidents' ?lab=, every tabbed page's ?tab=).

import type { AlertSeverity } from '../../../core/shared/utils/terminal-tiers'
import { isLab, LAB_DISPLAY, labPath } from '../../../core/shared/utils/lab-names'
import { sourcePage } from '../../../core/shared/utils/source-link'
import type { ChangeView } from '../types/alerts'
import { AXIS_DISPLAY, AXIS_PATH, ENTITY_AXIS } from './terminal-labs'

export interface RecordLink {
  label: string
  to: string
  /** Off the site (EDGAR): opens in a new tab like every source link. */
  external?: boolean
}

type EntityType = ChangeView['entity_type']

const SEC = 'https://www.sec.gov'
const ACCESSION = /^\d{10}-\d{2}-\d{6}$/

/** EDGAR's index page for one filing: the form and every document, named. */
export function edgarFilingIndex(accession: string, cik: string): string | null {
  if (!ACCESSION.test(accession) || !/^\d{1,10}$/.test(cik) || Number(cik) === 0) return null
  return `${SEC}/Archives/edgar/data/${Number(cik)}/${accession.replaceAll('-', '')}/${accession}-index.htm`
}

/** The filer's CIK, from the EDGAR company JSON a filing row was read from. */
export function filerCik(sourceUrl: string): string | null {
  return sourceUrl.match(/^https:\/\/data\.sec\.gov\/submissions\/CIK(\d{10})\.json$/)?.[1] ?? null
}

/**
 * A filing by accession number: its EDGAR index when the row names the filer, else the
 * filer's EDGAR filing list it was read from. /filings/<accession> holds only filings
 * that report revenue, so an 8-K would land on a 404 there.
 */
export function filingLink(
  accession: string,
  change: Pick<ChangeView, 'source_url'>,
): RecordLink | null {
  if (!ACCESSION.test(accession)) return null
  const cik = filerCik(change.source_url)
  const index = cik ? edgarFilingIndex(accession, cik) : null
  if (index) return { label: 'The filing', to: index, external: true }
  const list = sourcePage(change.source_url)
  return list.startsWith(`${SEC}/`)
    ? { label: 'The filer’s filings', to: list, external: true }
    : null
}

/** Pages that read an entity type in full where its axis page doesn't, by their nav names. */
const ENTITY_PAGE: Partial<Record<EntityType, RecordLink>> = {
  pay_band: { label: 'Posted pay', to: '/hiring?tab=pay' },
  rate_limit: { label: 'Rate limits', to: '/incidents#limits' },
  capability: { label: 'Releases', to: '/releases' },
  data_center: { label: 'Power', to: '/power' },
  token_claim: { label: 'Demand', to: '/rankings' },
  adoption_series: { label: 'Demand', to: '/rankings' },
  supplier_passage: { label: 'Who’s tied to whom', to: '/dependencies' },
  guidance_check: { label: 'Claims vs filings', to: '/ground-truth#guidance' },
  deal_score: { label: 'Claims vs filings', to: '/ground-truth' },
  revenue_score: { label: 'Claims vs filings', to: '/ground-truth' },
}

/** The dataset page that holds an entity type's rows. */
export function entityPage(type: EntityType): RecordLink {
  const axis = ENTITY_AXIS[type]
  return ENTITY_PAGE[type] ?? { label: AXIS_DISPLAY[axis], to: AXIS_PATH[axis] }
}

/** The alerts list narrowed to one severity; minor changes are their own panel there. */
export function severityPath(severity: AlertSeverity): string {
  return severity === 'info' ? '/alerts#minor-changes' : `/alerts?tier=${severity}`
}

/** A lab's department card on /hiring, which lists its open roles by department. */
const hiringCard = (lab: string) => `/hiring?tab=departments#${lab}`

/**
 * A cited row's own record, where one is more specific than its dataset page: the
 * filing on EDGAR, the SKU's price page, the lab's incidents, the lab's hiring board.
 */
export function changeRecordLink(
  change: Pick<ChangeView, 'entity_key' | 'entity_type' | 'provider' | 'source_url'>,
): RecordLink | null {
  const [kind, ...rest] = change.entity_key.split(':')
  switch (change.entity_type) {
    case 'filing':
      return kind === 'filing' && rest.length === 1 ? filingLink(rest[0]!, change) : null
    case 'model':
      return kind === 'model'
        ? { label: 'The model’s prices', to: `/prices/${change.entity_key}` }
        : null
    case 'incident':
      return isLab(change.provider)
        ? {
            label: `All ${LAB_DISPLAY[change.provider]} incidents`,
            to: `/incidents?lab=${change.provider}#incidents`,
          }
        : null
    case 'job':
      return isLab(change.provider)
        ? { label: `${LAB_DISPLAY[change.provider]} hiring`, to: hiringCard(change.provider) }
        : null
    default:
      return null
  }
}

/** A field value that names a record or a filter: the filing, the lab, the department. */
export function fieldLink(
  change: Pick<ChangeView, 'entity_type' | 'provider' | 'source_url'>,
  field: string,
  value: string | null,
): RecordLink | null {
  if (value === null) return null
  if (field === 'accession_no') return filingLink(value, change)
  if (field === 'provider' && isLab(value)) return { label: LAB_DISPLAY[value], to: labPath(value) }
  if (field === 'department' && change.entity_type === 'job' && isLab(change.provider)) {
    return { label: `${LAB_DISPLAY[change.provider]} departments`, to: hiringCard(change.provider) }
  }
  return null
}
