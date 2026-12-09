import { describe, expect, it } from 'vitest'

import { memoryStore } from './pipeline/harness'
import {
  NUMBER_INVARIANT_BROKEN_KIND,
  NUMBER_INVARIANT_UNREAD_KIND,
  checkNumberInvariants,
  invariant,
  invariantDetail,
} from '../server/utils/number-invariants'

const NOW = new Date('2026-12-09T04:00:00Z')

function spooled() {
  const events: OpsEventInput[] = []
  return { events, spool: async (e: OpsEventInput) => void events.push(e) }
}

const holds = invariant({ id: 'holds', rule: 'Holds.', read: async () => 1, broken: () => [] })
const breaks = invariant({
  id: 'breaks',
  rule: 'One row per key.',
  read: async () => ['a', 'b', 'c', 'd'],
  broken: (rows) => rows,
})
const throws = invariant({
  id: 'throws',
  rule: 'Unreadable.',
  read: async (): Promise<number> => {
    throw new Error('D1 down')
  },
  broken: () => [],
})

describe('checkNumberInvariants', () => {
  it('spools one event per broken rule and nothing for a rule that holds', async () => {
    const { events, spool } = spooled()
    const run = await checkNumberInvariants(spool, memoryStore(), [holds, breaks], NOW)
    expect(run).toEqual({ checked: 2, broken: [{ id: 'breaks', rows: 4 }], unread: [] })
    expect(events).toEqual([
      {
        kind: NUMBER_INVARIANT_BROKEN_KIND,
        detail: 'breaks: One row per key. 4 broken: a; b; c (+1 more)',
      },
    ])
  })

  it('reports a rule it could not read and still checks the rest', async () => {
    const { events, spool } = spooled()
    const run = await checkNumberInvariants(spool, memoryStore(), [throws, breaks], NOW)
    expect(run?.unread).toEqual(['throws'])
    expect(run?.broken).toEqual([{ id: 'breaks', rows: 4 }])
    expect(events.map((e) => e.kind)).toEqual([
      NUMBER_INVARIANT_UNREAD_KIND,
      NUMBER_INVARIANT_BROKEN_KIND,
    ])
    expect(events[0]?.detail).toBe('throws: Error: D1 down')
  })

  it('runs once a day', async () => {
    const { events, spool } = spooled()
    const marker = memoryStore()
    expect(await checkNumberInvariants(spool, marker, [breaks], NOW)).not.toBeNull()
    expect(await checkNumberInvariants(spool, marker, [breaks], NOW)).toBeNull()
    expect(events).toHaveLength(1)
  })
})

describe('invariantDetail', () => {
  it('lists every row when there are few', () => {
    expect(invariantDetail({ id: 'x', rule: 'R.' }, ['a'])).toBe('x: R. 1 broken: a')
  })
})
