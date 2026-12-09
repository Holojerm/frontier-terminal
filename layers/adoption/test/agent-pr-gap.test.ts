import { describe, expect, it } from 'vitest'

import { agentPrGap, agentPrsThrough } from '../shared/utils/agent-pr-gap'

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
