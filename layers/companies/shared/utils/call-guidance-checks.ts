// Checks behind this layer's number invariants (layers/companies/server/invariants.ts):
// pure functions over the served payload, one line per row that breaks the rule.

import { callGuided, callValue, callWhat } from './call-guidance'
import type { CallStatement } from './call-guidance'

type GuidedFigure = Pick<
  CallStatement,
  'ticker' | 'call_date' | 'metric' | 'segment' | 'bound' | 'low' | 'high' | 'unit'
>

type CallLine = GuidedFigure & Pick<CallStatement, 'basis' | 'period'>

/**
 * Calls that give one line of one period two different figures. A raise read as "from a
 * range of $26B to $30B to a new range of $23.5B to $25B" left the replaced range scored
 * beside the new one; the same happens when a slide's cell and a sentence disagree.
 */
export function disagreeingGuidance(statements: readonly CallLine[]): string[] {
  const byLine = new Map<string, CallLine[]>()
  for (const s of statements) {
    const key = [s.ticker, s.call_date, s.metric, s.segment, s.basis, s.unit, s.period].join('|')
    byLine.set(key, [...(byLine.get(key) ?? []), s])
  }
  const out: string[] = []
  for (const group of byLine.values()) {
    const figures = [...new Set(group.map((s) => callGuided(s)))]
    if (figures.length < 2) continue
    const s = group[0]!
    out.push(`${s.ticker} ${s.call_date} ${callWhat(s)}, ${s.period}: ${figures.join(' and ')}`)
  }
  return out
}

// The words the call reader takes as a floor (layers/companies/server/calls/extract.ts ›
// boundBefore), then the figure.
const FLOOR_WORDS =
  /(?:at least|no less than|more than|greater than|in excess of|exceed(?:s|ing)?|north of)\s+(?:approximately\s+|about\s+)?(\$\s?)?(\d[\d,]*(?:\.\d+)?)\s?(billion|million|bn|mm|[BM]\b|%|percent)?/gi

const SCALE: Record<string, number> = {
  billion: 1e9,
  bn: 1e9,
  b: 1e9,
  million: 1e6,
  mm: 1e6,
  m: 1e6,
}

/** The figures a quote states as a floor, in the statement's unit; none where the units differ. */
function floorsIn(quote: string, unit: CallStatement['unit']): number[] {
  const out: number[] = []
  for (const m of quote.matchAll(FLOOR_WORDS)) {
    const n = Number(m[2]!.replaceAll(',', ''))
    const word = (m[3] ?? '').toLowerCase()
    const percent = word === '%' || word === 'percent'
    if (unit === 'USD') {
      if (!percent && (m[1] || SCALE[word])) out.push(n * (SCALE[word] ?? 1))
    } else if (percent) out.push(n)
  }
  return out
}

type BoundedCall = GuidedFigure & Pick<CallStatement, 'quote' | 'state'>

/**
 * "At least" and "at most" guides scored as a point: a floor the filed figure cleared marked
 * above, a ceiling it stayed under marked below, or a quote whose floor ("at least $33B")
 * was stored without its bound and so scored within a tolerance of the figure.
 */
export function pointScoredBounds(statements: readonly BoundedCall[]): string[] {
  const out: string[] = []
  for (const s of statements) {
    const where = `${s.ticker} ${s.call_date} ${callWhat(s)}`
    if (s.bound === 'at_least' && s.state === 'above')
      out.push(`${where}: "${callGuided(s)}" scored above`)
    else if (s.bound === 'at_most' && s.state === 'below')
      out.push(`${where}: "${callGuided(s)}" scored below`)
    else if (
      s.bound !== 'at_least' &&
      s.low === s.high &&
      floorsIn(s.quote, s.unit).some((n) => Math.abs(n - s.low) <= Math.abs(s.low) * 1e-6)
    )
      out.push(`${where}: the quote states ${callGuided(s)} as a floor, stored as ${s.bound}`)
  }
  return out
}

/** Guided ranges that run backwards, or print the same figure at both ends. */
export function unreadableGuidanceRanges(statements: readonly GuidedFigure[]): string[] {
  const out: string[] = []
  for (const s of statements) {
    if (s.low === s.high) continue
    const where = `${s.ticker} ${s.call_date} ${callWhat(s)}`
    if (s.low > s.high) out.push(`${where}: low ${s.low} above high ${s.high}`)
    else if (callValue(s.low, s.unit, true) === callValue(s.high, s.unit, true))
      out.push(`${where}: prints "${callGuided(s)}"`)
  }
  return out
}
