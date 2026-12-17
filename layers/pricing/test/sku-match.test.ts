import { describe, expect, it } from 'vitest'

import {
  matchSku,
  modelMatcher,
  modelName,
  slugTokens,
  unversionedTokens,
  type ModelAsk,
  type SkuPrice,
} from '../server/utils/sku-match'

// The SKU matcher two joins share: the implied spend asks with an OpenRouter permaslug
// (matchSku), the capability rows with a model's name (modelMatcher). Pure functions over a
// handful of typed rows; the capability join over the committed catalog is in
// layers/models/test/capability-price.test.ts.

const sku = (
  provider: SkuPrice['provider'],
  model_slug: string,
  input: number | null,
  output: number | null,
  extra: Partial<SkuPrice> = {},
): SkuPrice => ({
  entity_key: `model:${provider}:${model_slug}${extra.tier ? `:${extra.tier}` : ''}`,
  provider,
  model_slug,
  tier: null,
  input_per_mtok: input,
  output_per_mtok: output,
  effective_from: null,
  source_url: 'https://platform.claude.com/docs/en/about-claude/pricing.md',
  fetched_at: '2026-09-09T06:00:00Z',
  ...extra,
})

describe('slugTokens', () => {
  it.each([
    ['claude-4.5-haiku-20251001', 'claude-haiku-4-5'],
    ['gpt-5.6-sol-20260709', 'gpt-5.6-sol'],
    ['gpt-5-mini-2025-08-07', 'gpt-5-mini'],
    ['grok-4.6-20260810', 'grok-4.6'],
    ['gemini-2.5-flash-lite', 'gemini-2.5-flash-lite'],
    ['minimax-m2.7-20260318:free', 'minimax-m2.7'],
  ])('%s and %s read as one model', (a, b) => {
    expect(slugTokens(a)).toBe(slugTokens(b))
  })

  // Sorted as one bag, `gpt-4.5` and `gpt-5.4` were the same tokens: the numbers are the
  // version, so they keep the order they are written in.
  it('keeps the numbers in order, so a version never reads as its transposition', () => {
    expect(slugTokens('gpt-4.5')).not.toBe(slugTokens('gpt-5.4'))
    expect(slugTokens('claude-opus-4-5')).not.toBe(slugTokens('claude-5.4-opus'))
    expect(slugTokens('claude-4.5-opus')).toBe(slugTokens('claude-opus-4-5'))
  })

  it('reads a number glued to a word as its own token, and leaves a one-letter name whole', () => {
    expect(slugTokens('qwen3.8-max')).toBe(slugTokens('qwen-3.8-max'))
    expect(slugTokens('o3')).not.toBe(slugTokens('o-3'))
    expect(slugTokens('qwen3.6-35b-a3b')).not.toBe(slugTokens('qwen3.6-35b-a-3b'))
  })

  it('does not conflate a lite with its base or a pro with its preview', () => {
    expect(slugTokens('gemini-2.5-flash-lite')).not.toBe(slugTokens('gemini-2.5-flash'))
    expect(slugTokens('gemini-3.1-pro-preview')).not.toBe(slugTokens('gemini-3.1-pro'))
  })
})

describe('matchSku', () => {
  const catalog = [
    sku('anthropic', 'claude-haiku-4-5', null, null, {
      source_url: 'https://platform.claude.com/docs/en/models/overview.md',
    }),
    sku('anthropic', 'claude-haiku-4-5', 1, 5),
    sku('anthropic', 'claude-haiku-4-5', 0.5, 2.5, { tier: 'batch' }),
    sku('google', 'gemini-2.5-flash', 0.3, 2.5, { tier: 'standard' }),
    sku('google', 'gemini-2.5-flash', 0.6, 5, { tier: 'standard', effective_from: '2027-01-01' }),
  ]

  it('prefers the priced, standard-tier, current row when a slug is listed more than once', () => {
    expect(matchSku('anthropic', 'claude-4.5-haiku-20251001', catalog)!.entity_key).toBe(
      'model:anthropic:claude-haiku-4-5',
    )
    expect(matchSku('google', 'gemini-2.5-flash', catalog)).toMatchObject({
      input_per_mtok: 0.3,
      effective_from: null,
    })
  })

  it('never crosses labs and returns null for an unlisted slug', () => {
    expect(matchSku('openai', 'claude-4.5-haiku-20251001', catalog)).toBeNull()
    expect(matchSku('anthropic', 'claude-mythos-9', catalog)).toBeNull()
  })

  // DeepSeek's price page lists `deepseek-flash` and `deepseek-v4-pro`; OpenRouter ranks
  // dated releases (production, 2026-12-07: 1% of DeepSeek tokens priced before this).
  describe('an unversioned vendor alias', () => {
    const deepseek = [
      sku('deepseek', 'deepseek-flash', 0.3, 1.2),
      sku('deepseek', 'deepseek-flash', 0.15, 0.6, { tier: 'off_peak' }),
      sku('deepseek', 'deepseek-v4-pro', 1.32, 3.96),
      sku('alibaba', 'qwen-flash', 0.05, 0.4),
      sku('alibaba', 'qwen3.7-flash', 0.03, 0.13),
      sku('alibaba', 'qwen3.6-35b-a3b', 0.375, 2.25),
    ]

    it('prices every dated release the alias serves, at the standard tier', () => {
      for (const slug of [
        'deepseek-v4.1-flash-20261017',
        'deepseek-v4.1-flash-20260910',
        'deepseek-v4-flash-20260731',
      ]) {
        expect(matchSku('deepseek', slug, deepseek)).toMatchObject({
          entity_key: 'model:deepseek:deepseek-flash',
          input_per_mtok: 0.3,
        })
      }
    })

    it('still prefers a row that spells the model', () => {
      expect(matchSku('deepseek', 'deepseek-v4-pro-20260813', deepseek)!.entity_key).toBe(
        'model:deepseek:deepseek-v4-pro',
      )
      expect(matchSku('alibaba', 'qwen3.7-flash', deepseek)!.entity_key).toBe(
        'model:alibaba:qwen3.7-flash',
      )
    })

    it('never lends one version’s price to another, nor drops a size', () => {
      // qwen3.8-flash is unlisted: the alias qwen-flash prices it, never qwen3.7-flash.
      expect(matchSku('alibaba', 'qwen3.8-flash-20260826', deepseek)!.entity_key).toBe(
        'model:alibaba:qwen-flash',
      )
      expect(matchSku('alibaba', 'qwen3.6-27b', deepseek)).toBeNull()
      expect(matchSku('deepseek', 'deepseek-v4.1-pro-max', deepseek)).toBeNull()
    })

    it('reads versions off the words they are glued to and leaves sizes alone', () => {
      expect(unversionedTokens('deepseek-v4.1-flash-20261017')).toBe('deepseek flash')
      expect(unversionedTokens('qwen3.8-flash')).toBe('flash qwen')
      expect(unversionedTokens('qwen3.6-35b-a3b')).toBe('35b a3b qwen')
    })
  })
})

// A capability row asks by name. The catalog rows are the shapes production lists
// (frontierterm.com/api/prices, 2026-12-17), cut to the ones each rule turns on.
describe('modelMatcher', () => {
  const catalog = [
    sku('openai', 'gpt-5.4', 2.5, 15),
    sku('openai', 'gpt-5.4', 1.25, 7.5, { tier: 'batch' }),
    sku('openai', 'gpt-5.5', 5, 30),
    sku('openai', 'gpt-4.5-preview', null, null, { removed: true }),
    sku('openai', 'gpt-4o', 2.5, 10),
    sku('openai', 'gpt-4o-2024-05-13', 5, 15, { removed: true }),
    sku('openai', 'gpt-4-0613', 30, 60, { removed: true }),
    sku('openai', 'gpt-4', null, null, { removed: true }),
    sku('openai', 'gpt-oss-120b', null, null),
    sku('google', 'gemini-3-flash-preview', 0.5, 3, { tier: 'standard' }),
    sku('google', 'gemini-2.5-flash', null, null, { tier: 'standard' }),
    sku('google', 'gemini-2.5-flash', 0.15, 1.25, { tier: 'batch', removed: true }),
    sku('google', 'gemini-3.7-flash', 0.75, 3.75, { tier: 'standard', removed: true }),
    sku('google', 'gemini-3.7-flash', 1.5, 7.5, {
      tier: 'standard',
      removed: true,
      effective_from: '2027-01-01',
    }),
    sku('meta', 'muse-ember-1.0', 0.1, 0.5),
    sku('meta', 'muse-ember-1.1', 0.1, 0.5),
    sku('meta', 'muse-spark-1.1', 0.5, 2),
    sku('mistral', 'mistral-large-4', 0.7, 2.1),
    sku('deepseek', 'deepseek-flash', 0.3, 1.2),
    sku('deepseek', 'deepseek-v4-pro', 1.32, 3.96),
    sku('alibaba', 'qwen-max', 1.6, 6.4),
    sku('alibaba', 'qwen3.7-max', 1.2, 6),
    sku('alibaba', 'qwen3.7-max-preview', 1.2, 6),
    sku('alibaba', 'qwen3.8-max', 2, 6),
    sku('alibaba', 'qwen3.8-max-0902', 2, 6),
  ]
  const match = modelMatcher(catalog)
  const ask = (
    provider: ModelAsk['provider'],
    name: string,
    more: Partial<ModelAsk> = {},
  ): ModelAsk => ({
    provider,
    name: modelName(name),
    released: null,
    snapshot: false,
    newest: true,
    newestOfLine: true,
    ...more,
  })
  const key = (a: ModelAsk) => match(a).sku?.entity_key ?? match(a).miss

  it('matches a name to the standard-tier row that spells it, whatever the punctuation', () => {
    expect(match(ask('openai', 'GPT-5.4'))).toMatchObject({
      sku: { entity_key: 'model:openai:gpt-5.4', input_per_mtok: 2.5 },
      kind: 'name',
    })
    expect(key(ask('alibaba', 'Qwen3.7-Max'))).toBe('model:alibaba:qwen3.7-max')
    expect(key(ask('alibaba', 'Qwen 3.7 Max'))).toBe('model:alibaba:qwen3.7-max')
  })

  it('never lends one version’s row to another', () => {
    // Adjacent versions of one family: 5.6 is not listed, and takes neither neighbor.
    expect(key(ask('openai', 'GPT-5.6'))).toBe('unlisted')
    // The transposition a sorted bag read as equal: GPT-4.5 is not GPT-5.4.
    expect(key(ask('openai', 'GPT-4.5'))).toBe('unpriced')
    expect(match(ask('openai', 'GPT-4.5')).sku).toBeNull()
    // Qwen 3.6 Max has no row; 3.7's row and 3.7's preview are not it, and with a later Max
    // on the index the unversioned qwen-max is not its either.
    expect(key(ask('alibaba', 'Qwen 3.6 Max', { newestOfLine: false }))).toBe('earlier')
    expect(key(ask('alibaba', 'Qwen 3.6 Max Preview'))).toBe('preview')
    // Muse Spark printed no number: only a 1.0 row is it, and 1.1 is another release.
    expect(key(ask('meta', 'Muse Spark'))).toBe('unlisted')
    expect(key(ask('openai', 'Claude Opus 4.5'))).toBe('unlisted')
  })

  it('gives a snapshot the row stamped or dated for it', () => {
    expect(
      key(ask('openai', 'GPT-4o', { snapshot: true, released: '2024-05-13', newest: false })),
    ).toBe('model:openai:gpt-4o-2024-05-13')
    expect(
      key(ask('openai', 'GPT-4', { snapshot: true, released: '2023-06-13', newest: true })),
    ).toBe('model:openai:gpt-4-0613')
    expect(match(ask('alibaba', 'Qwen3.8 Max 0902', { released: '2026-09-01' }))).toMatchObject({
      sku: { entity_key: 'model:alibaba:qwen3.8-max-0902' },
      kind: 'name',
    })
  })

  it('gives the undated row to the newest release under the name, and to no earlier one', () => {
    expect(
      match(ask('openai', 'GPT-4o', { snapshot: true, released: '2024-11-20' })),
    ).toMatchObject({ sku: { entity_key: 'model:openai:gpt-4o' }, kind: 'undated' })
    expect(
      key(ask('openai', 'GPT-4o', { snapshot: true, released: '2024-08-06', newest: false })),
    ).toBe('earlier')
    // DeepSeek's page says deepseek-v4-pro now serves the 0813 snapshot.
    expect(
      match(ask('deepseek', 'DeepSeek V4 Pro 0813', { released: '2026-08-13' })),
    ).toMatchObject({ sku: { entity_key: 'model:deepseek:deepseek-v4-pro' }, kind: 'undated' })
    expect(key(ask('deepseek', 'DeepSeek-V4-Pro', { released: '2026-04-24', newest: false }))).toBe(
      'earlier',
    )
    // The 0902 snapshot has its own row, so the undated one is not handed down to the
    // release before it.
    expect(key(ask('alibaba', 'Qwen 3.8 Max', { released: '2026-08-02', newest: false }))).toBe(
      'earlier',
    )
  })

  it('never gives a preview the released model’s row, and takes a preview-only row as the model', () => {
    expect(key(ask('mistral', 'Mistral Large 4 Preview'))).toBe('preview')
    expect(key(ask('mistral', 'Mistral Large 4'))).toBe('model:mistral:mistral-large-4')
    expect(key(ask('alibaba', 'Qwen 3.7 Max Preview'))).toBe('model:alibaba:qwen3.7-max-preview')
    // Google sold Gemini 3 Flash only as a preview: that row is the model.
    expect(match(ask('google', 'Gemini 3 Flash'))).toMatchObject({
      sku: { entity_key: 'model:google:gemini-3-flash-preview:standard' },
      kind: 'name',
    })
  })

  it('reads a name with no number as the 1.0 row', () => {
    expect(key(ask('meta', 'Muse Ember'))).toBe('model:meta:muse-ember-1.0')
    expect(key(ask('meta', 'Muse Ember 1.1'))).toBe('model:meta:muse-ember-1.1')
  })

  it('gives an unversioned alias to the newest release of the line only', () => {
    expect(
      match(ask('deepseek', 'DeepSeek V4.1 Flash 1017', { released: '2026-10-17' })),
    ).toMatchObject({ sku: { entity_key: 'model:deepseek:deepseek-flash' }, kind: 'alias' })
    expect(
      key(ask('deepseek', 'DeepSeek V4.1 Flash', { newest: false, newestOfLine: false })),
    ).toBe('earlier')
    expect(key(ask('deepseek', 'DeepSeek-V4-Flash', { newestOfLine: false }))).toBe('earlier')
    // Qwen3-Max has no row of its own, and qwen-max is not its to take while a later Max exists.
    expect(key(ask('alibaba', 'Qwen3-Max', { newestOfLine: false }))).toBe('earlier')
  })

  it('says a model is listed without a price, and keeps to the standard tier', () => {
    expect(key(ask('openai', 'gpt-oss-120b'))).toBe('unpriced')
    // Only the batch row of gemini-2.5-flash carries a price.
    expect(key(ask('google', 'Gemini 2.5 Flash', { snapshot: true }))).toBe('unpriced')
    // Of a price in force and one scheduled, the one in force.
    expect(match(ask('google', 'Gemini 3.7 Flash')).sku).toMatchObject({
      input_per_mtok: 0.75,
      effective_from: null,
    })
  })
})
