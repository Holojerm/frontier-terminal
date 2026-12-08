import { describe, expect, it } from 'vitest'

import { feedNotCovered } from '../app/utils/feed-gap'
import { EMPTY, notCoveredLine } from '../shared/utils/empty-states'
import { inLabOrder, labDisplayOf, labOfName } from '../shared/utils/lab-names'

// The site's conventions, built once: one lab order and spelling, and three empty states.

describe('lab order and names', () => {
  it('lists labs in the site’s order, anything else after in its own order', () => {
    const rows = ['moonshot', 'other', 'xai', 'openai', 'all', 'google', 'alibaba'].map((lab) => ({
      lab,
    }))
    expect(inLabOrder(rows, (r) => r.lab).map((r) => r.lab)).toEqual([
      'openai',
      'google',
      'xai',
      'alibaba',
      'moonshot',
      'other',
      'all',
    ])
  })

  it('keeps the given order inside a lab', () => {
    const rows = [
      { lab: 'anthropic', n: 1 },
      { lab: 'openai', n: 2 },
      { lab: 'anthropic', n: 3 },
    ]
    expect(inLabOrder(rows, (r) => r.lab).map((r) => r.n)).toEqual([2, 1, 3])
  })

  it('reads a vendor’s spelling as the site’s name', () => {
    expect(labOfName('Mistral AI')).toBe('mistral')
    expect(labDisplayOf('Mistral AI')).toBe('Mistral')
    expect(labDisplayOf('Moonshot AI')).toBe('Moonshot AI')
    expect(labDisplayOf('Cohere')).toBe('Cohere')
  })
})

describe('empty states', () => {
  it('names every uncovered axis on one line, or nothing', () => {
    expect(
      notCoveredLine('Mistral', [{ label: 'SEC revenue filings' }, { label: 'public job feed' }]),
    ).toBe('Not covered for Mistral: SEC revenue filings, public job feed.')
    expect(notCoveredLine('OpenAI', [])).toBeNull()
  })

  it('words a not-yet state by what has not happened', () => {
    expect([EMPTY.notFiled, EMPTY.notPublished, EMPTY.notRead]).toEqual([
      'Not filed yet',
      'Not published yet',
      'Not read yet',
    ])
  })

  it('counts only an audited cut as not covered', () => {
    expect(
      feedNotCovered('hiring', { feed: 'no_public_feed', reason: 'Meta posts none.' }),
    ).toEqual({ label: 'public job feed', reason: 'Meta posts none.' })
    expect(feedNotCovered('hiring', { feed: 'no_rows' })).toBeNull()
    expect(feedNotCovered('incidents', { feed: 'ok' })).toBeNull()
    expect(feedNotCovered('disclosures', undefined)).toBeNull()
  })
})
