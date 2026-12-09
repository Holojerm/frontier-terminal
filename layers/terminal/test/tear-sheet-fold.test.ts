import { describe, expect, it } from 'vitest'

import { buildTearSheet } from '../app/utils/tear-sheet'
import { foldSheet, foldedGroups, midSentence } from '../app/utils/tear-sheet-fold'

const headline = (lab: ReportedRound['lab'], url: string, at: string): ReportedHeadline => ({
  lab,
  metric: 'funding',
  basis: 'reported',
  currency: 'EUR',
  amount: 1.7e9,
  amount_text: '€1.7 billion',
  period: null,
  title: 'A headline',
  outlet: 'news.example',
  url,
  published_at: at,
  outlets: 1,
  source_url: url,
  fetched_at: at,
})

const round = (lab: ReportedRound['lab'], at: string): ReportedRound => ({
  lab,
  currency: 'EUR',
  amount: 1.7e9,
  low: 1.7e9,
  high: 1.7e9,
  reports: 3,
  first_reported: at,
  last_reported: at,
  in_talks_from: null,
  valuation: null,
  confirmed: false,
  filed: null,
  first: headline(lab, `https://news.example/${lab}/${at}`, at),
  latest: headline(lab, `https://news.example/${lab}/${at}`, at),
})

describe('the reported rounds on the sheet', () => {
  it('prints the lab’s own rounds in their currency, cited, and folds nothing when there are none', () => {
    const sheet = buildTearSheet('mistral', {
      rounds: [round('mistral', '2026-09-03T10:00:00Z'), round('openai', '2026-09-04T10:00:00Z')],
    })
    expect(sheet.rounds).toHaveLength(1)
    expect(sheet.rounds[0]).toMatchObject({ amount: '€1.70B', valuation: null, reports: 3 })
    expect(sheet.sources[sheet.rounds[0]!.ref - 1]?.url).toBe(
      'https://news.example/mistral/2026-09-03T10:00:00Z',
    )
    expect(foldSheet(sheet).show.rounds).toBe(true)
    expect(foldSheet(buildTearSheet('mistral', {})).show.rounds).toBe(false)
  })
})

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
    expect(foldSheet({ ...empty, power }).folded).toContainEqual(
      expect.objectContaining({ label: 'data-center power', refs: [3] }),
    )
  })

  it('files each gap under its own label, never all under Not covered', () => {
    const fold = foldSheet(empty)
    const title = (label: string) => fold.folded.find((f) => f.label === label)?.title
    expect(title('listed companies')).toBe('Not readable')
    expect(title('hyperscaler filings')).toBe('None filed')
    expect(title('press reports against filings')).toBe('Not disclosed')
    expect(title('OpenRouter share')).toBe('Not readable')
    expect(title('posted pay')).toBe('Not covered')
    expect(foldedGroups(fold.folded).map((g) => g.title)).toEqual([
      'Not covered',
      'None filed',
      'Not disclosed',
      'Not readable',
    ])
  })

  it('splits unpriced classes by label', () => {
    const price = (label: string, title: string | null) => ({
      class: label.toLowerCase() as ModelClassId,
      label,
      model: null,
      input: '',
      output: '',
      change: '',
      gap: title ? { title, reason: null } : null,
      ref: null,
    })
    const fold = foldSheet({
      ...empty,
      prices: [price('Flagship', 'Not readable'), price('Balanced', 'Not disclosed')],
    })
    expect(fold.folded).toContainEqual(
      expect.objectContaining({ label: 'flagship price', title: 'Not readable' }),
    )
    expect(fold.folded).toContainEqual(
      expect.objectContaining({ label: 'balanced price', title: 'Not disclosed' }),
    )
  })

  it('shows the price block with catalog rows when no class has a price', () => {
    const row = { key: 'k', model: 'mistral-large-4', input: '$0.70', output: '$2.10', ref: 1 }
    const sheet = {
      ...empty,
      prices: [
        {
          class: 'flagship' as ModelClassId,
          label: 'Flagship',
          model: null,
          input: '',
          output: '',
          change: '',
          gap: { title: 'Not disclosed', reason: null },
          ref: null,
        },
      ],
    }
    expect(foldSheet(sheet).show.prices).toBe(false)
    expect(foldSheet({ ...sheet, catalog: [row] }).show.prices).toBe(true)
  })
})

describe('midSentence', () => {
  it('lower-cases a plain first word and keeps a name', () => {
    expect(midSentence('Stated token volume')).toBe('stated token volume')
    expect(midSentence('OpenRouter share of all tokens')).toBe('OpenRouter share of all tokens')
    expect(midSentence('US businesses on Ramp paying it')).toBe('US businesses on Ramp paying it')
  })
})
