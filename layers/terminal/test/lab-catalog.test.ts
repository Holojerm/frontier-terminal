import { describe, expect, it } from 'vitest'

import { labCatalogOrder } from '../app/utils/lab-catalog'

describe('labCatalogOrder', () => {
  const row = (slug: string, input: number | null, output: number | null, removed = false) => ({
    slug,
    input_per_mtok: input,
    output_per_mtok: output,
    removed,
  })

  it('puts chat models first, dearest output first, then input-only rows, then the delisted', () => {
    const rows = [
      row('codestral-embed-2505', 0.15, null),
      row('ministral-3b-2512', 0.1, 0.1),
      row('mistral-embed-2312', 0.1, null),
      row('old-large', 2, 6, true),
      row('mistral-large-4', 0.7, 2.1),
      row('mistral-small-2603', 0.15, 0.6),
    ]
    expect(labCatalogOrder(rows).map((r) => r.slug)).toEqual([
      'mistral-large-4',
      'mistral-small-2603',
      'ministral-3b-2512',
      'codestral-embed-2505',
      'mistral-embed-2312',
      'old-large',
    ])
  })
})
