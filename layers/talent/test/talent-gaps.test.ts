import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import { CLUSTER_UNLABELED_GAP, clusterCells, hiringChangeGap } from '../shared/utils/hiring-change'
import { listedBoardGap, listedFirstWeekGap, listedScopeGap } from '../shared/utils/listed-hiring'

describe('clusterCells', () => {
  const change = { days: 30, since: null }
  const dept = { department: 'Data Center', then: 3, now: 5 }

  it('prints the count and its change', () => {
    const cells = clusterCells('Anthropic', { now: 12, then: 9, departments: [dept] }, change)
    expect(cells.count).toEqual({ value: '12', gap: null })
    expect(cells.delta).toEqual({ value: '+3', gap: null })
  })

  it('states a board with no matching department once, for both cells', () => {
    const cells = clusterCells('OpenAI', { now: 0, then: 0, departments: [] }, change)
    expect(cells.count.gap).toMatchObject(CLUSTER_UNLABELED_GAP)
    expect(cells.delta.gap).toBe(cells.count.gap)
  })

  it('says a series with one day has no change yet', () => {
    const cells = clusterCells('xAI', { now: 4, then: null, departments: [dept] }, null)
    expect(cells.count.value).toBe('4')
    expect(cells.delta.gap).toEqual(hiringChangeGap('xAI'))
    expect(cells.delta.gap?.title).toBe(EMPTY.notReadable)
  })

  it('says so when no cluster is counted for the board', () => {
    expect(clusterCells('Meta', null, change).count.gap?.title).toBe(EMPTY.notCovered)
  })
})

describe('the listed boards’ gaps', () => {
  const latest = {
    total: 10,
    datacenter: 2,
    infrastructure: 1,
    read_at: '2026-12-01T00:00:00Z',
    source_url: 'https://example.com',
    fetched_at: '2026-12-01T00:00:00Z',
  }

  it('is null for a board with a read', () => {
    expect(listedBoardGap({ company: 'CoreWeave', latest, failing: null })).toBeNull()
  })

  it('tells a board not read yet from one whose reads fail', () => {
    const unread = listedBoardGap({ company: 'Nebius', latest: null, failing: null })
    const failing = listedBoardGap({
      company: 'Nebius',
      latest: null,
      failing: { read_at: '2026-12-01T00:00:00Z', detail: 'HTTP 503' },
    })
    expect(unread?.title).toBe(EMPTY.notReadable)
    expect(failing?.title).toBe(EMPTY.notReadable)
    expect(failing?.reason).not.toBe(unread?.reason)
    // The reader's error is ours to log, never a visitor's to read.
    expect(failing?.reason).not.toContain('503')
  })

  it('says a data-center-only board has no total, and a first week no change', () => {
    expect(listedScopeGap('Google', 'total').title).toBe(EMPTY.notCovered)
    expect(listedFirstWeekGap('Google').title).toBe(EMPTY.notReadable)
  })
})
