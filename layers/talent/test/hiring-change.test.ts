import { describe, expect, it } from 'vitest'

import {
  archivedClusterRoles,
  clusterCount,
  hiringChange,
  hiringChangeLabel,
} from '../shared/utils/hiring-change'

const compare = (days: number, at: string) => ({
  at,
  days,
  total_then: 376,
  total_now: 371,
  departments: [],
})

describe('hiringChange', () => {
  it('reads a full window as a window change', () => {
    const c = hiringChange(compare(30, '2026-11-07'), 30)!
    expect(c).toEqual({ delta: -5, days: 30, since: null })
    expect(hiringChangeLabel(c, 'cell')).toBe('−5')
    expect(hiringChangeLabel(c, 'short')).toBe('−5 in 30d')
    expect(hiringChangeLabel(c, 'long')).toBe('−5 in 30 days')
  })

  it('never prints a window change for a series younger than the window', () => {
    const c = hiringChange(compare(5, '2026-12-03'), 30)!
    expect(c.since).toBe('2026-12-03')
    expect(hiringChangeLabel(c, 'cell')).toBe('−5 since Dec 3')
    expect(hiringChangeLabel(c, 'short')).toBe('−5 since Dec 3')
    expect(hiringChangeLabel(c, 'long')).toBe('−5 since Dec 3')
  })

  it('allows one missed day at the start of the window', () => {
    expect(hiringChange(compare(29, '2026-11-08'), 30)!.since).toBeNull()
    expect(hiringChange(null, 30)).toBeNull()
  })
})

describe('clusterCount', () => {
  it('says "Not disclosed" when no department on the board matches the cluster', () => {
    expect(clusterCount({ now: 0, departments: [] })).toBe('Not disclosed')
    expect(
      clusterCount({ now: 0, departments: [{ department: 'Data Center', then: 2, now: 0 }] }),
    ).toBe('0')
    expect(
      clusterCount({ now: 1234, departments: [{ department: 'Compute', then: 1, now: 1234 }] }),
    ).toBe('1,234')
  })
})

describe('archivedClusterRoles', () => {
  it('draws no point for a copy whose board has no matching department', () => {
    const cluster = (open_roles: number, departments: string[]) => ({
      clusters: [{ id: 'infra', label: 'Infra', open_roles, departments }],
    })
    expect(archivedClusterRoles(cluster(0, []))).toBeNull()
    expect(archivedClusterRoles(cluster(0, ['Data Center']))).toBe(0)
    expect(archivedClusterRoles(cluster(7, ['Compute']))).toBe(7)
    expect(archivedClusterRoles({ clusters: null })).toBeNull()
  })
})
