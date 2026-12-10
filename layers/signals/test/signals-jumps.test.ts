import { beforeEach, describe, expect, it } from 'vitest'

import { memoryStore } from '#layers/core/test/pipeline/harness'

import {
  JUMP_REPEAT_SECONDS,
  jumpMarkerKey,
  KIND_PRICE_JUMP,
  reportJumps,
} from '../server/signals/run'

describe('unexplained price jumps', () => {
  const day = (n: number) => new Date(`2026-12-${String(n).padStart(2, '0')}T07:10:00Z`)
  const spooled = () => db.select().from(schema.opsEvents)

  beforeEach(async () => {
    await db.delete(schema.opsEvents)
  })

  it('spools nothing for a clean panel', async () => {
    expect(await reportJumps(db, memoryStore(), [], day(10))).toEqual([])
    expect(await spooled()).toHaveLength(0)
  })

  it('raises one event for a jump, not one per daily run', async () => {
    const marker = memoryStore()
    expect(await reportJumps(db, marker, ['SMCI 2024-10-01'], day(10))).toEqual(['SMCI 2024-10-01'])
    expect(await reportJumps(db, marker, ['SMCI 2024-10-01'], day(11))).toEqual([])
    expect(await reportJumps(db, marker, ['SMCI 2024-10-01'], day(12))).toEqual([])
    const events = await spooled()
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ kind: KIND_PRICE_JUMP, path: '/api/signals' })
    expect(marker.values.get(jumpMarkerKey('SMCI 2024-10-01'))).toBe(day(10).toISOString())
  })

  it('keeps the symbol and the date out of the row: a day’s move is a price', async () => {
    await reportJumps(db, memoryStore(), ['SMCI 2024-10-01', 'ANET 2021-11-18'], day(10))
    const [event] = await spooled()
    expect(event!.detail).toBe(
      '2 overnight moves in the signals price panel that no known split explains; the Worker log line of this kind names each symbol and date',
    )
    expect(JSON.stringify(event)).not.toMatch(/SMCI|ANET|2024-10-01|2021-11-18/)
  })

  it('raises a jump that turns up later on its own', async () => {
    const marker = memoryStore()
    await reportJumps(db, marker, ['SMCI 2024-10-01'], day(10))
    expect(await reportJumps(db, marker, ['SMCI 2024-10-01', 'ANET 2021-11-18'], day(11))).toEqual([
      'ANET 2021-11-18',
    ])
    const details = (await spooled()).map((e) => e.detail)
    expect(details).toHaveLength(2)
    expect(details.every((d) => d!.startsWith('1 overnight move in'))).toBe(true)
  })

  it('raises it again once its event has left the spool and it is still unexplained', async () => {
    expect(JUMP_REPEAT_SECONDS).toBe(OPS_EVENT_RETENTION_DAYS * 24 * 60 * 60)
    const marker = memoryStore()
    await reportJumps(db, marker, ['SMCI 2024-10-01'], day(10))
    // KV drops the marker at its TTL.
    marker.values.delete(jumpMarkerKey('SMCI 2024-10-01'))
    expect(await reportJumps(db, marker, ['SMCI 2024-10-01'], day(17))).toEqual(['SMCI 2024-10-01'])
    expect(await spooled()).toHaveLength(2)
  })

  it('has a tier, and an action that names both lists to edit', () => {
    const policy = TERMINAL_OPS_SEVERITY[KIND_PRICE_JUMP]!
    expect(policy.severity).toBe('warning')
    expect(policy.action).toContain('KNOWN_SPLITS')
    expect(policy.action).toContain('CONFIRMED_MOVES')
    expect(policy.action).toContain('layers/signals/server/signals/market.ts')
  })
})
