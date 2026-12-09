// The probes' speed in one form wherever it prints (/incidents, the lab page, the tear sheet,
// compare): working hours against night as a signed percentage, and the two speeds in tok/s.

import { grouped, pctLabel } from '../../../core/shared/utils/terminal-format'
import type { ProbeWindowView } from '../types/probes'

/** A ratio of 0.8 reads as −20.0%: slower in working hours. Null without both speeds. */
export const peakSpeedChange = (ratio: number | null): string | null =>
  ratio === null ? null : pctLabel((ratio - 1) * 100)

/** 'Working hours −1.1% vs night: 100 vs 101 tok/s.' Null without both speeds. */
export function probeSpeedLine(
  w: Pick<ProbeWindowView, 'peak_tps' | 'offpeak_tps' | 'peak_to_offpeak'>,
): string | null {
  const change = peakSpeedChange(w.peak_to_offpeak)
  if (change === null || w.peak_tps === null || w.offpeak_tps === null) return null
  return `Working hours ${change} vs night: ${grouped(w.peak_tps, 0)} vs ${grouped(w.offpeak_tps, 0)} tok/s.`
}
