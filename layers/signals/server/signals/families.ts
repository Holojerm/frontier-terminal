// Each wave as its own family: the registered cells only, so a horizon or a
// ticker nobody predicted can't join after the fact and widen the family. The
// bar divides by every registered cell, with a result or not, so it is set when
// the wave is committed and doesn't loosen while data is thin.

import {
  signalFamilyCellHolds,
  type SignalFamilyCell,
  type SignalFamilyView,
  type SignalSeriesView,
} from '../../shared/utils/signals'
import type { WaveLock } from './lock'
import { SIGNAL_WAVES, type SignalWave } from './waves'
import wavesLock from './waves.lock.json'

export function familyViews(
  series: readonly SignalSeriesView[],
  allTestsP: number | null,
  waves: readonly SignalWave[] = SIGNAL_WAVES,
  lock: readonly WaveLock[] = wavesLock,
): SignalFamilyView[] {
  const byId = new Map(series.map((s) => [s.id, s]))
  return waves.map((wave) => {
    const cells: SignalFamilyCell[] = wave.hypotheses.flatMap((h) =>
      h.tickers.flatMap((ticker) =>
        h.horizons.map((horizon) => ({
          series: h.series,
          ticker,
          horizon,
          direction: h.direction,
          cell:
            byId.get(h.series)?.cells.find((c) => c.ticker === ticker && c.horizon === horizon) ??
            null,
          retired: byId.get(h.series)?.retired?.date ?? null,
        })),
      ),
    )
    const tests = cells.length
    const bar = tests > 0 ? 0.05 / tests : null
    const locked = lock.find((l) => l.id === wave.id)
    const holding = cells.filter((c) => signalFamilyCellHolds(c, bar))
    return {
      id: wave.id,
      label: wave.label,
      registered: wave.registered,
      doc: wave.doc,
      note: wave.note,
      superseded_by: wave.superseded_by ?? null,
      tests,
      results: cells.filter((c) => c.cell?.out.status === 'ok').length,
      bonferroni_p: bar,
      commit: locked?.commit ?? null,
      pr: locked?.pr ?? null,
      holds: holding.length,
      holds_all: holding.filter((c) => signalFamilyCellHolds(c, allTestsP)).length,
      cells,
    }
  })
}
