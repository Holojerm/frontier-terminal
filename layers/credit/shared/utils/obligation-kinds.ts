// The kinds of off-balance-sheet obligation the credit layer reads from 10-Qs, 10-Ks and
// 20-Fs (layers/credit/server/parse/obligations.ts), in the order the page shows them.

import type { ObligationKind } from '../types/credit'

export const OBLIGATION_KINDS = [
  'lease-not-commenced',
  'lease-for-others',
  'guarantee',
  'residual-value-guarantee',
  'credit-backstop',
  'vie-exposure',
] as const satisfies readonly ObligationKind[]

/** What each kind is, as a column heading. */
export const OBLIGATION_KIND_LABELS: Readonly<Record<ObligationKind, string>> = {
  'lease-not-commenced': 'Leases not yet started',
  'lease-for-others': 'Leases signed for others',
  guarantee: 'Guarantees',
  'residual-value-guarantee': 'Residual value guarantees',
  'credit-backstop': 'Backstops',
  'vie-exposure': 'Most it could lose in unconsolidated entities',
}

/** The same, inside a sentence: “NVIDIA’s guarantees rose to …”. */
export const OBLIGATION_KIND_PHRASES: Readonly<Record<ObligationKind, string>> = {
  'lease-not-commenced': 'leases signed but not yet started',
  'lease-for-others': 'leases signed to hand on to others',
  guarantee: 'maximum exposure under guarantees',
  'residual-value-guarantee': 'residual value guarantees',
  'credit-backstop': 'backstops of others’ leases and power contracts',
  'vie-exposure': 'maximum loss in entities it doesn’t consolidate',
}
