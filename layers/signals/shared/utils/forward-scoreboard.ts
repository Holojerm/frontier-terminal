// The forward calls' scoreboard: once calls settle, how far each kind of
// method landed from the filed figure, and how often it came closer than the
// company's own past figures. A call counts once per kind however many
// methods of that kind it ran, so a call with three baselines isn't three
// votes.

import type { ForwardCallView } from './signals'

/**
 * What a method rests on. guidance: the company's own guidance as given.
 * guidance_own / guidance_pooled: that guidance moved by the median error of
 * the company's, or every company's, settled guidance. outside: a series from
 * outside the company (Korea's chip exports, a supplier's revenue, Ramp,
 * package downloads). own_history: only the company's own filed figures, held
 * flat or grown at their own rate. control: unrelated data, run on purpose.
 */
export type ForwardFamily =
  | 'guidance'
  | 'guidance_own'
  | 'guidance_pooled'
  | 'outside'
  | 'own_history'
  | 'control'
  | 'other'

export const FORWARD_FAMILY_LABEL: Record<ForwardFamily, string> = {
  guidance: 'The company’s guidance',
  guidance_own: 'Guidance, moved by the company’s usual error',
  guidance_pooled: 'Guidance, moved by every company’s usual error',
  outside: 'A series from outside the company',
  own_history: 'The company’s own past figures (the baseline)',
  control: 'Controls (unrelated data)',
  other: 'Other',
}

const ORDER: readonly ForwardFamily[] = [
  'guidance',
  'guidance_own',
  'guidance_pooled',
  'outside',
  'own_history',
  'control',
  'other',
]

const OUTSIDE = /Korea|TSMC|Hon Hai|Quanta|Wistron|Wiwynn|Ramp|npm downloads|PyPI/
const OWN_HISTORY = /held flat|grown at |grown two quarters|First half/

/** The kind a method is, read off its wording. A wording none of these fit is `other` (forward-scoreboard.test.ts fails on one). */
export function forwardFamily(m: { method: string; control: boolean }): ForwardFamily {
  if (m.control) return 'control'
  if (/^Guidance adjusted by every company/.test(m.method)) return 'guidance_pooled'
  if (/^Guidance adjusted by /.test(m.method)) return 'guidance_own'
  if (/guidance/i.test(m.method)) return 'guidance'
  if (OUTSIDE.test(m.method)) return 'outside'
  if (OWN_HISTORY.test(m.method)) return 'own_history'
  return 'other'
}

/** Settled calls a kind needs before its error is a number. */
export const FORWARD_MIN_CALLS = 5

export interface ForwardScoreRow {
  family: ForwardFamily
  label: string
  /** Settled calls that ran a method of this kind, and calls still open that did. */
  settled: number
  open: number
  /** Median over settled calls of the kind's absolute error in each, in percent. Null under FORWARD_MIN_CALLS. */
  median_abs_error_pct: number | null
  /**
   * Of the settled calls that ran both this kind and the company's own past
   * figures, how many this kind came closer on. Null for own_history itself,
   * and under FORWARD_MIN_CALLS such calls.
   */
  closer_than_own_history: { wins: number; calls: number } | null
}

export interface ForwardScoreboard {
  /** Forecast calls settled and still open. A calibration call is left out: its inputs nearly fix the answer. */
  settled: number
  open: number
  /** Settled calls whose actual fell inside the call's range. */
  in_range: number
  min_calls: number
  rows: ForwardScoreRow[]
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** Per kind, the call's absolute error: the median over its methods of that kind that were scored. */
function callErrors(call: ForwardCallView): Map<ForwardFamily, number> {
  const by = new Map<ForwardFamily, number[]>()
  for (const m of call.methods) {
    if (m.error_pct === null) continue
    const family = forwardFamily(m)
    by.set(family, [...(by.get(family) ?? []), Math.abs(m.error_pct)])
  }
  return new Map([...by].map(([family, errors]) => [family, median(errors)]))
}

export function forwardScoreboard(calls: readonly ForwardCallView[]): ForwardScoreboard {
  const forecasts = calls.filter((c) => c.kind === 'forecast')
  const settled = forecasts.filter((c) => c.actual)
  const open = forecasts.filter((c) => !c.actual)
  const errors = settled.map(callErrors)
  const ran = (c: ForwardCallView, family: ForwardFamily) =>
    c.methods.some((m) => forwardFamily(m) === family)
  const rows = ORDER.flatMap((family): ForwardScoreRow[] => {
    const mine = errors.flatMap((e) => (e.has(family) ? [e.get(family)!] : []))
    const openCalls = open.filter((c) => ran(c, family)).length
    if (!mine.length && !openCalls) return []
    const paired = errors.filter((e) => e.has(family) && e.has('own_history'))
    return [
      {
        family,
        label: FORWARD_FAMILY_LABEL[family],
        settled: mine.length,
        open: openCalls,
        median_abs_error_pct: mine.length >= FORWARD_MIN_CALLS ? median(mine) : null,
        closer_than_own_history:
          family === 'own_history' || paired.length < FORWARD_MIN_CALLS
            ? null
            : {
                wins: paired.filter((e) => e.get(family)! < e.get('own_history')!).length,
                calls: paired.length,
              },
      },
    ]
  })
  return {
    settled: settled.length,
    open: open.length,
    in_range: settled.filter((c) => c.actual!.in_range).length,
    min_calls: FORWARD_MIN_CALLS,
    rows,
  }
}
