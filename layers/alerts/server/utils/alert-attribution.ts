// Who a cited change row is about, beyond its stored provider. A company's own
// rows carry provider 'other' (NVIDIA's late 10-Q, SpaceX's 8-K, Marvell's
// supplier passages, an Epoch data center), so the lab filter could not find
// them and the Lab column read "Other". Read off the row's own fields, never the
// headline: the filer's CIK (sources.yaml cik_whitelist, then the verified
// securities table), a supplier row's ticker, an Epoch site's owner and users.
// A company maps to a lab only where it issues the lab's own shares or is its
// parent (terminal-entities.ts › relationship self or parent): SpaceX is xAI's,
// Alphabet is Google's, an investor (Amazon in Anthropic) is not.

import { ENTITY_SECURITIES } from '#layers/companies/server/utils/terminal-entities'
import { LAB_OF_NAME } from '#layers/core/shared/utils/lab-names'
import type { LabId } from '#layers/core/shared/types/common'

export interface ChangeAttribution {
  /** The listed company's ticker, when the row is a company's (a filing, a supplier passage). */
  company: string | null
  /** The labs the row is about. A tracked lab's own row is that lab. */
  labs: LabId[]
}

export interface AttributionMaps {
  tickerOfCik: ReadonlyMap<string, string>
  labsOfTicker: ReadonlyMap<string, readonly LabId[]>
}

/** The maps, from the cik_whitelist block the query context carries (ticker -> CIK). */
export function attributionMaps(whitelist: ReadonlyMap<string, string | null>): AttributionMaps {
  const tickerOfCik = new Map<string, string>()
  for (const [ticker, cik] of whitelist) if (cik) tickerOfCik.set(cik, ticker)
  const labsOfTicker = new Map<string, LabId[]>()
  for (const s of ENTITY_SECURITIES) {
    if (!s.cik || !s.symbol) continue
    if (!tickerOfCik.has(s.cik)) tickerOfCik.set(s.cik, s.symbol)
    if (s.entity_kind !== 'lab' || (s.relationship !== 'self' && s.relationship !== 'parent')) {
      continue
    }
    const lab = s.entity as LabId
    for (const ticker of new Set([s.symbol, tickerOfCik.get(s.cik)!])) {
      const labs = labsOfTicker.get(ticker) ?? []
      if (!labs.includes(lab)) labsOfTicker.set(ticker, [...labs, lab])
    }
  }
  return { tickerOfCik, labsOfTicker }
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

function cikOf(payload: Record<string, unknown>): string | null {
  const ciks = Array.isArray(payload.ciks) ? payload.ciks : []
  return text(payload.whitelist_cik) ?? text(payload.cik) ?? text(ciks[0])
}

// Epoch tags each name with its confidence; only #confident and #likely attribute, as on
// the compute layer's site list (layers/compute/server/power/sites.ts › attributedLabs).
const ATTRIBUTED = /#(confident|likely)\b/

function labsNamedIn(names: string): LabId[] {
  return names
    .split(',')
    .filter((n) => ATTRIBUTED.test(n))
    .map((n) => LAB_OF_NAME[n.replace(/#\S+/g, '').trim().toLowerCase().replace(/\s+/g, '-')])
    .filter((l): l is LabId => Boolean(l))
}

/** Who one change row is about; `payload` is its after_json, or before_json on a removal. */
export function changeAttribution(
  entityType: string,
  provider: string,
  payload: Record<string, unknown> | null,
  maps: AttributionMaps,
): ChangeAttribution {
  const own: LabId[] = provider === 'other' ? [] : [provider as LabId]
  if (!payload) return { company: null, labs: own }
  if (entityType === 'data_center') {
    const named = [
      ...labsNamedIn(text(payload.owner) ?? ''),
      ...labsNamedIn(text(payload.users) ?? ''),
    ]
    return { company: null, labs: [...new Set([...own, ...named])] }
  }
  const cik = cikOf(payload)
  const company =
    text(payload.ticker)?.toUpperCase() ?? (cik ? (maps.tickerOfCik.get(cik) ?? null) : null)
  const labs = company ? (maps.labsOfTicker.get(company) ?? []) : []
  return { company, labs: own.length ? own : [...labs] }
}
