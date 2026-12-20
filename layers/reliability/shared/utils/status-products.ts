// Products a lab's status page files incidents under by name, counted as rows
// of their own beside the lab's total: the always-on agents, which no lab
// publishes usage or uptime for. A row is "incidents filed under this
// component", and most incidents name several.

import type { LabId } from '../../../core/shared/types/common'

export interface StatusProduct {
  key: string
  provider: LabId
  display: string
  /** The vendor's component names this product is filed under. */
  pattern: RegExp
}

export const STATUS_PRODUCTS: readonly StatusProduct[] = [
  // status.openai.com's "Dots" component.
  { key: 'dots', provider: 'openai', display: 'Dots', pattern: /^Dots$/ },
  // status.x.ai's "Grok Bot", and its parts ("Grok Bot: Imagine", "Grok Bot: Bot computer").
  { key: 'grok-bot', provider: 'xai', display: 'Grok Bot', pattern: /^Grok Bot(?:$|: )/ },
]

/** True when the incident is one of `provider`'s and names one of the product's components. */
export function filedUnder(
  product: Pick<StatusProduct, 'provider' | 'pattern'>,
  incident: { provider: string; components: readonly string[] },
): boolean {
  return (
    incident.provider === product.provider &&
    incident.components.some((c) => product.pattern.test(c))
  )
}
