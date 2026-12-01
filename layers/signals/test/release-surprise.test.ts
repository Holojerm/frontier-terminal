import { describe, expect, it } from 'vitest'

import {
  guidanceRevisions,
  MIN_PRIOR,
  reactionSession,
  releaseSurprises,
  type GuidedFigure,
  type ReleaseDay,
  type SettledGuidance,
} from '../server/signals/release-surprise'

/** Calendar quarters from Q1 2024: each one's end, its release five weeks on and its 10-Q a week after that. */
const quarter = (i: number) => {
  const year = 2024 + Math.floor(i / 4)
  const q = i % 4
  const end = [`${year}-03-31`, `${year}-06-30`, `${year}-09-30`, `${year}-12-31`][q]!
  const start = [`${year}-01-01`, `${year}-04-01`, `${year}-07-01`, `${year}-10-01`][q]!
  const next = q === 3 ? `${year + 1}-02` : ['05', '08', '11'][q]!.replace(/^/, `${year}-`)
  return { start, end, release: `${next}-05`, filed: `${next}-12` }
}

/** Guidance for quarter i given at quarter i - 1's release, settled by quarter i's 10-Q. */
const settled = (ticker: string, i: number, error: number): SettledGuidance => ({
  guidance_id: `${ticker}-${i}`,
  ticker,
  error_share: error,
  filed: quarter(i).filed,
  guided: i > 0 ? quarter(i - 1).release : '2023-11-05',
  period_start: quarter(i).start,
  period_end: quarter(i).end,
})

const releasesOf = (ticker: string, n: number): ReleaseDay[] =>
  Array.from({ length: n }, (_, i) => ({ ticker, date: quarter(i).release }))

describe('guidance surprises at the release', () => {
  // A company that always beats by 3%, then by 5%, then by 1%.
  const errors = [0.03, 0.03, 0.03, 0.03, 0.05, 0.01]
  const rows = errors.map((e, i) => settled('NVDA', i, e))

  it('dates each event at the earnings 8-K, not the 10-Q that printed the figure', () => {
    const events = releaseSurprises(rows, releasesOf('NVDA', 6))
    expect(events.map((e) => e.date)).toEqual([quarter(4).release, quarter(5).release])
    expect(events.every((e) => e.ticker === 'NVDA')).toBe(true)
  })

  it('takes the company’s usual error out, so a smaller beat than usual is a miss', () => {
    const [bigger, smaller] = releaseSurprises(rows, releasesOf('NVDA', 6))
    expect(bigger!.value).toBeCloseTo(0.02)
    // 1% against a median of 3% over the five before it.
    expect(smaller!.value).toBeCloseTo(-0.02)
  })

  it('gives no event until a company has enough earlier errors', () => {
    expect(releaseSurprises(rows.slice(0, MIN_PRIOR), releasesOf('NVDA', 6))).toEqual([])
    expect(releaseSurprises(rows.slice(0, MIN_PRIOR + 1), releasesOf('NVDA', 6))).toHaveLength(1)
  })

  it('drops a figure with no release between its period’s end and its filing', () => {
    // Quarter 4's release is missing: its guidance gives no event and no usual error.
    const releases = releasesOf('NVDA', 6).filter((r) => r.date !== quarter(4).release)
    expect(releaseSurprises(rows, releases).map((e) => e.date)).toEqual([quarter(5).release])
    // A release after the filing is some other quarter's.
    const early = rows.map((r) => (r.guidance_id === 'NVDA-4' ? { ...r, filed: '2025-05-01' } : r))
    expect(releaseSurprises(early, releasesOf('NVDA', 6)).map((e) => e.date)).toEqual([
      quarter(5).release,
    ])
  })

  it('uses the newest guidance before the release, for the quarter over the year', () => {
    const year: SettledGuidance = {
      ...settled('NVDA', 5, 0.2),
      guidance_id: 'NVDA-fy',
      period_start: '2025-01-01',
      period_end: quarter(5).end,
    }
    const stale: SettledGuidance = {
      ...settled('NVDA', 5, -0.3),
      guidance_id: 'NVDA-5-old',
      guided: quarter(3).release,
    }
    // Given with the results themselves: a forecast of nothing.
    const late: SettledGuidance = {
      ...settled('NVDA', 5, 0.4),
      guidance_id: 'NVDA-5-late',
      guided: quarter(5).release,
    }
    const events = releaseSurprises([...rows, year, stale, late], releasesOf('NVDA', 6))
    expect(events.at(-1)!.value).toBeCloseTo(-0.02)
  })

  it('settles a restated figure once, at its first filing', () => {
    const restated = { ...rows[4]!, filed: '2026-05-12', error_share: 0.5 }
    const events = releaseSurprises([...rows, restated], releasesOf('NVDA', 6))
    expect(events[0]!.value).toBeCloseTo(0.02)
  })

  it('keeps each company’s usual error its own, and orders events by day', () => {
    const amd = [0, 0, 0, 0, 0.01].map((e, i) => settled('AMD', i, e))
    const events = releaseSurprises(
      [...rows, ...amd],
      [...releasesOf('NVDA', 6), ...releasesOf('AMD', 5)],
    )
    expect(events.map((e) => [e.date, e.ticker])).toEqual([
      [quarter(4).release, 'AMD'],
      [quarter(4).release, 'NVDA'],
      [quarter(5).release, 'NVDA'],
    ])
    expect(events[0]!.value).toBeCloseTo(0.01)
  })
})

describe('the session that first trades a release', () => {
  it('is the Eastern date before the close, and the day after from the close on', () => {
    // 16:05 Eastern in July (daylight time): after the close.
    expect(reactionSession('2018-07-25T20:05:40.000Z')).toBe('2018-07-26')
    // 16:06 Eastern in January (standard time).
    expect(reactionSession('2018-01-31T21:06:11.000Z')).toBe('2018-02-01')
    // 07:00 Eastern, before the open, and 15:59, the last minute of the session.
    expect(reactionSession('2026-11-05T12:00:00.000Z')).toBe('2026-11-05')
    expect(reactionSession('2026-11-05T20:59:59.000Z')).toBe('2026-11-05')
    expect(reactionSession('2026-11-05T21:00:00.000Z')).toBe('2026-11-06')
    // Early on a UTC day is still the evening before in New York.
    expect(reactionSession('2026-07-10T01:30:00.000Z')).toBe('2026-07-10')
  })

  it('dates a timed surprise to it, and leaves out a release with no time on record', () => {
    const errors = [0.03, 0.03, 0.03, 0.03, 0.05, 0.01]
    const rows = errors.map((e, i) => settled('NVDA', i, e))
    const releases = releasesOf('NVDA', 6).map((r, i) => ({
      ...r,
      // Quarter 4 after the close; quarter 5 has no time.
      accepted: i === 4 ? `${r.date}T20:05:00.000Z` : null,
    }))
    const timed = releaseSurprises(rows, releases, true)
    expect(timed.map((e) => e.date)).toEqual(['2025-05-06'])
    expect(timed[0]!.value).toBeCloseTo(0.02)
    // Untimed, both releases are events on their filing days.
    expect(releaseSurprises(rows, releases).map((e) => e.date)).toEqual([
      quarter(4).release,
      quarter(5).release,
    ])
  })
})

describe('guidance revisions', () => {
  const year = { period_start: '2025-01-01', period_end: '2025-12-31' }
  const figure = (over: Partial<GuidedFigure>): GuidedFigure => ({
    ticker: 'DELL',
    guided: '2025-02-05',
    ...year,
    low: 100,
    high: 110,
    unit: 'USD',
    bound: 'range',
    ...over,
  })
  // Calls on the release day, each release accepted at 16:05 Eastern.
  const calls = ['2025-02-05', '2025-05-05', '2025-08-05', '2025-11-05']
  const releases: ReleaseDay[] = calls.map((date) => ({
    ticker: 'DELL',
    date,
    accepted: `${date}T${date >= '2025-03-09' && date < '2025-11-02' ? '20' : '21'}:05:00.000Z`,
  }))

  it('is the guided midpoint against the call before’s, on the session that trades it', () => {
    const events = guidanceRevisions(
      [
        figure({}),
        figure({ guided: calls[1]!, low: 105, high: 115.5 }),
        // Reaffirmed: no event.
        figure({ guided: calls[2]!, low: 105, high: 115.5 }),
        figure({ guided: calls[3]!, low: 100, high: 98.45 }),
      ],
      releases,
    )
    expect(events.map((e) => [e.date, e.ticker])).toEqual([
      ['2025-05-06', 'DELL'],
      ['2025-11-06', 'DELL'],
    ])
    expect(events[0]!.value).toBeCloseTo(0.05)
    expect(events[1]!.value).toBeCloseTo(-0.1)
  })

  it('compares like with like: the same period and unit, a range or an about', () => {
    const events = guidanceRevisions(
      [
        figure({}),
        // Another period, another unit and a floor: none is a revision of the first.
        figure({
          guided: calls[1]!,
          period_start: '2026-01-01',
          period_end: '2026-12-31',
          low: 200,
          high: 200,
        }),
        figure({ guided: calls[1]!, unit: 'growth_yoy', low: 8, high: 10 }),
        figure({ guided: calls[1]!, bound: 'at_least', low: 120, high: 120 }),
        // A midpoint that triples isn't the same measure.
        figure({ guided: calls[2]!, low: 300, high: 330 }),
      ],
      releases,
    )
    expect(events).toEqual([])
    // A percentage moves in points.
    const growth = guidanceRevisions(
      [
        figure({ unit: 'growth_yoy', low: 8, high: 10 }),
        figure({ guided: calls[1]!, unit: 'growth_yoy', low: 10, high: 12 }),
      ],
      releases,
    )
    expect(growth[0]!.value).toBeCloseTo(0.02)
  })

  it('takes the year over a quarter when one call revises both, and a range over an about', () => {
    const quarterly = { period_start: '2025-10-01', period_end: '2025-12-31' }
    const events = guidanceRevisions(
      [
        figure({ guided: calls[1]! }),
        figure({ guided: calls[1]!, ...quarterly, low: 20, high: 20 }),
        figure({ guided: calls[2]!, low: 110, high: 121 }),
        figure({ guided: calls[2]!, bound: 'about', low: 500, high: 500 }),
        figure({ guided: calls[2]!, ...quarterly, low: 18, high: 18 }),
      ],
      releases,
    )
    expect(events).toHaveLength(1)
    expect(events[0]!.value).toBeCloseTo(0.1)
  })

  it('needs the earnings filing the call went with, that day or the evening before', () => {
    const rows = [figure({}), figure({ guided: '2025-05-06', low: 105, high: 115.5 })]
    // The call the morning after the release: the release's own session.
    expect(guidanceRevisions(rows, releases).map((e) => e.date)).toEqual(['2025-05-06'])
    // No filing near the call, or one with no time: no event.
    expect(guidanceRevisions(rows, releases.slice(0, 1))).toEqual([])
    expect(
      guidanceRevisions(
        rows,
        releases.map((r) => ({ ...r, accepted: null })),
      ),
    ).toEqual([])
  })
})
