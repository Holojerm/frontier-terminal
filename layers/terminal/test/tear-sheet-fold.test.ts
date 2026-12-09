import { describe, expect, it } from 'vitest'

import { buildTearSheet } from '../app/utils/tear-sheet'
import { foldSheet, midSentence } from '../app/utils/tear-sheet-fold'

describe('foldSheet', () => {
  const empty = buildTearSheet('mistral', {})

  it('drops every empty block and names each gap once, in sheet order', () => {
    const fold = foldSheet(empty)
    expect(Object.entries(fold.show).filter(([, v]) => v)).toEqual([['prices', true]])
    expect(fold.folded.map((f) => f.label)).toEqual([
      'listed companies',
      'data-center power',
      'hyperscaler filings',
      'SEC revenue',
      'press reports against filings',
      'OpenRouter share',
      'implied spend share',
      ...empty.adoption.map((f) => midSentence(f.label)),
      'stated token volume',
      'package downloads',
      'capability index',
      'open roles',
      'posted pay',
      'public status feed',
      'latency probes',
      'disclosure index',
      'rate limits',
    ])
  })

  it('names no listed-company board or call when no company is tied', () => {
    const labels = foldSheet(empty).folded.map((f) => f.label)
    expect(labels).not.toContain('hiring at listed companies')
    expect(labels).not.toContain('earnings-call guidance')
  })

  it('keeps priced classes and folds the rest into one item', () => {
    const gap = { title: 'Not covered', reason: 'The page names no tier.' }
    const price = (label: string, priced: boolean) => ({
      class: label.toLowerCase() as ModelClassId,
      label,
      model: priced ? 'm' : null,
      input: priced ? '$1.00' : '',
      output: priced ? '$2.00' : '',
      change: 'None on record',
      gap: priced ? null : gap,
      ref: priced ? 1 : null,
    })
    const sheet = {
      ...empty,
      prices: [price('Flagship', true), price('Balanced', false), price('Economy', false)],
    }
    const fold = foldSheet(sheet)
    expect(fold.prices.map((p) => p.label)).toEqual(['Flagship'])
    expect(fold.folded.map((f) => f.label)).toContain('balanced and economy prices')

    const none = foldSheet({ ...sheet, prices: sheet.prices.slice(1) })
    expect(none.show.prices).toBe(false)
  })

  it('keeps the footnote a gap rested on', () => {
    const power = { ...empty.power, value: null, ref: 3 }
    expect(foldSheet({ ...empty, power }).folded).toContainEqual({
      label: 'data-center power',
      refs: [3],
    })
  })
})

describe('midSentence', () => {
  it('lower-cases a plain first word and keeps a name', () => {
    expect(midSentence('Stated token volume')).toBe('stated token volume')
    expect(midSentence('OpenRouter share of all tokens')).toBe('OpenRouter share of all tokens')
    expect(midSentence('US businesses on Ramp paying it')).toBe('US businesses on Ramp paying it')
  })
})
