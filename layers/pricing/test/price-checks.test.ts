import { describe, expect, it } from 'vitest'

import { stalePriceReads } from '../shared/utils/price-checks'

const row = (fetched_at: string, checked_at: string | null, removed = false) => ({
  entity_key: 'model:openai:gpt-6-luna',
  removed,
  fetched_at,
  checked_at,
})
const AS_OF = '2026-12-09T03:24:42.934Z'

describe('stalePriceReads', () => {
  it('passes a price unchanged for weeks whose page was read this hour', () => {
    const rows = [row('2026-11-01T00:00:00.000Z', '2026-12-09T03:05:27.086Z')]
    expect(stalePriceReads({ as_of: AS_OF, rows })).toEqual([])
  })

  // The home price card, 2026-12-09: dated by the last change, so it looked weeks stale.
  it('flags listed prices whose newest read is over a day behind the payload', () => {
    const rows = [
      row('2026-11-01T00:00:00.000Z', null),
      row('2026-12-09T03:00:00.000Z', null, true),
    ]
    expect(stalePriceReads({ as_of: AS_OF, rows })).toEqual([
      `newest price page read 2026-11-01T00:00:00.000Z, payload as of ${AS_OF}`,
    ])
  })

  it('flags a row checked before it last changed', () => {
    const rows = [row('2026-12-09T03:00:00.000Z', '2026-12-08T23:00:00.000Z')]
    expect(stalePriceReads({ as_of: AS_OF, rows })).toEqual([
      'model:openai:gpt-6-luna: checked 2026-12-08T23:00:00.000Z, before it changed 2026-12-09T03:00:00.000Z',
    ])
  })
})
