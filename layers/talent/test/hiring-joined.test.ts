import { describe, expect, it } from 'vitest'

import type { ArchivedHiringPoint, ClusterSeries } from '../shared/types/hiring'
import { hiringSince, liveHiringSeries } from '../shared/utils/hiring-joined'
import { replacedBoardInstants } from '../server/utils/terminal-hiring-history'

const cluster = (series: number[], labeled = true): ClusterSeries => ({
  id: 'physical-infrastructure',
  label: 'Physical infrastructure',
  departments: labeled ? [{ department: 'Data Center', then: 0, now: series.at(-1) ?? 0 }] : [],
  series,
  now: series.at(-1) ?? 0,
  then: null,
  then_at: null,
})

const copy = (at: string, total: number, infra: number | null): ArchivedHiringPoint => ({
  at,
  basis: 'archived',
  source_id: 'wayback:era',
  total,
  departments: null,
  clusters:
    infra === null
      ? null
      : [
          {
            id: 'physical-infrastructure',
            label: 'Physical infrastructure',
            open_roles: infra,
            departments: ['Data Center'],
          },
        ],
  source_url: 'https://web.archive.org/web/x',
  fetched_at: '2026-11-01T00:00:00.000Z',
})

const board = {
  dates: ['2026-12-03', '2026-12-04'],
  total: [377, 378],
  clusters: [cluster([91, 92])],
  earlier_board: null,
  archived: [],
}

const moved = {
  ...board,
  earlier_board: {
    source_id: 'xai-greenhouse',
    label: 'xAI Greenhouse jobs (retired board)',
    source_url: null,
    until: '2026-12-03T16:02:01.018Z',
    dates: ['2026-11-30', '2026-12-01'],
    total: [300, 298],
    clusters: [
      { id: 'physical-infrastructure', label: 'Physical infrastructure', series: [149, 149] },
    ],
  },
}

describe('a lab’s own reads across a board change', () => {
  it('is the board in force alone when the lab never moved', () => {
    expect(liveHiringSeries(board)).toEqual({
      dates: board.dates,
      total: board.total,
      cluster: [91, 92],
    })
  })

  it('runs the old board’s days into the new one’s, each with its own counts', () => {
    expect(liveHiringSeries(moved)).toEqual({
      dates: ['2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04'],
      total: [300, 298, 377, 378],
      cluster: [149, 149, 91, 92],
    })
  })

  it('has no cluster count where no department matched, on either board', () => {
    const unlabeled = {
      ...moved,
      clusters: [cluster([0, 0], false)],
      earlier_board: { ...moved.earlier_board, clusters: [] },
    }
    expect(liveHiringSeries(unlabeled).cluster).toEqual([null, null, null, null])
  })
})

describe('a lab’s open roles since its first archived copy', () => {
  const archived = [
    copy('2026-08-10T08:00:00.000Z', 250, null),
    copy('2026-08-17T08:00:00.000Z', 260, 120),
  ]

  it('runs archived copies into the reads, and breaks the line at a board change', () => {
    const s = hiringSince({ ...moved, archived })
    expect(s.live_from).toBe('2026-11-30')
    expect(s.total).toEqual([250, 260, 300, 298, null, 377, 378])
    expect(s.cluster).toEqual([null, 120, 149, 149, null, 91, 92])
    // The break sits between the old board's last day and the new one's first.
    expect(s.x[4]! > '2026-12-01' && s.x[4]! < '2026-12-03').toBe(true)
    expect([...s.x].sort((a, b) => Date.parse(a) - Date.parse(b))).toEqual(s.x)
  })

  it('breaks across a stated gap, and nowhere else', () => {
    const gaps = [
      // Before the first copy: nothing to break.
      { from: '2023-01-01', until: '2026-08-10', reason: 'not founded yet' },
      { from: '2026-08-20', until: '2026-12-03', reason: 'a different listing' },
    ]
    const s = hiringSince({ ...board, archived }, gaps)
    expect(s.total).toEqual([250, 260, null, 377, 378])
    expect(s.live_from).toBe('2026-12-03')
  })

  it('drops an archived copy from inside the live record', () => {
    const late = [...archived, copy('2026-12-03T09:00:00.000Z', 1, null)]
    expect(hiringSince({ ...board, archived: late }).total).toEqual([250, 260, 377, 378])
  })

  it('is the copies alone for a lab never read live', () => {
    const s = hiringSince({ dates: [], total: [], clusters: [], earlier_board: null, archived })
    expect(s).toMatchObject({ total: [250, 260], live_from: null })
  })
})

describe('the days of a board another replaced', () => {
  const until = '2026-12-03T16:02:01.018Z'

  it('runs from its first read to its last', () => {
    const days = replacedBoardInstants('2026-11-29T11:00:00Z', '2026-12-01T01:00:57.999Z', until)
    expect(days.map((d) => d.date)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01'])
    // The last day is read at the last read itself.
    expect(days.at(-1)!.at).toBe('2026-12-01T01:00:57.999Z')
  })

  it('never holds the day the next board took over', () => {
    const sameDay = replacedBoardInstants('2026-12-01T11:00:00Z', '2026-12-03T09:00:00Z', until)
    expect(sameDay.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02'])
    const unknown = replacedBoardInstants('2026-12-01T11:00:00Z', null, until)
    expect(unknown.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02'])
  })
})
