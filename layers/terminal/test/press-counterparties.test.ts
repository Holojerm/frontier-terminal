import { describe, expect, it } from 'vitest'

import { andList, pressCounterparties } from '../shared/utils/listed'

describe('pressCounterparties', () => {
  it("names the companies in a lab's deal reports, most-reported first", () => {
    const reports = [
      { lab: 'mistral', counterparty: 'Microsoft' },
      { lab: 'mistral', counterparty: 'ASML' },
      { lab: 'mistral', counterparty: 'ASML' },
      { lab: 'mistral', counterparty: null },
      { lab: 'openai', counterparty: 'Oracle' },
    ]
    expect(pressCounterparties(reports, 'mistral')).toEqual(['ASML', 'Microsoft'])
    expect(andList(pressCounterparties(reports, 'mistral'))).toBe('ASML and Microsoft')
    expect(pressCounterparties(reports, 'xai')).toEqual([])
  })
})
