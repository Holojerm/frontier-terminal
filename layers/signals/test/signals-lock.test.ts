import { describe, expect, it } from 'vitest'

import {
  seriesLockProblems,
  waveHash,
  waveLockProblems,
  type SeriesLock,
  type WaveLock,
} from '../server/signals/lock'
import { SIGNALS } from '../server/signals/registry'
import series from '../server/signals/series.lock.json'
import { SIGNAL_WAVES, type SignalWave } from '../server/signals/waves'
import waves from '../server/signals/waves.lock.json'

// The record on /signals can't be edited quietly: a registered wave's cells, a wave, a
// series or a retirement changes only by editing a lock line, which shows in the diff.

const LOCK = waves as WaveLock[]
const SERIES = series as SeriesLock

describe('the wave lock', () => {
  it('matches every registered wave', () => {
    expect(waveLockProblems(SIGNAL_WAVES, LOCK)).toEqual([])
  })

  it('records the commit and pull request of every wave but the newest', () => {
    for (const l of LOCK.slice(0, -1)) {
      expect(l.commit, l.id).toMatch(/^[0-9a-f]{40}$/)
      expect(l.pr, l.id).toBeGreaterThan(0)
    }
  })

  const wave1 = SIGNAL_WAVES.find((w) => w.id === 'wave-1')!

  it('fails when a registered cell is changed', () => {
    const edits: SignalWave[] = [
      { ...wave1, hypotheses: wave1.hypotheses.slice(1) },
      {
        ...wave1,
        hypotheses: wave1.hypotheses.map((h, i) => (i === 0 ? { ...h, direction: 'either' } : h)),
      },
      {
        ...wave1,
        hypotheses: wave1.hypotheses.map((h, i) => (i === 0 ? { ...h, horizons: [20] } : h)),
      },
      { ...wave1, registered: '2026-12-09' },
    ]
    for (const edited of edits) {
      const problems = waveLockProblems(
        SIGNAL_WAVES.map((w) => (w.id === 'wave-1' ? edited : w)),
        LOCK,
      )
      expect(problems.some((p) => p.startsWith('wave-1 changed'))).toBe(true)
    }
  })

  it('fails when a wave is removed', () => {
    expect(
      waveLockProblems(
        SIGNAL_WAVES.filter((w) => w.id !== 'wave-credit'),
        LOCK,
      ),
    ).toEqual(['wave-credit was removed after it was registered'])
  })

  it('lets a wave’s note change, since it never changes a prediction', () => {
    const noted = SIGNAL_WAVES.map((w) => (w.id === 'wave-1' ? { ...w, note: 'Reworded.' } : w))
    expect(waveLockProblems(noted, LOCK)).toEqual([])
  })

  it('passes when a new wave is appended with its lock line, and names the line until it is', () => {
    const next: SignalWave = {
      id: 'wave-next',
      label: 'Next',
      registered: '2027-01-04',
      doc: 'docs/alpha-waves.md',
      note: '',
      hypotheses: [{ series: 'rpo-msft', tickers: ['MSFT'], direction: 'up', horizons: [20] }],
    }
    const appended = [...SIGNAL_WAVES, next]
    const [missing] = waveLockProblems(appended, LOCK)
    expect(missing).toContain(`"hash":"${waveHash(next)}"`)
    // The newest wave's commit is only known once it merges, so the line before it records it.
    const sealed = LOCK.map((l, i) =>
      i === LOCK.length - 1 && !l.commit ? { ...l, pr: 1, commit: 'a'.repeat(40) } : l,
    )
    const line: WaveLock = {
      id: next.id,
      registered: next.registered,
      pr: null,
      commit: null,
      hash: waveHash(next),
    }
    expect(waveLockProblems(appended, [...sealed, line])).toEqual([])
  })
})

describe('the series lock', () => {
  it('lists every series ever registered, with the day each was retired', () => {
    expect(seriesLockProblems(SIGNALS, SERIES)).toEqual([])
  })

  it('fails when a series is removed instead of retired', () => {
    const [problem] = seriesLockProblems(
      SIGNALS.filter((s) => s.id !== 'rpo-msft'),
      SERIES,
    )
    expect(problem).toContain('rpo-msft was removed')
  })

  it('fails when a retired series is revived or re-dated', () => {
    const revived = SIGNALS.map((s) =>
      s.id === 'guidance-surprise-msft' ? { ...s, retired: undefined } : s,
    )
    expect(seriesLockProblems(revived, SERIES)).toEqual([
      'guidance-surprise-msft was retired on 2026-12-01 and can’t be revived or re-dated',
    ])
  })

  it('keeps the 45 series retired on 2026-12-01 and 2026-12-03 in the registry', () => {
    const byDay = (day: string) =>
      Object.entries(SERIES).filter(([id, d]) => d === day && /^guidance-/.test(id)).length
    expect(byDay('2026-12-01')).toBe(41)
    expect(byDay('2026-12-03')).toBe(4)
  })
})
