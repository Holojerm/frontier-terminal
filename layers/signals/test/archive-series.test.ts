import { describe, expect, it } from 'vitest'

import {
  archivedGpuPoints,
  hiringWithArchive,
  incidentMonths,
  monthBefore,
} from '../server/signals/archive-series'
import { changesOf, resample } from '../server/signals/harness'
import { signalFamilyCellHolds, type SignalStat } from '../shared/utils/signals'

describe('open roles back through the archived copies', () => {
  const archived = [
    { at: '2026-05-20T10:00:00Z', total: 100 },
    { at: '2026-06-18T10:00:00Z', total: 110 },
    // The month before our first read, and the month of it: both left out.
    { at: '2026-07-15T10:00:00Z', total: 400 },
    { at: '2026-08-19T10:00:00Z', total: 410 },
    // A copy with no roles parsed is no count.
    { at: '2026-04-10T10:00:00Z', total: 0 },
  ]
  const live = [
    { date: '2026-08-25', value: 200 },
    { date: '2026-09-30', value: 220 },
  ]

  it('names the month before a date’s own', () => {
    expect(monthBefore('2026-08-25')).toBe('2026-07-01')
    expect(monthBefore('2026-01-03')).toBe('2025-12-01')
  })

  it('stops the archived copies a whole month before our first read, so no change crosses the join', () => {
    const points = hiringWithArchive(archived, live)
    expect(points.map((p) => p.date)).toEqual([
      '2026-05-20',
      '2026-06-18',
      '2026-08-25',
      '2026-09-30',
    ])
    const changes = changesOf(resample(points, 'month', 'last'), 'level', 'month', 1)
    // May to June on the archive, August to September live, and nothing June to August.
    expect(changes.map((c) => c.period)).toEqual(['2026-06-01', '2026-09-01'])
    expect(changes[0]!.x).toBeCloseTo(Math.log(1.1))
    expect(changes[1]!.x).toBeCloseTo(Math.log(1.1))
  })

  it('is the archived copies alone before any live read, and the live reads alone without copies', () => {
    expect(hiringWithArchive(archived, [])).toHaveLength(4)
    expect(hiringWithArchive([], live)).toEqual(live)
  })
})

describe('incidents a month on the archived status feed', () => {
  it('keeps the months the copies reach in full, a quiet one included', () => {
    const months = ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05']
    const lab = {
      counts: [4, 0, 7, null, 2],
      // March is half out of reach: its 7 would read as a drop from a fuller month.
      covered: [1, 1, 0.5, 0, 0.9995],
      live_from: '2026-09-09',
    }
    expect(incidentMonths(months, lab)).toEqual([
      { date: '2025-01-01', value: 4 },
      { date: '2025-02-01', value: 0 },
      { date: '2025-05-01', value: 2 },
    ])
    expect(incidentMonths(months, undefined)).toEqual([])
  })

  it('stops before the month our own reads began, though the series runs on', () => {
    const points = incidentMonths(['2026-07', '2026-08', '2026-09', '2026-10'], {
      counts: [3, 5, 6, 8],
      covered: [1, 1, 1, 1],
      live_from: '2026-09-09',
    })
    expect(points.map((p) => p.date)).toEqual(['2026-07-01', '2026-08-01'])
  })

  it('differences the counts, so a month with none still gives a change', () => {
    const points = incidentMonths(['2025-01', '2025-02', '2025-03'], {
      counts: [4, 0, 3],
      covered: [1, 1, 1],
      live_from: '2026-09-09',
    })
    expect(changesOf(points, 'share', 'month', 0).map((c) => c.x)).toEqual([-4, 3])
  })
})

describe('one provider’s archived GPU price', () => {
  it('takes the GPU asked for from each copy that priced it', () => {
    const points = [
      { at: '2025-01-05T00:00:00Z', h100: 2.49, b200: null },
      { at: '2025-02-02T00:00:00Z', h100: null, b200: 4.99 },
      { at: '2025-03-02T00:00:00Z', h100: 2.29, b200: 4.99 },
    ]
    expect(archivedGpuPoints(points, 'H100')).toEqual([
      { date: '2025-01-05', value: 2.49 },
      { date: '2025-03-02', value: 2.29 },
    ])
    expect(archivedGpuPoints(points, 'B200').map((p) => p.date)).toEqual([
      '2025-02-02',
      '2025-03-02',
    ])
  })
})

describe('a wave that predicted no sign', () => {
  const ok = (estimate: number, p_value: number): SignalStat => ({
    status: 'ok',
    n: 30,
    estimate,
    t_stat: 3,
    p_value,
  })
  const cell = (direction: 'up' | 'down' | 'either', out: number, inSample: number) => ({
    series: 's',
    ticker: 'MSFT',
    horizon: 20 as const,
    direction,
    cell: { ticker: 'MSFT', horizon: 20 as const, in: ok(inSample, 0.2), out: ok(out, 0.001) },
  })

  it('holds on either sign, and still needs the two samples to agree', () => {
    expect(signalFamilyCellHolds(cell('either', -0.5, -0.3), 0.01)).toBe(true)
    expect(signalFamilyCellHolds(cell('either', 0.5, 0.3), 0.01)).toBe(true)
    expect(signalFamilyCellHolds(cell('either', 0.5, -0.3), 0.01)).toBe(false)
    expect(signalFamilyCellHolds(cell('up', -0.5, -0.3), 0.01)).toBe(false)
    expect(signalFamilyCellHolds(cell('down', -0.5, -0.3), 0.01)).toBe(true)
  })
})
