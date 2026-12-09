import { describe, expect, it } from 'vitest'

import { releasesAtLaterPrice } from '../shared/utils/release-checks'

const KEY = 'model:google:gemini-4-carbon:standard'
const release = (input: number | null, output: number | null) => ({
  entity_key: KEY,
  first_seen_at: '2026-11-10T15:40:22.621Z',
  input_per_mtok: input,
  output_per_mtok: output,
})
const moved = (
  before: [number | null, number | null],
  after: [number, number],
  detected_at = '2026-12-01T17:10:21.206Z',
) => ({
  entity_key: KEY,
  delta: {
    change_type: 'modified' as const,
    detected_at,
    input_before: before[0],
    input_after: after[0],
    output_before: before[1],
    output_after: after[1],
    cached_before: null,
    cached_after: null,
    source_url: 'https://aistudio.google.com/docs/pricing.md',
    fetched_at: detected_at,
  },
})

describe('releasesAtLaterPrice', () => {
  it('passes a release at the price in force before the later change', () => {
    expect(releasesAtLaterPrice([release(2, 10)], [moved([2, 10], [4, 20])])).toEqual([])
  })

  // /releases, 2026-12-09: Gemini 4 Carbon listed at the $4/$20 it moved to on Dec 1.
  it('flags a release at the price the SKU moved to later', () => {
    expect(releasesAtLaterPrice([release(4, 20)], [moved([2, 10], [4, 20])])).toEqual([
      `${KEY}: first seen 2026-11-10 at input $4, the price it moved to from $2 on 2026-12-01`,
      `${KEY}: first seen 2026-11-10 at output $20, the price it moved to from $10 on 2026-12-01`,
    ])
  })

  it('passes a price first printed after the listing, an unchanged SKU and an unlisted one', () => {
    const first = moved([null, null], [4, 20], '2026-11-10T19:00:00.000Z')
    expect(releasesAtLaterPrice([release(4, 20)], [first])).toEqual([])
    expect(releasesAtLaterPrice([release(4, 20)], [{ entity_key: KEY, delta: null }])).toEqual([])
    expect(releasesAtLaterPrice([release(4, 20)], [])).toEqual([])
  })
})
