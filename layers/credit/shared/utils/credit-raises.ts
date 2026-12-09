// The kinds of capital raise the credit layer reads from 8-Ks and prospectus supplements
// (layers/credit/server/parse/raises.ts), and how a raise's size reads in a sentence.
// Relative imports: bun scripts and the parsers load this outside Nuxt.

import { compactUsd } from '../../../core/shared/utils/terminal-format'

export const RAISE_INSTRUMENTS = [
  'convertible-notes',
  'mandatory-convertible',
  'preferred',
  'common-stock',
  'private-placement',
  'atm-program',
  'loan',
] as const

export type RaiseInstrument = (typeof RAISE_INSTRUMENTS)[number]

/** The kind inside a sentence: “Oracle’s first mandatory convertible preferred since 2024”. */
export const RAISE_INSTRUMENT_NAME: Readonly<Record<RaiseInstrument, string>> = {
  'convertible-notes': 'convertible notes',
  'mandatory-convertible': 'mandatory convertible preferred',
  preferred: 'preferred stock',
  'common-stock': 'share offering',
  'private-placement': 'private share sale',
  'atm-program': 'at-the-market program',
  loan: 'loan',
}

/** The kind as a column value. */
export const RAISE_INSTRUMENT_LABELS: Readonly<Record<RaiseInstrument, string>> = {
  'convertible-notes': 'Convertible notes',
  'mandatory-convertible': 'Mandatory convertible',
  preferred: 'Preferred',
  'common-stock': 'Shares',
  'private-placement': 'Private placement',
  'atm-program': 'At-the-market program',
  loan: 'Loan',
}

const SYMBOL: Readonly<Record<string, string>> = { USD: '$', EUR: '€', GBP: '£' }

/** "$3B", "€2B", "CHF 225M": a raise's size, or '' where it has none (a program sized in shares). */
export function raiseAmountText(r: { amount: number | null; currency: string }): string {
  if (r.amount === null) return ''
  const usd = compactUsd(r.amount)
  if (r.currency === 'USD') return usd
  const sym = SYMBOL[r.currency]
  return sym ? usd.replace('$', sym) : `${r.currency} ${usd.slice(1)}`
}
