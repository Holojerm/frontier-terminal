// What makes the /signals record tamper-evident: waves.lock.json pins each wave's cells by
// hash with the commit that registered it, and series.lock.json lists every series id ever
// registered with the day it was retired. Both are only appended to, and
// layers/signals/test/signals-lock.test.ts fails on any other change, so editing a
// registered cell, deleting a wave or a series, or reviving a retired one shows up as a
// failed build and an edited lock line in the history.

import type { SignalDef } from './registry'
import type { SignalWave } from './waves'

export interface WaveLock {
  id: string
  registered: string
  /** The pull request and squash commit that registered the wave; null until it merges. */
  pr: number | null
  commit: string | null
  hash: string
}

/**
 * What a wave committed to: its id, day and cells. Its label, note, doc and superseded_by
 * describe it and may be written later; they never change what it predicted.
 */
export const committedWave = (w: SignalWave) => ({
  id: w.id,
  registered: w.registered,
  hypotheses: w.hypotheses.map((h) => ({
    series: h.series,
    tickers: [...h.tickers],
    direction: h.direction,
    horizons: [...h.horizons],
  })),
})

export const waveHash = (w: SignalWave) => contentHash(committedWave(w))

/** Every way `waves` departs from the lock, as a sentence; empty when it matches. */
export function waveLockProblems(
  waves: readonly SignalWave[],
  lock: readonly WaveLock[],
): string[] {
  const problems: string[] = []
  const ids = lock.map((l) => l.id)
  if (new Set(ids).size !== ids.length) problems.push('waves.lock.json lists a wave twice')
  for (const [i, l] of lock.entries()) {
    const wave = waves.find((w) => w.id === l.id)
    if (!wave) {
      problems.push(`${l.id} was removed after it was registered`)
      continue
    }
    if (waveHash(wave) !== l.hash) problems.push(`${l.id} changed after it was registered`)
    if (wave.registered !== l.registered) problems.push(`${l.id} changed its registration day`)
    // The newest wave's commit is known only once it merges; the next wave's change records it.
    if (i < lock.length - 1 && (!l.commit || !/^[0-9a-f]{40}$/.test(l.commit) || !l.pr)) {
      problems.push(`${l.id} needs the pull request and commit that registered it`)
    }
  }
  for (const w of waves) {
    if (ids.includes(w.id)) continue
    const line: WaveLock = {
      id: w.id,
      registered: w.registered,
      pr: null,
      commit: null,
      hash: waveHash(w),
    }
    problems.push(`${w.id} is new: append ${JSON.stringify(line)} to waves.lock.json`)
  }
  return problems
}

/** Every series id ever registered, with the day it was retired (null while current). */
export type SeriesLock = Readonly<Record<string, string | null>>

export function seriesLockProblems(signals: readonly SignalDef[], lock: SeriesLock): string[] {
  const problems: string[] = []
  for (const [id, retired] of Object.entries(lock)) {
    const def = signals.find((s) => s.id === id)
    if (!def) {
      problems.push(`${id} was removed: retire it instead (registry.ts › retired)`)
      continue
    }
    const now = def.retired?.date ?? null
    if (retired === now) continue
    problems.push(
      retired === null
        ? `${id} was retired: set its line in series.lock.json to "${now}"`
        : `${id} was retired on ${retired} and can’t be revived or re-dated`,
    )
  }
  for (const s of signals) {
    if (!(s.id in lock)) {
      problems.push(`${s.id} is new: add "${s.id}": ${JSON.stringify(s.retired?.date ?? null)}`)
    }
  }
  return problems
}
