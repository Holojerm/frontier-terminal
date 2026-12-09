import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

import epochSites from '~~/fixtures/recipes/epoch-data-centers.csv?raw'
import { EPOCH_DATA_CENTERS } from '../server/recipes/epoch-data-centers'
import { runRecipes } from '#layers/core/server/recipes/run'

// Data-center power per lab over Epoch's committed snapshot (fixtures/recipes/), so the
// headline and the per-lab rows are checked against the sites Epoch lists.

const NOW = new Date('2026-11-04T12:00:00Z')
const raw = { put: async (key: string, body: string) => void (await env.BLOB.put(key, body)) }
const fetcher: SourceFetcher = async (s) =>
  s.url === EPOCH_DATA_CENTERS.url(NOW)
    ? { ok: true, status: 200, text: epochSites, bytes: epochSites.length }
    : { ok: false, status: 404, detail: 'HTTP 404' }

beforeAll(async () => {
  await runRecipes(db, { raw, fetcher, now: () => NOW }, [EPOCH_DATA_CENTERS])
})

describe('data-center power per lab', () => {
  it('counts a lab-owned site by its owner when Epoch names the user only at #speculative', async () => {
    const d = await queryDataCenters(db)
    const google = d.labs.find((l) => l.lab === 'google')!
    // Owner "Google #confident", user "Google DeepMind #speculative". Goodnight (owner
    // speculative) and Google Bristow (no tags at all) stay out.
    expect(google.names.toSorted()).toEqual([
      'Google Cedar Rapids',
      'Google Columbus',
      'Google Council Bluffs (East)',
      'Google Fort Wayne',
      'Google New Albany',
      'Google Omaha',
      'Google Papillion',
      'Google Pryor (North)',
      'Google Storey County',
      'Google Waltham Cross',
    ])
    expect(google).toMatchObject({ sites: 10, by_owner: 10, shared: 0, mw: 1964 })
    // Still named as a user only at #speculative; the page shows no gap for a lab with a row.
    expect(d.speculative_only).toContain('google')
  })

  it('leaves a speculative user alone when the owner is not that lab', async () => {
    const d = await queryDataCenters(db)
    const anthropic = d.labs.find((l) => l.lab === 'anthropic')!
    // Amazon owns Madison Mega Site; Anthropic is only a speculative user of it.
    expect(anthropic.names).not.toContain('Amazon Madison Mega Site')
    expect(anthropic.by_owner).toBe(0)
    expect(d.labs.filter((l) => l.lab !== 'google').every((l) => l.by_owner === 0)).toBe(true)
  })

  it('counts a site two labs use for the owner, and a leased-out site for its user', async () => {
    const d = await queryDataCenters(db)
    const anthropic = d.labs.find((l) => l.lab === 'anthropic')!
    const xai = d.labs.find((l) => l.lab === 'xai')!
    // SpaceXAI owns both; Anthropic uses Colossus 2 beside it, and Colossus 1 alone.
    expect(anthropic.names).not.toContain('Colossus 2')
    expect(anthropic.names).toContain('Colossus 1')
    expect(anthropic.elsewhere).toEqual([{ name: 'Colossus 2', mw: 946, labs: ['xai'] }])
    expect(xai.names).toContain('Colossus 2')
    expect(xai.names).not.toContain('Colossus 1')
    expect(xai.elsewhere).toEqual([])
    const counted = d.labs.flatMap((l) => l.names)
    expect(new Set(counted).size).toBe(counted.length)
    // Every site a tracked lab uses at #confident or #likely lands in exactly one lab's total.
    const used = d.site_list.filter((s) =>
      /\b(Anthropic|SpaceXAI|OpenAI|Meta|Alibaba|Mistral AI) #(confident|likely)/.test(s.users),
    )
    for (const s of used) expect(counted).toContain(s.name)
  })

  it('totals every site, whoever owns or uses it, apart from the labs’ rows', async () => {
    const d = await queryDataCenters(db)
    expect(d.sites).toBe(d.site_list.length)
    expect(d.total_mw).toBeCloseTo(
      d.site_list.reduce((n, s) => n + s.mw, 0),
      6,
    )
    const counted = new Set(d.labs.flatMap((l) => l.names))
    expect(d.site_list.some((s) => !counted.has(s.name))).toBe(true)
  })
})
