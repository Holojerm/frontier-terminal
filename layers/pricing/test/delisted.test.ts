import { describe, expect, it } from 'vitest'

import { delistedBy } from '../server/utils/terminal-prices'

// babbage-002: its own model page stopped being read on Nov 1, when it left models.md,
// and both catalog pages then logged it removed.
const survivor = { source_id: 'openai-model-md-babbage-002', fetched_at: '2026-09-22T12:02:35Z' }
const removals = [
  { change_type: 'removed', fetched_at: '2026-11-01T21:30:43Z', source_url: 'pricing.md' },
  { change_type: 'removed', fetched_at: '2026-11-02T21:30:04Z', source_url: 'models.md' },
]

describe('delistedBy', () => {
  it('delists a SKU whose surviving rows sit on pages last read before the removal', () => {
    const reads = new Map([['openai-model-md-babbage-002', '2026-11-01T18:00:58Z']])
    expect(delistedBy([survivor], removals, reads)?.source_url).toBe('models.md')
  })

  it('keeps a SKU listed while a page holding it is still read', () => {
    const reads = new Map([['openai-model-md-babbage-002', '2026-12-07T18:00:00Z']])
    expect(delistedBy([survivor], removals, reads)).toBeNull()
  })

  it('needs a removal, and a row to delist', () => {
    const reads = new Map<string, string>()
    expect(delistedBy([survivor], [], reads)).toBeNull()
    expect(
      delistedBy(
        [survivor],
        [{ change_type: 'modified', fetched_at: '2026-11-01T00:00:00Z' }],
        reads,
      ),
    ).toBeNull()
    expect(delistedBy([], removals, reads)).toBeNull()
  })
})
