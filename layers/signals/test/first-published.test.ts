// A restating source read as it stood: each period at its first release,
// public the day we read that release, from the vintages the recipe keeps.

import { describe, expect, it } from 'vitest'

import sourcesYaml from '~~/sources.yaml?raw'
import { SIGNALS } from '../server/signals/registry'
import { createLoader, firstPublished } from '../server/signals/sources'

const row = (key: string, date: string, value: number | null) => ({ key, date, value })

describe('first-published points', () => {
  it('gives a period the value of the first release that had it, on that release’s day', () => {
    const points = firstPublished(
      [
        // What was already out when we began: no first value on record.
        row('overall@2026-11-11', '2026-09-01', 40),
        row('overall@2026-11-11', '2026-10-01', 41),
        // The next release restates October and adds November.
        row('overall@2026-12-15', '2026-09-01', 40.5),
        row('overall@2026-12-15', '2026-10-01', 43),
        row('overall@2026-12-15', '2026-11-01', 44),
        // A later one restates November and adds December.
        row('overall@2027-01-14', '2026-11-01', 46),
        row('overall@2027-01-14', '2026-12-01', 47),
        // Today's restated history, and another key's releases, are never read.
        row('overall', '2026-11-01', 46),
        row('overall', '2026-12-01', 47.5),
        row('openai@2026-12-15', '2026-11-01', 30),
      ],
      'overall',
    )
    expect(points).toEqual([
      { date: '2026-11-01', value: 44, available: '2026-12-15' },
      { date: '2026-12-01', value: 47, available: '2027-01-14' },
    ])
  })

  it('gives nothing from one release alone, and skips an empty or zero value', () => {
    expect(firstPublished([row('overall@2026-11-11', '2026-10-01', 41)], 'overall')).toEqual([])
    expect(
      firstPublished(
        [
          row('overall@2026-11-11', '2026-10-01', 41),
          row('overall@2026-12-15', '2026-11-01', null),
          row('overall@2026-12-15', '2026-12-01', 0),
        ],
        'overall',
      ),
    ).toEqual([])
  })

  it('doesn’t read a key that only starts the same', () => {
    expect(
      firstPublished(
        [
          row('openai-api@2026-11-11', '2026-10-01', 5),
          row('openai-api@2026-12-15', '2026-11-01', 6),
        ],
        'openai',
      ),
    ).toEqual([])
  })

  it('is how every Ramp series is read', () => {
    const ramp = SIGNALS.filter(
      (s) => s.source.kind === 'recipe' && s.source.recipe === 'ramp-ai-index',
    )
    expect(ramp.length).toBeGreaterThan(0)
    for (const s of ramp) {
      expect(s.source.kind === 'recipe' && s.source.first_published, s.id).toBe(true)
    }
  })

  it('loads from recipe_observations, past the restated current series', async () => {
    const STAMP = { source_url: 'https://example.test/x', fetched_at: '2026-12-15T00:00:00Z' }
    const obs = (key: string, date: string, value: number) => ({
      id: `${key}|${date}`,
      recipe_id: 'ramp-ai-index',
      company: 'ramp',
      key,
      date,
      value,
      payload: '{}',
      raw_key: 'x',
      first_seen_at: STAMP.fetched_at,
      ...STAMP,
    })
    await db
      .insert(schema.recipeObservations)
      .values([
        obs('overall', '2026-10-01', 43),
        obs('overall', '2026-11-01', 46),
        obs('overall@2026-11-11', '2026-10-01', 41),
        obs('overall@2026-12-15', '2026-10-01', 43),
        obs('overall@2026-12-15', '2026-11-01', 44),
      ])
    const ctx = queryContext(sourcesYaml, null, () => new Date('2026-12-16T07:10:00Z'))
    const load = createLoader({ db, ctx })
    const loaded = await load({
      kind: 'recipe',
      recipe: 'ramp-ai-index',
      key: 'overall',
      first_published: true,
    })
    expect(loaded).toEqual({
      kind: 'points',
      points: [{ date: '2026-11-01', value: 44, available: '2026-12-15' }],
    })
  })
})
