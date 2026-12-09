import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

import eciCsv from '~~/fixtures/recipes/epoch-eci.csv?raw'
import { runRecipes } from '#layers/core/server/recipes/run'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { EPOCH_ECI, eciLab, extractEci } from '../server/recipes/epoch-eci'
import {
  capabilityForLab,
  capabilityRead,
  queryCapability,
  type EciModel,
} from '../server/utils/terminal-capability'
import { ok } from '#layers/core/test/pipeline/harness'
import { frontierPlace } from '../shared/utils/frontier-place'

// The capability read: Epoch's ECI file fetched 2026-12-05 (fixtures/manifest.json),
// the frontier arithmetic on a hand-built file, and the payload over a store the
// recipe runner filled, then refilled with a refit.

describe('extractEci', () => {
  const rows = extractEci(eciCsv, { date: '2026-12-05' })

  it('reads every model, dated the run, with its release date and interval', () => {
    expect(rows).toHaveLength(264)
    expect(rows.every((r) => r.date === '2026-12-05')).toBe(true)
    expect(rows.find((r) => r.key === 'Kimi K3.1 Pro')).toEqual({
      key: 'Kimi K3.1 Pro',
      date: '2026-12-05',
      value: 160.92,
      payload: expect.objectContaining({
        released: '2026-10-23',
        organization: 'Moonshot',
        group: 'Open weights',
      }),
    })
  })

  it('fails on a group it doesn’t know and on a score outside its interval', () => {
    const head = eciCsv.split('\n')[0]
    const row = (group: string, eci: string) =>
      `${head}\nX,X,${eci},10,20,2026-01-01,OpenAI,United States of America,API access,${group},\n`
    expect(() => extractEci(row('Semi-open', '15'), { date: '2026-12-05' })).toThrow(/group/)
    expect(() => extractEci(row('Closed weights', '25'), { date: '2026-12-05' })).toThrow(
      /interval/,
    )
  })
})

describe('eciLab', () => {
  it('maps Epoch’s organizations to the tracked labs, and a joint credit only when it is one lab', () => {
    expect(eciLab('Google DeepMind')).toBe('google')
    expect(eciLab('Google DeepMind,Google')).toBe('google')
    expect(eciLab('DeepSeek,Peking University')).toBe('deepseek')
    expect(eciLab('Meta AI')).toBe('meta')
    expect(eciLab('Z.ai (Zhipu AI)')).toBeNull()
    expect(eciLab('')).toBeNull()
  })
})

const m = (
  model: string,
  organization: string,
  released: string,
  eci: number,
  group: 'Closed weights' | 'Open weights' | 'Other',
  accessibility = group === 'Closed weights' ? 'API access' : 'Open weights (unrestricted)',
): EciModel => ({
  model,
  organization,
  released,
  eci,
  ci_low: eci - 2,
  ci_high: eci + 2,
  group,
  accessibility,
})

describe('capabilityRead', () => {
  const file = [
    m('A1', 'OpenAI', '2025-01-01', 140, 'Closed weights'),
    m('B1', 'Startup', '2025-03-01', 150, 'Closed weights'),
    m('Hidden', 'Anthropic', '2025-04-01', 190, 'Closed weights', 'Unreleased'),
    m('D1', 'DeepSeek', '2025-06-01', 141, 'Open weights'),
    m('C1', 'Anthropic', '2025-07-01', 155, 'Closed weights'),
    m('K1', 'Moonshot', '2025-09-01', 154, 'Open weights'),
  ]
  const read = capabilityRead(file)
  const row = (model: string) => read.rows.find((r) => r.model === model)!

  it('places each tracked release against the best closed score before it, from any developer', () => {
    expect(read.rows.map((r) => r.model)).toEqual(['K1', 'C1', 'D1', 'Hidden', 'A1'])
    expect(row('A1')).toMatchObject({ position: 'first', frontier: null, matched_by: null })
    // B1 is no tracked lab's, but it is the frontier D1 and C1 were measured against.
    expect(row('D1')).toMatchObject({
      position: 'behind',
      frontier: { model: 'B1', lab: null, eci: 150 },
      matched_by: { model: 'B1' },
      lag_days: 92,
      lag_is_floor: false,
    })
    expect(row('C1')).toMatchObject({ position: 'ahead', frontier: { model: 'B1' } })
    // C1's 155 is inside K1's interval (152–156): at the frontier, and C1 had matched it 62 days before.
    expect(row('K1')).toMatchObject({
      position: 'at',
      frontier: { model: 'C1' },
      matched_by: { model: 'C1' },
      lag_days: 62,
    })
  })

  it('leaves unreleased models out of the frontier', () => {
    expect(read.frontier.closed).toMatchObject({ model: 'C1', eci: 155 })
    expect(row('K1').frontier?.model).toBe('C1')
  })

  it('marks a lag as a floor when the earliest closed model in the file already scored as high', () => {
    const floor = capabilityRead([
      ...file,
      m('Old', 'Mistral AI', '2025-02-01', 120, 'Open weights'),
    ])
    expect(floor.rows.find((r) => r.model === 'Old')).toMatchObject({
      matched_by: { model: 'A1' },
      lag_days: 31,
      lag_is_floor: true,
    })
  })

  it('sums up each lab and draws both frontier lines', () => {
    expect(read.labs.map((l) => l.lab)).toEqual(['openai', 'anthropic', 'deepseek', 'moonshot'])
    expect(read.labs.find((l) => l.lab === 'anthropic')).toMatchObject({
      best: { model: 'Hidden' },
      newest: { model: 'C1' },
    })
    expect(read.frontier.open).toMatchObject({ model: 'K1', eci: 154 })
    expect(read.series).toEqual([
      { date: '2025-01-01', closed: 140, open: null },
      { date: '2025-03-01', closed: 150, open: null },
      { date: '2025-06-01', closed: 150, open: 141 },
      { date: '2025-07-01', closed: 155, open: 141 },
      { date: '2025-09-01', closed: 155, open: 154 },
    ])
    expect(read.coverage).toEqual({ models: 6, from: '2025-01-01', to: '2025-09-01' })
  })
})

// ── The payload, over a store the runner filled ─────────────────────────────

const raw = { put: async (key: string, body: string) => void (await env.BLOB.put(key, body)) }

describe('queryCapability', () => {
  const ctx = (now: Date) => queryContext(fixtureText('sources.yaml'), null, () => now)

  it('reads the newest file whole, and a refit replaces every score', async () => {
    const first = new Date('2026-12-05T06:00:00Z')
    const results = await runRecipes(
      db,
      { raw, fetcher: async () => ok(eciCsv), now: () => first },
      [EPOCH_ECI],
    )
    expect(results.map((r) => r.status)).toEqual(['ok'])

    const data = await queryCapability(db, ctx(first))
    expect(data.source).toMatchObject({
      recipe_id: 'epoch-eci',
      source_url: 'https://epoch.ai/data/eci_scores.csv',
      fetched_at: first.toISOString(),
    })
    expect(data.coverage).toEqual({ models: 264, from: '2023-02-24', to: '2026-11-20' })
    expect(data.frontier.closed).toMatchObject({ model: 'Claude Fable 5.2', lab: 'anthropic' })
    expect(data.frontier.open).toMatchObject({ model: 'Kimi K3.1 Pro', lab: 'moonshot' })
    expect(data.rows.find((r) => r.model === 'Kimi K3.1 Pro')).toMatchObject({
      released: '2026-10-23',
      weights: 'open',
      position: 'behind',
      matched_by: { model: 'GPT-5.5 Pro', released: '2026-04-23' },
      lag_days: 183,
    })
    expect(new Set(data.labs.map((l) => l.lab))).toEqual(new Set(LABS))

    const moonshot = capabilityForLab(data, 'moonshot')
    expect(new Set(moonshot.rows.map((r) => r.lab))).toEqual(new Set(['moonshot']))
    expect(moonshot.series).toEqual(data.series)

    // A refit a day later: every score moves, and the read follows the new file only.
    const next = new Date('2026-12-06T06:00:00Z')
    const refit = eciCsv.replace(/^(Kimi K3\.1 Pro,Kimi K3\.1 Pro,)160\.92/m, '$1162.5')
    const rerun = await runRecipes(db, { raw, fetcher: async () => ok(refit), now: () => next }, [
      EPOCH_ECI,
    ])
    expect(rerun.map((r) => r.status)).toEqual(['ok'])
    const after = await queryCapability(db, ctx(next))
    expect(after.rows.filter((r) => r.model === 'Kimi K3.1 Pro')).toHaveLength(1)
    expect(after.frontier.open).toMatchObject({ model: 'Kimi K3.1 Pro', eci: 162.5 })
  })
})

describe('frontierPlace', () => {
  it('reads an interval that spans the frontier as level within error, in both forms', () => {
    // GPT-6.2 Astra, 171.4 against 172.9: the lab page said "At the frontier", the sheet "At
    // the best closed model before it", each beside "Closed reached this score 8 days earlier".
    expect(frontierPlace('at')).toBe('Level, within Epoch’s error')
    expect(frontierPlace('at', 'long')).toBe(
      'Level with the best closed model before it, within Epoch’s error',
    )
    expect(frontierPlace('ahead', 'long')).toBe('Ahead of the best closed model before it')
  })
})
