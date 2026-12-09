import { describe, expect, it } from 'vitest'

import { feedFigureGap } from '#layers/core/app/utils/feed-gap'
import { EMPTY, NOT_LOADED, absent } from '#layers/core/shared/utils/empty-states'

// The resolvers that decide why a figure is absent, one per dataset, in the layer that owns
// it (DESIGN.md › Empty states and gaps). Each returns null exactly when the figure exists,
// and says "Not readable" for a payload that didn't load: nothing read is not a finding.

describe('absent', () => {
  it('titles a gap with the label of its kind', () => {
    expect(absent('noneFiled', 'Why.')).toEqual({ title: EMPTY.noneFiled, reason: 'Why.' })
    expect(absent('notCovered')).toEqual({ title: EMPTY.notCovered, reason: null })
    expect(absent('notReadable', 'Why.', 'Why X has none').name).toBe('Why X has none')
  })
})

describe('revenueGap', () => {
  const view = { display: 'OpenAI', disclosure: 'none', filer: null, periods: [] }
  it('says none filed for a lab no filing reports, not readable for one we haven’t read', () => {
    expect(revenueGap(view)).toMatchObject({
      title: EMPTY.noneFiled,
      name: 'Why OpenAI has no SEC revenue',
    })
    const issuer = { ...view, disclosure: 'no_rows', filer: { relation: 'issuer' as const } }
    expect(revenueGap(issuer)?.title).toBe(EMPTY.notReadable)
    expect(revenueGap(issuer)?.reason).toMatch(/^S-1 filed\./)
  })
  it('is null with a period, and not readable when the payload didn’t load', () => {
    expect(revenueGap({ ...view, disclosure: 'own', periods: [{}] })).toBeNull()
    expect(revenueGap(null)).toEqual({ title: EMPTY.notReadable, reason: NOT_LOADED })
  })
})

describe('demandGap', () => {
  it('tells a lab below OpenRouter’s cut from a share that isn’t in yet', () => {
    expect(demandGap({ share: 0.12, listed: true })).toBeNull()
    // A real zero share is a figure.
    expect(demandGap({ share: 0, listed: true })).toBeNull()
    expect(demandGap({ share: null, listed: false })).toEqual(BELOW_CUT_GAP)
    expect(demandGap({ share: null, listed: true })?.title).toBe(EMPTY.notReadable)
    expect(demandGap(null)?.reason).toBe(NOT_LOADED)
  })
})

describe('rampGap', () => {
  const ramp = {
    months: ['2026-09', '2026-10'],
    series: [
      { lab: 'openai' as const, values: [0.3, 0.31] },
      { lab: 'xai' as const, values: [0.01, null] },
    ],
  }
  it('names no line and a blank newest month apart', () => {
    expect(rampGap(ramp, 'openai', 'OpenAI')).toBeNull()
    expect(rampGap(ramp, 'xai', 'xAI')?.reason).toBe('Ramp’s newest month is blank.')
    expect(rampGap(ramp, 'mistral', 'Mistral')).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: 'The Ramp AI Index reports no line for Mistral.',
    })
    expect(rampGap(null, 'openai', 'OpenAI')?.reason).toBe(NOT_LOADED)
  })
})

describe('powerGap', () => {
  const data = { labs: [{ lab: 'openai' as const }], speculative_only: ['mistral' as const] }
  it('is null for a lab with a row, whatever its megawatts', () => {
    expect(powerGap(data as never, 'openai', 'OpenAI')).toBeNull()
  })
  it('says why Epoch’s data has no row for the lab', () => {
    expect(powerGap(data as never, 'mistral', 'Mistral')?.reason).toMatch(/#speculative/)
    expect(powerGap(data as never, 'deepseek', 'DeepSeek')).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: 'Epoch AI’s data names no data center with DeepSeek as a user.',
    })
    expect(powerGap(null, 'openai', 'OpenAI')?.reason).toBe(NOT_LOADED)
  })
})

describe('listedGap', () => {
  it('says none filed only when the table loaded and names no company', () => {
    expect(listedGap(3, 'OpenAI')).toBeNull()
    expect(listedGap(0, 'Mistral')?.title).toBe(EMPTY.noneFiled)
    expect(listedGap(undefined, 'Mistral')).toEqual({
      title: EMPTY.notReadable,
      reason: NOT_LOADED,
    })
  })
})

describe('priceCellGap', () => {
  const cell = { provider: 'moonshot' as const, row: {} as never, priced: false, gap: 'Why.' }
  it('labels a page we can’t read apart from a class the lab doesn’t name', () => {
    expect(priceCellGap(cell)).toEqual({ title: EMPTY.notReadable, reason: 'Why.' })
    expect(priceCellGap({ ...cell, provider: 'xai', row: null })?.title).toBe(EMPTY.notDisclosed)
    expect(priceCellGap({ ...cell, priced: true, gap: null })).toBeNull()
    expect(priceCellGap(null)?.reason).toBe(NOT_LOADED)
  })
})

describe('feedFigureGap', () => {
  const row = { feed: 'ok' as const, display: 'OpenAI', sources: [{}] }
  it('covers the two cases a figure adds to feedGap', () => {
    expect(feedFigureGap('hiring', null)).toEqual({ title: EMPTY.notReadable, reason: NOT_LOADED })
    expect(feedFigureGap('hiring', row).title).toBe(EMPTY.notReadable)
    expect(
      feedFigureGap('hiring', { ...row, feed: 'no_public_feed', reason: 'Meta forbids it.' }),
    ).toMatchObject({ title: EMPTY.notCovered, reason: 'Meta forbids it.' })
  })
})
