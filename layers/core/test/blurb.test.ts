import { describe, expect, it } from 'vitest'

import { afterFirstSentence, countOf, firstSentence } from '../shared/utils/blurb'

describe('firstSentence', () => {
  it('keeps the first sentence and drops the method after it', () => {
    expect(
      firstSentence(
        'Every status-page incident we’ve stored, with the vendor’s title. Impact is null where the feed omits it.',
      ),
    ).toBe('Every status-page incident we’ve stored, with the vendor’s title.')
  })
  it('reads past abbreviations', () => {
    expect(
      firstSentence('Daily demand from the U.S. Energy Information Administration. Public domain.'),
    ).toBe('Daily demand from the U.S. Energy Information Administration.')
  })
  it('returns a one-sentence text whole', () => {
    expect(firstSentence('One row per filer we read.')).toBe('One row per filer we read.')
  })
})

describe('afterFirstSentence', () => {
  it('is the rest of the text, empty for one sentence', () => {
    expect(afterFirstSentence('One row per filer. Read from EDGAR.')).toBe('Read from EDGAR.')
    expect(afterFirstSentence('One row per filer.')).toBe('')
  })
})

describe('countOf', () => {
  it('is singular for one', () => {
    expect(countOf(1, 'row')).toBe('1 row')
    expect(countOf(2660, 'row')).toBe('2,660 rows')
    expect(countOf(0, 'row')).toBe('0 rows')
  })
})
