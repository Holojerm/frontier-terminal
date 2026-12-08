import { describe, expect, it } from 'vitest'

import { RECIPES } from '#server/registries/recipes'
import { fixtureText, manifest } from '#layers/core/test/pipeline/fixtures'

// The UI reads caveats straight out of sources.yaml. These tests pin that
// the narrow reader recovers the audit's words intact, and that the one
// hand-kept map (labels) cannot silently fall behind the registry.

const yaml = fixtureText('sources.yaml')
const registry = readSourceRegistry(yaml)
const byId = Object.fromEntries(registry.sources.map((s) => [s.source_id, s]))

describe('readSourceRegistry', () => {
  it('yields exactly the include sources the pipeline fetches, by fixture id, plus the retired', () => {
    const pipelineIds = includeSources(yaml, manifest.fixtures)
      .map((s) => s.source_id)
      .sort()
    const polled = registry.sources.filter((s) => s.retired === null)
    expect(polled.map((s) => s.source_id).sort()).toEqual(pipelineIds)
    // A retired source is no longer fetched; it stays registered so its stored
    // rows keep their label, caveat and rights.
    expect(
      registry.sources.filter((s) => s.retired !== null).map((s) => [s.source_id, s.retired]),
    ).toEqual([
      ['xai-greenhouse', '2026-12-03'],
      ['xai-greenhouse-departments', '2026-12-03'],
    ])
    // The one id sources.yaml spells differently from the manifest.
    expect(byId['edgar-submissions-spcx']!.yaml_id).toBe('edgar-submissions')
  })

  it('recovers folded caveats whole, in the audit’s words', () => {
    const xai = byId['xai-spacex-greenhouse']!.caveat!
    expect(xai).toContain('labels Program "SpaceXSI": 376 of 3,277 on 2026-12-03')
    expect(xai).toContain('X Money and X Developer Platform roles are counted')
    expect(xai).not.toContain('\n')
    // The retired board keeps its own caveat, the blend it read, for reads before the switch.
    const old = byId['xai-greenhouse']!.caveat!
    expect(old).toMatch(/^Retired 2026-12-03\./)
    expect(old).toContain('Every row carries company_name "SpaceXAI"')
    expect(byId['xai-greenhouse-departments']!.caveat).toContain('they do not prove none is')

    expect(byId['openrouter-models']!.caveat).toContain('never source of record')
    expect(byId['openai-models-md']!.caveat).toContain('Cloudflare-403')
    // A single-line caveat and a null one.
    expect(byId['anthropic-models-md']!.caveat).toBe(
      'Catalog fields (context window, cutoff); pair with anthropic-pricing-md for prices.',
    )
    expect(byId['anthropic-greenhouse-departments']!.caveat).toBeNull()
  })

  it('carries axis, provider, url and verdict per source', () => {
    expect(byId['google-pricing-html']).toMatchObject({
      axis: 'pricing-catalog',
      provider: 'google',
      url: 'https://aistudio.google.com/docs/pricing.md',
    })
    expect(byId['google-pricing-html']!.verdict).toMatch(/^include/)
    expect(byId['edgar-fts']).toMatchObject({ axis: 'sec', provider: 'all' })
    expect(byId['openrouter-models']!.axis).toBe('pricing-cross-check')
    expect(byId['google-cloud-status']).toMatchObject({ axis: 'status', provider: 'google' })
    expect(byId['google-cloud-status']!.caveat).toContain('equals "Vertex AI"')
    expect(byId['openrouter-rankings-daily']).toMatchObject({
      axis: 'demand-share',
      provider: 'all',
      license: 'CC BY 4.0 (openrouter.ai/docs/cookbook/administration/data-api, read Sep 8, 2026)',
      citation:
        'Source: OpenRouter (openrouter.ai/rankings), as of {meta.as_of}. Licensed under CC BY 4.0.',
    })
    expect(byId['openai-models-md']!.license).toBeNull()
    expect(byId['meta-pricing-md']).toMatchObject({
      axis: 'pricing-catalog',
      provider: 'meta',
      url: 'https://dev.meta.ai/docs/pricing-rate-limits.md',
    })
  })

  it('lists the deliberate cuts with their reasons', () => {
    const meta = registry.cuts.find((c) => c.id === 'meta-hiring')!
    expect(meta.verdict).toContain('no public feed')
    expect(meta.reason).toContain('Collection of data on Facebook through automated means')
    const status = registry.cuts.find((c) => c.id === 'meta-status')!
    expect(status.reason).toContain('current state')
    expect(registry.cuts.map((c) => c.id)).toEqual([
      'artificial-analysis',
      'lmarena',
      'compute-deals',
      'anthropic-disclosures',
      'google-disclosures',
      'xai-disclosures',
      'meta-hiring',
      'meta-status',
      'meta-disclosures',
      'mistral-disclosures',
      'deepseek-hiring',
      'deepseek-disclosures',
      'alibaba-hiring',
      'alibaba-status',
      'alibaba-disclosures',
      'moonshot-pricing',
      'moonshot-hiring',
      'moonshot-status',
      'moonshot-disclosures',
      'gpu-runpod',
      'gpu-aws',
      'gpu-vultr',
      'gpu-jarvislabs',
      'gpu-scaleway',
      'gpu-fluidstack-hyperbolic',
      'gpu-aggregators',
      'vscode-marketplace',
      'open-vsx',
      'github-commit-search',
      'kalshi',
      'polymarket',
      'google-rate-limits',
      'mistral-rate-limits',
      'xai-pay-bands',
      'mistral-pay-bands',
      'alphabet-anthropic-stake',
      'anthropic-newsroom',
      'xai-newsroom',
      'ornn-compute-index',
      'aws-capacity-blocks',
      'gpu-spot-history',
      'gpu-aws-spot',
      'vercel-ai-gateway',
      'opencode-data',
      'vllm-telemetry',
      'inferencex',
      'gpu-stock-status',
      'power-site-press',
      'power-site-unread',
      'mops-monthly-revenue-history',
      'taiwan-ir-revenue-pages',
      'census-hs-847150',
      'call-webcast-players',
      'call-ir-sites-blocked',
      'finra-trace',
      'ice-bofa-oas',
      'dtcc-ppd',
    ])
  })

  it('carries an audit entry for every recipe in the registry, at the URL each fetches', () => {
    // No exemptions: a recipe with no entry has no terms reading or rights,
    // and /contact would list it under no licence group.
    const audited = new Map(registry.recipes.map((r) => [r.recipe_id, r]))
    for (const recipe of RECIPES) {
      const entry = audited.get(recipe.id)
      expect(entry, recipe.id).toBeDefined()
      expect(entry!.verdict).toMatch(/^include/)
      expect(entry!.terms, recipe.id).toBeTruthy()
      expect(entry!.rights, recipe.id).not.toBeNull()
      const url = recipe.url({ now: new Date('2026-11-07T00:00:00Z'), newest: null })
      // A URL that carries the run's dates is registered as a template on the same host.
      if (entry!.url.includes('{'))
        expect(new URL(entry!.url).host, recipe.id).toBe(new URL(url).host)
      else expect(entry!.url, recipe.id).toBe(url)
    }
    expect([...audited.keys()].sort()).toEqual(RECIPES.map((r) => r.id).sort())
  })

  it('records the terms reading and the licensing stance for every source and audited recipe', () => {
    // A fund's compliance review asks this per source; a source registered
    // without it would ship data nobody has checked the right to serve.
    for (const s of registry.sources) {
      expect(s.terms, s.yaml_id).toMatch(/robots\.txt/)
      expect(s.rights, s.yaml_id).not.toBeNull()
    }
    for (const r of registry.recipes) expect(r.rights, r.recipe_id).not.toBeNull()
    expect(byId['openrouter-rankings-daily']!.rights).toBe('upstream')
    expect(byId['openrouter-rankings-daily']!.terms).toContain('competing free API')
    const recipeRights = Object.fromEntries(registry.recipes.map((r) => [r.recipe_id, r.rights]))
    expect(recipeRights['ramp-ai-index']).toBe('not-cleared')
    // A publisher's own facts under terms that restrict reading: licensable, disclosed.
    expect(byId['openai-pricing-md']!.rights).toBe('restricted')
    expect(byId['anthropic-pricing-md']!.rights).toBe('restricted')
    expect(recipeRights['limits-anthropic']).toBe('restricted')
    // Another party's copy, a publisher's own words, an unreadable robots.txt: still not cleared.
    expect(byId['openrouter-models']!.rights).toBe('not-cleared')
    expect(byId['openai-misalignment-reports']!.rights).toBe('not-cleared')
    expect(byId['mistral-status']!.rights).toBe('not-cleared')
    for (const s of registry.sources) {
      if (s.rights === 'restricted') expect(s.terms, s.yaml_id).toMatch(/Restricted:|Same terms/)
    }
    // The Cloudflare thesis's recipes, which predate the block.
    expect(recipeRights).toMatchObject({
      'sec-revenue-net': 'ours',
      'sec-revenue-akam': 'ours',
      'sec-revenue-fsly': 'ours',
      'npm-wrangler': 'upstream',
      'greenhouse-cloudflare': 'ours',
      'cloudflare-changelog-ai': 'not-cleared',
    })
    // The track record's newsroom feeds, and GDELT, which is queried per alert.
    expect(recipeRights).toMatchObject({
      'newsroom-openai': 'not-cleared',
      'newsroom-google-deepmind': 'ours',
      'newsroom-meta': 'not-cleared',
      'newsroom-mistral': 'ours',
    })
    expect(registry.track_record).toEqual([
      expect.objectContaining({ id: 'gdelt-gkg', rights: 'upstream', verdict: 'include' }),
    ])
    expect(registry.track_record[0]!.terms).toContain('unrestricted use for')
    expect(() =>
      readSourceRegistry(yaml.replace('    rights: ours\n', '    rights: ours-ish\n')),
    ).toThrow(/unknown rights ours-ish/)
  })

  it('fails loudly on a file with no sources block', () => {
    expect(() => readSourceRegistry('cut:\n  x:\n    verdict: cut\n')).toThrow(
      'zero include sources',
    )
  })
})

describe('labels', () => {
  it('every include source has a label, so the registry cannot outgrow the map unnoticed', () => {
    for (const source of registry.sources) {
      expect(SOURCE_LABELS[source.source_id], source.source_id).toBeDefined()
    }
    for (const id of Object.keys(SOURCE_LABELS)) {
      expect(byId[id], `label for unknown source ${id}`).toBeDefined()
    }
  })

  it('names an unlabeled source by its id rather than throwing', () => {
    expect(labelOf('something-new')).toEqual({ label: 'something-new', role: 'primary' })
    expect(labelOf('openrouter-models').role).toBe('cross-check')
  })
})
