import { describe, expect, it } from 'vitest'

import { splitReportedByAge } from '../shared/utils/reported-summary'

const series = (id: string, published_at: string) => ({ id, latest: { published_at } })

describe('splitReportedByAge', () => {
  it('folds a figure last reported more than six months ago out of the summary', () => {
    const { cutoff, current, older } = splitReportedByAge(
      [
        series('openai-valuation-eur', '2024-10-02T13:00:00Z'),
        series('xai-total-raised', '2024-12-05T13:00:00Z'),
        series('openai-valuation-usd', '2026-12-05T13:00:00Z'),
        series('anthropic-revenue-half', '2026-06-08T00:00:00Z'),
      ],
      '2026-12-08T18:00:00Z',
    )
    expect(cutoff).toBe('2026-06-08T18:00:00.000Z')
    expect(current.map((s) => s.id)).toEqual(['openai-valuation-usd'])
    expect(older.map((s) => s.id)).toEqual([
      'openai-valuation-eur',
      'xai-total-raised',
      'anthropic-revenue-half',
    ])
  })
})
