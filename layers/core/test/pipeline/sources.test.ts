import { describe, expect, test } from 'vitest'

import { fixtureText, manifest } from './fixtures'

// includeSources joins sources.yaml (the include verdicts) to
// fixtures/manifest.json (what was actually fetched). Pure function of both
// texts, so this suite runs it on the committed files exactly as the
// orchestrator would.

const sourcesYaml = fixtureText('sources.yaml')

describe('includeSources', () => {
  test('yields the 46 include-verdict sources in sources.yaml order, keyed by manifest source_id', () => {
    const sources = includeSources(sourcesYaml, manifest.fixtures)
    expect(sources.map((s) => s.source_id)).toEqual([
      'openai-models-md',
      'openai-pricing-md',
      'anthropic-models-md',
      'anthropic-pricing-md',
      'xai-models-md',
      'google-pricing-html',
      'google-models-md',
      'meta-models-md',
      'meta-muse-wonder-md',
      'meta-muse-spark-md',
      'meta-muse-ember-md',
      'meta-pricing-md',
      'mistral-models-md',
      'mistral-pricing-md',
      'deepseek-pricing-md',
      'alibaba-pricing-html',
      'alibaba-models-html',
      'moonshot-models-md',
      'openrouter-models',
      'openrouter-rankings-daily',
      'openai-ashby',
      'anthropic-greenhouse',
      'anthropic-greenhouse-departments',
      'xai-spacex-greenhouse',
      'xai-spacex-greenhouse-departments',
      'mistral-ashby',
      'google-careers',
      'edgar-fts',
      'edgar-fts-openai',
      'edgar-submissions-spcx',
      'edgar-submissions-msft',
      'edgar-submissions-amzn',
      'edgar-submissions-nvda',
      'edgar-submissions-googl',
      'edgar-submissions-meta',
      'edgar-submissions-orcl',
      'edgar-submissions-baba',
      'edgar-companyfacts-spcx',
      'openai-status',
      'openai-status-feed',
      'anthropic-status',
      'google-cloud-status',
      'mistral-status',
      'deepseek-status',
      'deepseek-status-atom',
      'xai-status',
      'openai-misalignment-reports',
    ])
  })

  test('skips a retired source: still registered, never polled', () => {
    const ids = includeSources(sourcesYaml, manifest.fixtures).map((s) => s.source_id)
    expect(ids).not.toContain('xai-greenhouse')
    expect(ids).not.toContain('xai-greenhouse-departments')
    expect(sourcesYaml).toMatch(/^ {2}xai-greenhouse:\n(?: {4}.*\n)*? {4}retired: 2026-12-03$/m)
  })

  test('URLs come from the manifest (the concrete fetch), not the yaml (the template)', () => {
    const byId = new Map(
      includeSources(sourcesYaml, manifest.fixtures).map((s) => [s.source_id, s]),
    )
    // sources.yaml names data.sec.gov/submissions/CIK{n}.json; the manifest
    // records the resolved SPCX fetch.
    expect(byId.get('edgar-submissions-spcx')!.url).toBe(
      'https://data.sec.gov/submissions/CIK0001181412.json',
    )
    // Likewise the full-text query string only exists in the manifest.
    expect(byId.get('edgar-fts')!.url).toBe(
      'https://efts.sec.gov/LATEST/search-index?q=%22Anthropic%22&forms=S-1',
    )
    expect(byId.get('openai-models-md')!.ext).toBe('md')
    expect(byId.get('openai-ashby')!.ext).toBe('json')
    expect(byId.get('google-pricing-html')!.ext).toBe('md')
    expect(byId.get('openai-misalignment-reports')!.ext).toBe('html')
  })

  test('non-include verdicts are skipped; an include source must name a fixture the manifest knows', () => {
    const yaml = [
      'sources:',
      '  a:',
      '    verdict: include',
      '    fixture: fixtures/pricing/xai-models.md',
      '  b:',
      '    verdict: cut — no public feed',
      '    fixture: fixtures/nowhere.json',
      'cik_whitelist:',
      '  SPCX: "0001181412"',
    ].join('\n')
    expect(includeSources(yaml, manifest.fixtures).map((s) => s.source_id)).toEqual([
      'xai-models-md',
    ])

    const noFixture = yaml.replace('    fixture: fixtures/pricing/xai-models.md\n', '')
    expect(() => includeSources(noFixture, manifest.fixtures)).toThrow(
      'sources.yaml include source a has no fixture path',
    )

    const unknownFixture = yaml.replace(
      'fixtures/pricing/xai-models.md',
      'fixtures/pricing/gone.md',
    )
    expect(() => includeSources(unknownFixture, manifest.fixtures)).toThrow(
      'fixtures/manifest.json has no entry for fixture fixtures/pricing/gone.md (a)',
    )
  })

  test('fetch_timeout_s becomes the source’s per-attempt timeout, and only a whole number of seconds is read', () => {
    const yaml = [
      'sources:',
      '  a:',
      '    verdict: include',
      '    fetch_timeout_s: 60 # measured',
      '    fixture: fixtures/pricing/xai-models.md',
    ].join('\n')
    const [source] = includeSources(yaml, manifest.fixtures)
    expect(source).toMatchObject({ source_id: 'xai-models-md', timeout_ms: 60_000 })
    expect(
      includeSources(
        yaml.replace('    fetch_timeout_s: 60 # measured\n', ''),
        manifest.fixtures,
      )[0],
    ).not.toHaveProperty('timeout_ms')
    expect(() => includeSources(yaml.replace('60 # measured', '1.5'), manifest.fixtures)).toThrow(
      'sources.yaml a: fetch_timeout_s must be a whole number of seconds',
    )
  })

  test('the SpaceX departments join waits 60 s an attempt; every other source keeps the default', () => {
    const timed = includeSources(sourcesYaml, manifest.fixtures).filter((s) => s.timeout_ms)
    expect(timed.map((s) => [s.source_id, s.timeout_ms])).toEqual([
      ['xai-spacex-greenhouse-departments', 60_000],
    ])
  })

  test('a yaml with no sources block, or with zero include verdicts, throws rather than fetching nothing', () => {
    expect(() =>
      includeSources('cik_whitelist:\n  SPCX: "0001181412"\n', manifest.fixtures),
    ).toThrow('sources.yaml has no sources block')
    expect(() =>
      includeSources('sources:\n  a:\n    verdict: cut\n    fixture: x\n', manifest.fixtures),
    ).toThrow('sources.yaml yielded zero include sources')
  })
})
