import { describe, expect, it } from 'vitest'

import {
  AGENT_PR_SILENT_DAYS,
  agentPrGap,
  agentPrsThrough,
  agentWeeksCounted,
} from '../shared/utils/agent-pr-gap'

const run = (from: string, values: number[]) =>
  values.map((value, i) => ({
    date: new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
    value,
  }))

describe('agentPrGap', () => {
  const claude = { days: run('2026-12-01', [5, 6, 7, 8, 9, 10, 11, 12]) } // through Dec 8
  const jules = { days: run('2026-11-26', [3, 1, 0, 0, 0, 0, 0]) } // through Dec 2

  it('reads the newest day any agent has', () => {
    expect(agentPrsThrough([jules, claude])).toBe('2026-12-08')
    expect(agentPrsThrough([])).toBeNull()
  })

  it('states a stopped count as not readable instead of its last 0', () => {
    const gap = agentPrGap(jules, agentPrsThrough([claude, jules]))
    expect(gap?.title).toBe('Not readable')
    expect(gap?.reason).toContain('No count since Dec 2, 2026.')
    expect(gap?.reason).toContain('since Nov 27, 2026')
  })

  it('leaves a current count alone, and one a day behind', () => {
    expect(agentPrGap(claude, '2026-12-08')).toBeNull()
    expect(agentPrGap(claude, '2026-12-09')).toBeNull()
    expect(agentPrGap({ days: [] }, '2026-12-08')).toBeNull()
  })

  it('names no last PR when the newest stored day still found some', () => {
    const gap = agentPrGap({ days: run('2026-12-01', [4, 2]) }, '2026-12-08')
    expect(gap?.reason).toBe('No count since Dec 2, 2026.')
  })
})

// A day with no PRs is stored like any other: the run after it asks again for the day the
// live read left out as unchanged. So an agent the search no longer finds keeps a current
// newest day, of 0.
describe('a count that went silent', () => {
  const claude = { days: run('2026-11-10', Array<number>(37).fill(5)) } // through Dec 16
  const silentFor = (zeros: number) => ({
    days: run('2026-11-10', [30, 28, 23, ...Array<number>(zeros).fill(0)]), // last PR Nov 12
  })
  const jules = silentFor(34) // through Dec 16

  it('states the gap instead of a current 0', () => {
    const through = agentPrsThrough([claude, jules])
    expect(through).toBe('2026-12-16')
    const gap = agentPrGap(jules, through)
    expect(gap?.title).toBe('Not readable')
    expect(gap?.reason).toBe('GitHub’s search has found none of its PRs since Nov 12, 2026.')
  })

  it('reads a shorter run of zero days as a quiet stretch', () => {
    const quiet = silentFor(AGENT_PR_SILENT_DAYS - 1)
    expect(agentPrGap(quiet, quiet.days.at(-1)!.date)).toBeNull()
    const week = silentFor(AGENT_PR_SILENT_DAYS)
    expect(agentPrGap(week, week.days.at(-1)!.date)).not.toBeNull()
  })

  it('leaves an agent the search has never found alone', () => {
    const none = { days: run('2026-12-01', Array<number>(16).fill(0)) }
    expect(agentPrGap(none, '2026-12-16')).toBeNull()
  })

  it('ends the weekly rows at the last PR, whose own week turns partial', () => {
    const weekly = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].map((week) => ({
      week,
      days: 7,
      partial: false,
    }))
    // Nov 12, 2026 is a Thursday: Monday to Thursday of the week of Nov 9.
    expect(agentWeeksCounted(weekly, jules)).toEqual([
      { week: '2026-11-02', days: 7, partial: false },
      { week: '2026-11-09', days: 4, partial: true },
    ])
    expect(agentWeeksCounted(weekly, claude)).toEqual(weekly)
  })

  it('keeps a last week whose Sunday had the last PR whole', () => {
    const sunday = { days: run('2026-11-02', [9, 9, 9, 9, 9, 9, 9, ...Array<number>(9).fill(0)]) }
    const weekly = [
      { week: '2026-11-02', days: 7, partial: false },
      { week: '2026-11-09', days: 7, partial: false },
    ]
    expect(agentWeeksCounted(weekly, sunday)).toEqual([weekly[0]])
  })
})
