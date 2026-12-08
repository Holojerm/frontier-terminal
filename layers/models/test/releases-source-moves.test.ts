import { describe, expect, it } from 'vitest'

import { releaseEvents } from '../server/utils/terminal-history'
import { preTrackingModels } from '../server/utils/terminal-releases'
import { addedModels } from '../server/pipeline/model-floor'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'

// The 2026-12-07 audit of /releases: Google moving its pricing page from
// ai.google.dev to aistudio.google.com re-listed gemini-2.5-flash and -pro as new
// on 2026-11-05, listed gemini-3.8-live and gemini-3.1-flash-live-preview twice
// (2026-09-15 standard, 2026-11-02 untiered), genie-4 twice (`models/genie-4` on
// 2026-11-19, `genie-4` on 2026-11-20), and dated gpt-6-astra's launch 2026-11-01:
// the day OpenAI's pricing page added an ultrafast tier to a model its models page
// had listed since 2026-09-04. The rows are production's.

type Change = typeof schema.changes.$inferSelect

interface Recorded {
  baseline: string[]
  changes: Change[]
  archived: { provider: string; slug: string; first: string }[]
}
const RECORDED = JSON.parse(fixtureText('fixtures/releases/source-moves.json')) as Recorded
const LOG_FROM = '2026-08-25T22:16:44.993Z'

const sourceIdOf = (url: string) =>
  url.includes('openai.com/api/docs/models')
    ? 'openai-models-md'
    : url.includes('openai.com')
      ? 'openai-pricing-md'
      : url.includes('alibabacloud')
        ? 'alibaba-pricing-html'
        : 'google-pricing-html'

const released = (changes = RECORDED.changes) =>
  releaseEvents(
    changes,
    new Set(RECORDED.baseline),
    sourceIdOf,
    preTrackingModels(RECORDED.archived, LOG_FROM),
  )

describe('releases across a source move', () => {
  it('lists each new model once, on the day any page first listed it', () => {
    const { rows } = released()
    expect(rows.map((r) => [r.model_slug, r.tier, r.first_seen_at.slice(0, 10)])).toEqual([
      ['qwen4-35b-a3b', null, '2026-12-04'],
      ['genie-4', 'standard', '2026-11-19'],
      ['gemini-3.1-flash-live-preview', 'standard', '2026-09-15'],
      ['gemini-3.8-live', 'standard', '2026-09-15'],
      ['gpt-6-astra', null, '2026-09-04'],
    ])
  })

  it('never lists a model the old page already carried at its baseline', () => {
    const slugs = released().rows.map((r) => r.model_slug)
    expect(slugs).not.toContain('gemini-2.5-flash')
    expect(slugs).not.toContain('gemini-2.5-pro')
  })

  it('reads an archived copy of the page as the model being out before tracking began', () => {
    const withoutBaseline = RECORDED.changes.filter(
      (c) => c.id !== 'baseline:model:google:gemini-2.5-flash-native-audio-preview-12-2025',
    )
    const slugs = released(withoutBaseline).rows.map((r) => r.model_slug)
    expect(slugs).not.toContain('gemini-2.5-flash-native-audio-preview-12-2025')
    // Without the archive, the 2026-11-05 aistudio sighting would read as a launch.
    const bare = releaseEvents(withoutBaseline, new Set(RECORDED.baseline), sourceIdOf)
    expect(bare.rows.map((r) => r.model_slug)).toContain(
      'gemini-2.5-flash-native-audio-preview-12-2025',
    )
  })

  it('folds the new page’s untiered row into the old page’s standard one', () => {
    const live = released().rows.find((r) => r.model_slug === 'gemini-3.8-live')!
    expect(live).toMatchObject({
      entity_key: 'model:google:gemini-3.8-live:standard',
      source_url: 'https://ai.google.dev/gemini-api/docs/pricing',
      input_per_mtok: 0.75,
      output_per_mtok: 4.5,
      also_listed_by: ['google-pricing-html'],
    })
  })

  it('reads `models/genie-4` as genie-4 and links the SKU the vendor spelling keys', () => {
    const genie = released().rows.filter((r) => r.model_slug === 'genie-4')
    expect(genie).toHaveLength(1)
    expect(genie[0]).toMatchObject({
      entity_key: 'model:google:genie-4:standard',
      first_seen_at: '2026-11-19T17:01:02.780Z',
      input_per_mtok: 1.5,
      output_per_mtok: 9,
      // The same page under two spellings is not a second source.
      also_listed_by: [],
    })
  })

  it('dates gpt-6-astra from its first listing, not from a tier added two months later', () => {
    const astra = released().rows.filter((r) => r.model_slug === 'gpt-6-astra')
    expect(astra).toHaveLength(1)
    expect(astra[0]).toMatchObject({
      entity_key: 'model:openai:gpt-6-astra',
      first_seen_at: '2026-09-04T03:01:55.822Z',
      source_id: 'openai-models-md',
    })
  })

  it('counts each SKU left out as already listed once', () => {
    // gemini-2.5-flash standard + batch, gemini-2.5-pro standard, the native-audio
    // preview (untiered on the old page, standard on the new: one SKU).
    expect(released().excluded_baseline).toBe(4)
  })
})

describe('the model-floor rule across slug spellings', () => {
  it('groups `models/genie-4` and `genie-4` as one launch', () => {
    const genie = RECORDED.changes
      .filter((c) => c.entity_key.includes('genie-4'))
      .map((c) => ChangeRow.parse(c))
    const groups = addedModels(genie)
    expect(groups.map((g) => [g.slug, g.changes.length])).toEqual([['genie-4', 2]])
  })
})
