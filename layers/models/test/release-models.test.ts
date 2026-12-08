import { describe, expect, it } from 'vitest'

import { releaseModels } from '../shared/utils/release-models'
import type { ReleaseView } from '../shared/types/releases'
import type { CapabilityRow } from '../shared/types/capability'

const row = (
  slug: string,
  tier: string | null,
  seen: string,
  price: [number, number] | null = [1, 2],
  key = `model:openai:${slug}${tier ? `:${tier}` : ''}`,
  provider: ReleaseView['provider'] = 'openai',
): ReleaseView => ({
  change_id: `${key}|${seen}`,
  entity_key: key,
  source_id: 'openai-pricing-md',
  provider,
  model_slug: slug,
  tier,
  context_window: null,
  first_seen_at: seen,
  input_per_mtok: price?.[0] ?? null,
  cached_input_per_mtok: null,
  output_per_mtok: price?.[1] ?? null,
  notes: null,
  also_listed_by: [],
  source_url: 'https://example.com',
  fetched_at: seen,
})

const score = (model: string, lab: CapabilityRow['lab'], eci: number) =>
  ({ model, lab, eci, released: '2026-11-17', organization: '' }) as CapabilityRow

const date = (iso: string) => iso

describe('releaseModels', () => {
  it('folds tiers, scheduled prices and page moves into one model dated by its first entry', () => {
    const models = releaseModels(
      [
        row('gpt-6.2-astra', 'batch', '2026-11-18'),
        row('gpt-6.2-astra', 'ultrafast', '2026-11-18', [24, 120]),
        row(
          'gpt-6.2-astra',
          'ultrafast',
          '2026-11-18',
          [48, 240],
          'model:openai:gpt-6.2-astra:ultrafast@2027-03-01',
        ),
        row('gpt-6.2-astra', null, '2026-11-17', null),
        row(
          'models/genie-4',
          'standard',
          '2026-11-19',
          [3, 4],
          'model:google:models/genie-4:standard',
          'google',
        ),
        row('genie-4', 'standard', '2026-11-20', [3, 4], 'model:google:genie-4:standard', 'google'),
      ],
      [score('GPT-6.2 Astra', 'openai', 171.38)],
      date,
    )
    expect(models.map((m) => m.model)).toEqual(['genie-4', 'gpt-6.2-astra'])
    const astra = models[1]!
    expect(astra.first_seen_at).toBe('2026-11-17')
    expect(astra.lead.tier).toBe('batch')
    expect(astra.capability?.eci).toBe(171.38)
    expect(astra.tiers.map((t) => t.label)).toEqual([
      'Ultrafast',
      'Ultrafast, from 2027-03-01',
      'Listed',
    ])
    expect(models[0]!.tiers).toEqual([])
    expect(models[0]!.capability).toBeNull()
  })

  it('reads a prompt-length band in the slug as a tier of the model', () => {
    const models = releaseModels(
      [
        row(
          'claude-haiku-5-5',
          null,
          '2026-10-07',
          [1, 5],
          'model:anthropic:claude-haiku-5-5',
          'anthropic',
        ),
        row(
          'claude-haiku-5-5-(for-prompts-over-100,000-tokens)',
          null,
          '2026-10-07',
          [2, 10],
          'k2',
          'anthropic',
        ),
      ],
      [score('Claude Haiku 5.5', 'anthropic', 160.08)],
      date,
    )
    expect(models).toHaveLength(1)
    expect(models[0]!.lead_label).toBeNull()
    expect(models[0]!.tiers[0]!.label).toBe('Listed, prompts over 100,000 tokens')
    expect(models[0]!.capability?.eci).toBe(160.08)
  })

  it('matches a versioned slug to the name Epoch gives without the version', () => {
    const [m] = releaseModels(
      [row('muse-ember-1.0', null, '2026-11-09', [1, 1], 'model:meta:muse-ember-1.0', 'meta')],
      [score('Muse Ember', 'meta', 158.14)],
      date,
    )
    expect(m!.capability?.model).toBe('Muse Ember')
  })
})
