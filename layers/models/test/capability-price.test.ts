import { describe, expect, it } from 'vitest'

import eciCsv from '~~/fixtures/recipes/epoch-eci.csv?raw'
import { runRecipes } from '#layers/core/server/recipes/run'
import { fixtureText, raw } from '#layers/core/test/pipeline/fixtures'
import { ok, wipeStore } from '#layers/core/test/pipeline/harness'
import type { SkuPrice } from '#layers/pricing/server/utils/sku-match'
import { EPOCH_ECI, extractEci } from '../server/recipes/epoch-eci'
import { PRICE_SLUG_OVERRIDES, epochModelName } from '../server/utils/capability-price'
import { capabilityRead, queryCapability, type EciModel } from '../server/utils/terminal-capability'
import type { CapabilityRow } from '../shared/types/capability'

// The join from capability rows to the price catalog, over two committed files: Epoch's
// ECI file fetched 2026-12-05 and the price rows frontierterm.com/api/prices listed on
// 2026-12-17, delisted ones included (fixtures/manifest.json). The matching rules are
// tested alone in layers/pricing/test/sku-match.test.ts; this holds them to real names.

const catalog = JSON.parse(
  fixtureText('fixtures/pricing/catalog-skus.2026-12-17.json'),
) as SkuPrice[]

const models: EciModel[] = extractEci(eciCsv, { date: '2026-12-05' }).map((o) => {
  const p = o.payload as Record<string, string | number | null>
  return {
    model: o.key,
    organization: String(p.organization),
    released: String(p.released),
    eci: o.value!,
    ci_low: p.ci_low as number | null,
    ci_high: p.ci_high as number | null,
    group: String(p.group),
    accessibility: String(p.accessibility),
  }
})

const rows = capabilityRead(models, catalog).rows
const row = (model: string): CapabilityRow => {
  const found = rows.find((r) => r.model === model)
  if (!found) throw new Error(`no capability row named ${model}`)
  return found
}
const link = (model: string) => {
  const r = row(model)
  return r.price_key ?? r.price_gap
}

describe('epochModelName', () => {
  it('reads a month in brackets as a snapshot mark, not as part of the name', () => {
    expect(epochModelName('GPT-4o (Nov 2024)')).toMatchObject({
      snapshot: true,
      name: epochModelName('GPT-4o').name,
    })
    expect(epochModelName('Gemini 1.5 Pro (Sept 2024)').snapshot).toBe(true)
    expect(epochModelName('Claude 3.5 Sonnet (October 2024)').snapshot).toBe(true)
    expect(epochModelName('DeepSeek-V2 (MoE-236B, May 2024)')).toMatchObject({
      snapshot: true,
      name: { base: epochModelName('DeepSeek-V2 MoE-236B').name.base },
    })
  })

  it('drops the open model a hosted one serves, and keeps a part of the name', () => {
    expect(epochModelName('Qwen 3.5 Flash (hosted 35B-A3B)').name).toEqual(
      epochModelName('Qwen 3.5 Flash').name,
    )
    expect(epochModelName('Qwen3.8 Max (0902)').name).toMatchObject({ stamp: '0902' })
    expect(epochModelName('Qwen 3.6 Max (Preview)').name).toMatchObject({ staged: true })
    expect(epochModelName('Qwen2.5-Coder (7B)').name.base).toBe(
      epochModelName('Qwen2.5-Coder-7B').name.base,
    )
  })
})

describe('the capability rows’ price link', () => {
  it('sets exactly one of the key and the gap on every row, and a match kind with every key', () => {
    for (const r of rows) {
      expect(r.price_key === null, r.model).toBe(r.price_gap !== null)
      expect(r.price_match === null, r.model).toBe(r.price_key === null)
    }
  })

  it('points every key at a priced standard-tier row of the same lab', () => {
    const byKey = new Map(catalog.map((r) => [r.entity_key, r]))
    for (const r of rows) {
      if (r.price_key === null) continue
      const sku = byKey.get(r.price_key)
      expect(sku, r.model).toBeDefined()
      expect(sku!.provider, r.model).toBe(r.lab)
      expect(sku!.tier === null || sku!.tier === 'standard', r.model).toBe(true)
      expect(sku!.input_per_mtok ?? sku!.output_per_mtok, r.model).not.toBeNull()
    }
  })

  it('never gives one price row to two models', () => {
    const keys = rows.flatMap((r) => (r.price_key ? [r.price_key] : []))
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('counts what it matched, and why the rest have no row', () => {
    const count = (of: (r: CapabilityRow) => string | null) => {
      const out: Record<string, number> = {}
      for (const r of rows) {
        const k = of(r)
        if (k !== null) out[k] = (out[k] ?? 0) + 1
      }
      return out
    }
    expect(rows).toHaveLength(211)
    expect(count((r) => r.price_match)).toEqual({ name: 90, undated: 3, alias: 1, curated: 1 })
    expect(count((r) => r.price_gap)).toEqual({
      open_weights: 57,
      unlisted: 23,
      earlier_release: 16,
      no_price_list: 7,
      unpriced: 7,
      preview: 4,
      no_api: 2,
    })
  })

  // The names an ad hoc join missed (lowercase, brackets and punctuation stripped, 2026-12-16).
  describe('the names a plain normalization missed', () => {
    it('matches the ones the catalog does list', () => {
      expect(row('GPT-5 nano')).toMatchObject({
        price_key: 'model:openai:gpt-5-nano',
        price_match: 'name',
      })
      // Delisted with a price in force and one scheduled for 2027: the one in force.
      expect(link('Gemini 3.7 Flash')).toBe('model:google:gemini-3.7-flash:standard')
      // Meta lists the first release as 1.0; Epoch prints no number.
      expect(link('Muse Ember')).toBe('model:meta:muse-ember-1.0')
      expect(link('Muse Wonder')).toBe('model:meta:muse-wonder-1.0')
      // Google sold these only as previews.
      expect(link('Gemini 3 Flash')).toBe('model:google:gemini-3-flash-preview:standard')
      expect(link('Gemini 3.1 Pro')).toBe('model:google:gemini-3.1-pro-preview:standard')
      expect(link('Claude 3.5 Haiku')).toBe('model:anthropic:claude-haiku-3-5')
      expect(link('Qwen 3.5 Flash (hosted 35B-A3B)')).toBe('model:alibaba:qwen3.5-flash')
    })

    it('says so when the catalog has no row under the name', () => {
      // xAI's list starts at Grok 4.20.
      expect(link('Grok 4 Fast')).toBe('unlisted')
      expect(link('Muse Spark')).toBe('unlisted')
      expect(link('Claude 3 Opus')).toBe('unlisted')
    })
  })

  it('says a lab has no price list we read', () => {
    // Moonshot's page lists its models; the prices are drawn by scripts we don't run.
    expect(catalog.some((r) => r.provider === 'moonshot')).toBe(true)
    for (const r of rows.filter((x) => x.lab === 'moonshot')) {
      expect(r, r.model).toMatchObject({ price_key: null, price_gap: 'no_price_list' })
    }
  })

  it('says a model is open weights the lab doesn’t sell, hosted with no API, or listed unpriced', () => {
    expect(link('Llama 4 Maverick')).toBe('open_weights')
    expect(link('Gemma 3 27B')).toBe('open_weights')
    expect(link('DeepSeek-R1')).toBe('open_weights')
    expect(link('Gemini 2.0 Pro')).toBe('no_api')
    expect(link('gpt-oss-120b')).toBe('unpriced')
    expect(link('o1-mini')).toBe('unpriced')
    // An open model the lab does sell under its name is matched like any other.
    expect(link('Qwen3.6 27B')).toBe('model:alibaba:qwen3.6-27b')
    expect(link('Mistral Large 4')).toBe('model:mistral:mistral-large-4')
  })

  describe('dated and preview snapshots', () => {
    it('gives a snapshot the row dated for it', () => {
      expect(link('GPT-4o (May 2024)')).toBe('model:openai:gpt-4o-2024-05-13')
      expect(link('GPT-4 Turbo (Apr 2024)')).toBe('model:openai:gpt-4-turbo-2024-04-09')
      expect(link('GPT-3.5 Turbo (Jan 2024)')).toBe('model:openai:gpt-3.5-turbo-0125')
      expect(link('GPT-3.5 Turbo (Nov 2023)')).toBe('model:openai:gpt-3.5-turbo-1106')
      expect(link('GPT-4 (Jun 2023)')).toBe('model:openai:gpt-4-0613')
      expect(link('Qwen3.8 Max (0902)')).toBe('model:alibaba:qwen3.8-max-0902')
    })

    it('gives the undated or unversioned row to the newest release, marked as such', () => {
      expect(row('GPT-4o (Nov 2024)')).toMatchObject({
        price_key: 'model:openai:gpt-4o',
        price_match: 'undated',
      })
      expect(row('DeepSeek V4 Pro 0813')).toMatchObject({
        price_key: 'model:deepseek:deepseek-v4-pro',
        price_match: 'undated',
      })
      expect(row('DeepSeek V4.1 Flash 1017')).toMatchObject({
        price_key: 'model:deepseek:deepseek-flash',
        price_match: 'alias',
      })
      expect(row('Gemini 2.5 Flash-Lite (Jun 2025)')).toMatchObject({
        price_key: 'model:google:gemini-2.5-flash-lite:standard',
        price_match: 'undated',
      })
    })

    it('leaves every earlier release of the name without a key', () => {
      for (const model of [
        'GPT-4o (Aug 2024)',
        'GPT-4 (Mar 2023)',
        'GPT-3.5 Turbo (Jun 2023)',
        'DeepSeek-V4-Pro',
        'DeepSeek V4.1 Flash',
        'DeepSeek V4 Flash 0731',
        'DeepSeek-V4-Flash',
        'Gemini 2.5 Flash (Jun 2025)',
        'Qwen 3.8 Max',
      ]) {
        expect(row(model), model).toMatchObject({ price_key: null, price_gap: 'earlier_release' })
      }
      // The newest 2.5 Flash snapshot reaches the undated row, which lists no standard price.
      expect(link('Gemini 2.5 Flash (Sep 2025)')).toBe('unpriced')
    })

    it('never gives a preview the released model’s row', () => {
      expect(link('Mistral Large 4 Preview')).toBe('preview')
      expect(link('Qwen 3.6 Max (Preview)')).toBe('preview')
      expect(link('Grok 4.3 Beta')).toBe('preview')
      expect(link('DeepSeek-V3.2-Exp')).toBe('preview')
      expect(link('o1-preview')).toBe('unpriced')
    })
  })

  describe('adjacent versions of one family', () => {
    it('keeps each on its own row', () => {
      expect(link('GPT-5.4')).toBe('model:openai:gpt-5.4')
      expect(link('GPT-5.5')).toBe('model:openai:gpt-5.5')
      expect(link('Claude Opus 4.5')).toBe('model:anthropic:claude-opus-4-5')
      expect(link('Claude Opus 4.6')).toBe('model:anthropic:claude-opus-4-6')
      expect(link('Claude Opus 5')).toBe('model:anthropic:claude-opus-5')
      expect(link('Qwen3.7-Max')).toBe('model:alibaba:qwen3.7-max')
      expect(link('Grok 4.6')).toBe('model:xai:grok-4.6:standard')
    })

    it('takes no neighbor’s row for a version the catalog doesn’t list', () => {
      // GPT-4.5 and GPT-5.4 are the same tokens out of order; the catalog lists gpt-5.4
      // priced and gpt-4.5-preview without a price.
      expect(link('GPT-4.5')).toBe('unpriced')
      // The catalog has qwen-max, qwen3.7-max and qwen4-max, and no qwen3-max.
      expect(link('Qwen3-Max')).toBe('earlier_release')
      expect(link('Qwen2.5-Max')).toBe('earlier_release')
      // Muse Spark 1.1 to 1.3 are listed; the first release isn't.
      expect(link('Muse Spark')).toBe('unlisted')
      expect(link('Gemini 3 Pro')).toBe('unlisted')
      expect(link('Claude 3.7 Sonnet')).toBe('unlisted')
      expect(link('Grok 4')).toBe('unlisted')
    })
  })

  describe('the curated overrides', () => {
    it('each resolves to a priced row of the catalog, for a model on the index', () => {
      const entries = Object.entries(PRICE_SLUG_OVERRIDES)
      expect(entries.length).toBeGreaterThan(0)
      for (const [name, slug] of entries) {
        const [lab, model] = [name.slice(0, name.indexOf(':')), name.slice(name.indexOf(':') + 1)]
        const r = row(model)
        expect(r.lab, name).toBe(lab)
        expect(r.price_match, name).toBe('curated')
        expect(catalog.find((c) => c.entity_key === r.price_key)?.model_slug, name).toBe(slug)
      }
    })

    it('reads Grok 4.20 from the reasoning slug', () => {
      expect(link('Grok 4.20')).toBe('model:xai:grok-4.20-0309-reasoning:standard')
    })
  })
})

describe('queryCapability with a price catalog in the store', () => {
  const at = new Date('2026-12-05T06:00:00Z')
  const stamp = { source_url: 'https://example.com/pricing', fetched_at: at.toISOString() }
  const entity = (model_slug: string, input: number, output: number) => ({
    source_id: 'test-pricing',
    entity_key: `model:openai:${model_slug}`,
    entity_type: 'model',
    provider: 'openai',
    content_hash: model_slug,
    payload: JSON.stringify({ model_slug, input_per_mtok: input, output_per_mtok: output }),
    snapshot_id: 'snap',
    first_seen_at: at.toISOString(),
    ...stamp,
  })

  it('joins the current rows and the delisted ones the change log keeps', async () => {
    await wipeStore(schema.recipeObservations, schema.recipeRuns)
    await runRecipes(db, { raw, fetcher: async () => ok(eciCsv), now: () => at }, [EPOCH_ECI])
    await db.insert(schema.entities).values([entity('gpt-5.5', 5, 30)])
    await db.insert(schema.changes).values({
      id: 'removed-gpt-5',
      entity_key: 'model:openai:gpt-5',
      entity_type: 'model',
      provider: 'openai',
      change_type: 'removed',
      before_json: JSON.stringify({
        model_slug: 'gpt-5',
        input_per_mtok: 1.25,
        output_per_mtok: 10,
      }),
      after_json: null,
      detected_at: at.toISOString(),
      ...stamp,
    })

    const data = await queryCapability(
      db,
      queryContext(fixtureText('sources.yaml'), null, () => at),
    )
    const of = (model: string) => data.rows.find((r) => r.model === model)!
    expect(of('GPT-5.5')).toMatchObject({ price_key: 'model:openai:gpt-5.5', price_match: 'name' })
    expect(of('GPT-5')).toMatchObject({ price_key: 'model:openai:gpt-5', price_match: 'name' })
    expect(of('GPT-5.4')).toMatchObject({ price_key: null, price_gap: 'unlisted' })
    // A lab with no priced row in the store has no price list we read.
    expect(of('Claude Opus 5')).toMatchObject({ price_key: null, price_gap: 'no_price_list' })
    expect(data.price_method).toContain('price_key')
    // The lab summaries carry the same rows.
    expect(data.labs.find((l) => l.lab === 'openai')!.best.price_gap).not.toBeUndefined()
  })
})
