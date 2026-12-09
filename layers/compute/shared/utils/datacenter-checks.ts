// Checks behind this layer's number invariants (layers/compute/server/invariants.ts):
// pure functions over the served payload, one line per row that breaks the rule.

import type { LabId } from '../../../core/shared/types/common'
import type { DataCentersData } from './compute-views'

type PowerTotals = Pick<DataCentersData, 'sites' | 'total_mw' | 'labs' | 'site_list'>

// Megawatts are sums of Epoch's decimals, so two routes to one total differ in the last bits.
const same = (a: number, b: number) => Math.abs(a - b) < 0.5

/**
 * Sites the lab totals count twice or drop, lab totals that aren't their sites' sum, and a
 * headline that isn't the site list's. A site one lab sets aside for another must be in that
 * other lab's total: Colossus 1 sat in Anthropic's `elsewhere` and in nobody's megawatts.
 */
export function miscountedPowerSites(d: PowerTotals): string[] {
  const out: string[] = []
  const mwOf = new Map(d.site_list.map((s) => [s.name, s.mw]))
  const countedFor = new Map<string, LabId[]>()
  for (const l of d.labs) {
    for (const name of l.names) countedFor.set(name, [...(countedFor.get(name) ?? []), l.lab])
  }
  for (const [name, labs] of countedFor) {
    if (labs.length > 1) out.push(`${name}: counted for ${labs.join(' and ')}`)
    if (!mwOf.has(name))
      out.push(`${name}: counted for ${labs.join(' and ')}, not in the site list`)
  }
  for (const l of d.labs) {
    const sum = l.names.reduce((n, name) => n + (mwOf.get(name) ?? 0), 0)
    if (!same(sum, l.mw) || l.sites !== l.names.length) {
      out.push(
        `${l.lab}: states ${l.mw} MW over ${l.sites} sites, its ${l.names.length} named sites add up to ${sum}`,
      )
    }
    for (const e of l.elsewhere) {
      if (e.labs.some((other) => countedFor.get(e.name)?.includes(other))) continue
      out.push(
        `${e.name} (${e.mw} MW): ${l.lab} leaves it to ${e.labs.join(', ')}, which doesn't count it`,
      )
    }
  }
  const listed = d.site_list.reduce((n, s) => n + s.mw, 0)
  if (!same(listed, d.total_mw) || d.sites !== d.site_list.length) {
    out.push(
      `headline: ${d.total_mw} MW over ${d.sites} sites, the ${d.site_list.length} listed add up to ${listed}`,
    )
  }
  return out
}
