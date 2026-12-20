// Checks behind this layer's number invariants (layers/reliability/server/invariants.ts):
// pure functions over the served payload, one line per row that breaks the rule.

import type { IncidentsData } from '../types/incidents'
import { STATUS_PRODUCTS, filedUnder } from './status-products'

type Counted = Pick<IncidentsData, 'window_days' | 'history_days'> & {
  providers: readonly Pick<
    IncidentsData['providers'][number],
    'provider' | 'feed' | 'reason' | 'window_to' | 'last_window' | 'prior_window'
  >[]
  products: readonly Pick<
    IncidentsData['products'][number],
    'key' | 'provider' | 'window_to' | 'last_window' | 'prior_window'
  >[]
  incidents: readonly Pick<
    IncidentsData['incidents'][number],
    'provider' | 'started_at' | 'components'
  >[]
}

const DAY_MS = 86_400_000

/**
 * Incident counts that aren't a count of the listed incidents, and labs whose missing feed
 * could read as a zero. The home card and each lab's line print `last_window` for a lab whose
 * feed is read and a stated gap for the rest, so a lab with no feed must say why and list
 * nothing, and a read feed's two windows must match the incidents the payload lists.
 */
export function miscountedIncidents(d: Counted): string[] {
  const out: string[] = []
  const window = d.window_days * DAY_MS
  // The list reaches back history_days: both windows are in it only when that covers them.
  const recountable = d.history_days >= 2 * d.window_days
  for (const p of d.providers) {
    const mine = d.incidents.filter((i) => i.provider === p.provider)
    if (p.feed !== 'ok') {
      if (!p.reason && p.feed === 'no_public_feed') out.push(`${p.provider}: no feed, no reason`)
      if (mine.length || p.last_window !== 0 || p.prior_window !== 0) {
        out.push(
          `${p.provider}: feed ${p.feed}, yet counts ${p.last_window} and ${p.prior_window} with ${mine.length} listed`,
        )
      }
      continue
    }
    if (p.window_to === null) {
      out.push(`${p.provider}: a read feed with no window to count back from`)
      continue
    }
    if (!recountable) continue
    const to = Date.parse(p.window_to)
    const started = mine.map((i) => Date.parse(i.started_at))
    const last = started.filter((t) => t > to - window && t <= to).length
    const prior = started.filter((t) => t > to - 2 * window && t <= to - window).length
    if (last !== p.last_window || prior !== p.prior_window) {
      out.push(
        `${p.provider}: states ${p.last_window} and ${p.prior_window} before, the list holds ${last} and ${prior}`,
      )
    }
  }
  return out
}

/**
 * Product counts that aren't a count of the listed incidents naming the product's
 * components, and a product counted for a lab whose feed is not read.
 */
export function miscountedProducts(d: Counted): string[] {
  const out: string[] = []
  const window = d.window_days * DAY_MS
  const recountable = d.history_days >= 2 * d.window_days
  for (const p of d.products) {
    const product = STATUS_PRODUCTS.find((s) => s.key === p.key)
    if (!product || product.provider !== p.provider) {
      out.push(`${p.key}: not a tracked product of ${p.provider}`)
      continue
    }
    const lab = d.providers.find((l) => l.provider === p.provider)
    if (lab?.feed !== 'ok') {
      if (p.last_window !== 0 || p.prior_window !== 0) {
        out.push(`${p.key}: counts ${p.last_window} and ${p.prior_window} with no feed read`)
      }
      continue
    }
    if (p.window_to !== lab.window_to) {
      out.push(`${p.key}: counts to ${p.window_to}, its lab to ${lab.window_to}`)
      continue
    }
    if (!recountable || p.window_to === null) continue
    const to = Date.parse(p.window_to)
    const started = d.incidents
      .filter((i) => filedUnder(product, i))
      .map((i) => Date.parse(i.started_at))
    const last = started.filter((t) => t > to - window && t <= to).length
    const prior = started.filter((t) => t > to - 2 * window && t <= to - window).length
    if (last !== p.last_window || prior !== p.prior_window) {
      out.push(
        `${p.key}: states ${p.last_window} and ${p.prior_window} before, the list holds ${last} and ${prior}`,
      )
    }
  }
  return out
}
