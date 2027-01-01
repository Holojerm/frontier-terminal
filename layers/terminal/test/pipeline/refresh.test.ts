import { env } from 'cloudflare:test'
import { eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'

import { MAX_UNJOINED_JOBS } from '../../../talent/server/pipeline/parsers/hiring/common'
import { describeError, runRefresh, type RefreshDeps } from '../../../core/server/pipeline/refresh'
import { sourceIdsForScope } from '../../../core/server/pipeline/scopes'
import {
  fixtureFetcher,
  fixtureText,
  manifest,
  raw,
  xaiJobsWithout,
  ftsWithNewHits,
  REMOVED_XAI_JOB,
  SPCX_CIK,
  xaiRepriced,
} from '#layers/core/test/pipeline/fixtures'
import { indexPage } from '../../../models/test/pipeline/misalignment-index'
import { wipeStore } from '#layers/core/test/pipeline/harness'

// The refresh end-to-end against the real D1 and R2 test bindings, driven by
// a fetcher that serves the committed fixtures (edited in place for the
// change scenarios). No network anywhere in this file.

const sourcesYaml = fixtureText('sources.yaml')
const ALL = includeSources(sourcesYaml, manifest.fixtures)
const ALL_IDS = ALL.map((s) => s.source_id)
const urlOf = (id: string) => ALL.find((s) => s.source_id === id)!.url

const rawKeys = async () => (await env.BLOB.list({ prefix: 'raw/' })).objects.map((o) => o.key)

// A clock that advances one second per read, so every snapshot id is unique
// and every fetched_at is a value the test chose.
let tick = Date.parse('2026-09-07T10:00:00Z')
const now = () => new Date((tick += 1000))

function deps(fetcher: SourceFetcher): RefreshDeps {
  return { db, raw, fetcher, sourcesYaml, now }
}

const run = (scope: PollScope, ids: readonly string[], fetcher = fixtureFetcher()) =>
  runRefresh(deps(fetcher), scope, ids)

/** OpenAI's JSON incident feed and the RSS side its lane joins. */
const OPENAI_STATUS = ['openai-status', 'openai-status-feed'] as const

const rows = {
  snapshots: () => db.select().from(schema.snapshots),
  entities: () => db.select().from(schema.entities),
  changes: () => db.select().from(schema.changes),
  alerts: () => db.select().from(schema.alerts),
  runs: () => db.select().from(schema.sourceRuns),
  ops: () => db.select().from(schema.opsEvents),
}

// ── Fixture edits for the change scenarios ──────────────────────────────────

const REMOVED_JOB = REMOVED_XAI_JOB
const xaiPricesRepriced = () => xaiRepriced('grok-4.6')

const XAI_FLAGSHIP = 'For text, reasoning, and code, use Grok 4.7'
/** The xAI models page after the vendor re-points developers at a successor. */
const xaiFlagshipRewritten = () => {
  const md = fixtureText('fixtures/pricing/xai-models.md')
  expect(md).toContain(XAI_FLAGSHIP)
  return md.replace(XAI_FLAGSHIP, XAI_FLAGSHIP.replace('4.7', '4.8'))
}

/** The xAI departments feed with "Supercompute Facilities Operations" (one fixture job) renamed. */
const xaiDepartmentsRenamed = () => {
  const departments = fixtureText('fixtures/hiring/xai-spacex-greenhouse-departments.json')
  expect(departments).toContain('"name": "Supercompute Facilities Operations"')
  return departments.replace(
    '"name": "Supercompute Facilities Operations"',
    '"name": "Supercompute Facilities"',
  )
}

/** Anthropic's departments feed with the given job ids missing from every department. */
const anthropicDepartmentsWithout = (dropped: (jobs: { id: number }[]) => number[]) => {
  const departments = JSON.parse(
    fixtureText('fixtures/hiring/anthropic-greenhouse-departments.json'),
  ) as { departments: { jobs: { id: number }[] }[] }
  const jobs = JSON.parse(fixtureText('fixtures/hiring/anthropic-greenhouse.json')) as {
    jobs: { id: number }[]
  }
  const ids = dropped(jobs.jobs)
  for (const d of departments.departments) d.jobs = d.jobs.filter((j) => !ids.includes(j.id))
  return { ids, text: JSON.stringify(departments) }
}

/** SPCX company facts with the newest revenue value restated. */
const spcxFactsRestated = () => {
  const doc = JSON.parse(fixtureText('fixtures/sec/edgar-companyfacts-spcx.json')) as {
    facts: { 'us-gaap': Record<string, { units: { USD: { val: number }[] } }> }
  }
  doc.facts['us-gaap']['RevenueFromContractWithCustomerExcludingAssessedTax']!.units.USD[3]!.val =
    7_815_000_000
  return JSON.stringify(doc)
}

beforeEach(async () => {
  await wipeStore(schema.classMapDecisions)
})

describe('scopes', () => {
  const SIX_HOURLY_AT = new Date('2026-11-30T06:00:04Z')
  const HOURLY_AT = new Date('2026-11-30T07:00:04Z')
  it('edgar is the SEC feeds and the model catalogs; survey is every include source', () => {
    expect(sourceIdsForScope('edgar', ALL)).toEqual([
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
      'openai-models-md',
      'openai-pricing-md',
      'anthropic-models-md',
      'anthropic-pricing-md',
      'xai-models-md',
      'google-pricing-html',
      'google-models-md',
      'meta-models-md',
      'meta-pricing-md',
      'mistral-models-md',
      'mistral-pricing-md',
      'deepseek-pricing-md',
      'alibaba-pricing-html',
      'alibaba-models-html',
      'moonshot-models-md',
    ])
    expect(sourceIdsForScope('careers', ALL)).toEqual(['google-careers'])
    // Each prospectus is ~14 MB: the registration filings run on the filings tick, never the
    // survey; google-careers (~20 MB) runs alone on the careers tick, never inside it either.
    const filings = ['filing-index-', 'prospectus-revenue-'].map((p) => ({
      source_id: `${p}anthropic-s-1-a-2026-11-10-0001628280-26-072484`,
      url: 'https://www.sec.gov/Archives/edgar/data/2130357/000162828026072484/',
      ext: 'html',
    }))
    expect(sourceIdsForScope('filings', [...ALL, ...filings])).toEqual(
      filings.map((s) => s.source_id),
    )
    // The fast tick takes the status pages, OpenRouter's model list and Meta's model
    // pages; the survey leaves them to it, and leaves its six-hourly share to 00/06/12/18.
    const fast = sourceIdsForScope('fast', ALL)
    expect(fast).toEqual([
      'openai-status',
      'openai-status-feed',
      'anthropic-status',
      'google-cloud-status',
      'mistral-status',
      'deepseek-status',
      'deepseek-status-atom',
      'xai-status',
      'openrouter-models',
      'meta-muse-wonder-md',
      'meta-muse-spark-md',
      'meta-muse-ember-md',
    ])
    const surveyed = ALL_IDS.filter((id) => id !== 'google-careers' && !fast.includes(id))
    expect(sourceIdsForScope('survey', [...ALL, ...filings], SIX_HOURLY_AT)).toEqual(surveyed)
    expect(sourceIdsForScope('survey', ALL, HOURLY_AT)).toEqual(
      surveyed.filter((id) => id !== 'openrouter-rankings-daily'),
    )
  })
})

describe('baseline', () => {
  it('stores entities for every parser source, zero changes, one snapshot and one raw object each', async () => {
    const report = await run('survey', ALL_IDS)

    expect(report.sources).toHaveLength(47)
    expect(report.failed).toBe(0)
    const byId = Object.fromEntries(report.sources.map((s) => [s.source_id, s]))
    // Sides and the cross-check are fetched and snapshotted but yield no entities.
    for (const id of [
      'anthropic-greenhouse-departments',
      'xai-spacex-greenhouse-departments',
      'deepseek-status-atom',
      'openai-status-feed',
      'openrouter-models',
    ]) {
      expect(byId[id]).toMatchObject({ status: 'ok', added: 0 })
    }
    for (const id of ALL_IDS.filter((id) => !(id in byId) || byId[id]!.status !== 'ok')) {
      expect(byId[id]!.status).toBe('baseline')
    }
    expect(byId['xai-spacex-greenhouse']!.detail).toBe(
      '42 entities; not SpaceXSI, skipped: Corporate 1, Falcon 2, Starlink 3, Starship 1, several 1',
    )

    expect(await rows.changes()).toHaveLength(0)
    expect(await rows.alerts()).toHaveLength(0)
    expect(await rows.snapshots()).toHaveLength(47)
    expect(await rows.runs()).toHaveLength(47)
    expect(await rows.ops()).toHaveLength(0)

    const entities = await rows.entities()
    const perSource = new Map<string, number>()
    for (const e of entities) perSource.set(e.source_id, (perSource.get(e.source_id) ?? 0) + 1)
    expect(perSource.get('xai-spacex-greenhouse')).toBe(42)
    expect(perSource.get('anthropic-greenhouse')).toBe(59)
    expect(perSource.get('openai-ashby')).toBe(65)
    expect(perSource.get('anthropic-pricing-md')).toBe(44)
    // 16 price rows (8 models × 2 tiers) + the flagship class-map check.
    expect(perSource.get('xai-models-md')).toBe(17)
    // No prices: only the flagship, balanced and economy class-map checks.
    expect(perSource.get('google-models-md')).toBe(3)
    // 8 catalog rows (Muse Ember added 2026-11-09, Muse Ember 1.1 2026-12-08) + the flagship
    // and economy class-map checks + the balanced check, read off Muse Spark's page (2026-11-13).
    expect(perSource.get('meta-models-md')).toBe(11)
    // 6 priced ids: Muse Wonder, three Muse Spark versions, two Contributor ids.
    expect(perSource.get('meta-pricing-md')).toBe(6)
    // 21 current first-party models with an API name (third-party and no-API rows skipped)
    // + the three class-map checks.
    expect(perSource.get('mistral-models-md')).toBe(24)
    // 10 token-priced ids; OCR, audio-only and TTS rows print other units.
    expect(perSource.get('mistral-pricing-md')).toBe(10)
    expect(perSource.get('mistral-ashby')).toBe(19)
    // Two models at peak and off-peak; the page prints no tier sentence.
    expect(perSource.get('deepseek-pricing-md')).toBe(4)
    // Qwen-Max, -Plus and -Flash in the Singapore tab, one row per request band
    // (qwen4-max's cache price table adds a price to a row, not a row).
    expect(perSource.get('alibaba-pricing-html')).toBe(58)
    // No prices: the three class-map checks.
    expect(perSource.get('alibaba-models-html')).toBe(3)
    // 4 unpriced catalog rows + the flagship and economy class-map checks.
    expect(perSource.get('moonshot-models-md')).toBe(6)
    // The two 20-F annual reports (the 6-Ks are not tracked), and two report
    // deadlines: the latest 20-F filed and the next one due.
    expect(perSource.get('edgar-submissions-baba')).toBe(4)
    // DeepMind roles only; the fixture's Google and YouTube roles are skipped.
    expect(perSource.get('google-careers')).toBe(27)
    // Tracked forms only (parsers/sec/forms.ts): 13 of SPCX's 81 recent
    // filings, plus its two report deadlines (each feed adds two).
    expect(perSource.get('edgar-submissions-spcx')).toBe(15)
    expect(perSource.get('edgar-submissions-msft')).toBe(11)
    expect(perSource.get('edgar-companyfacts-spcx')).toBe(4)
    expect(byId['edgar-companyfacts-spcx']!.detail).toBe(
      '4 entities; tags RevenueFromContractWithCustomerExcludingAssessedTax',
    )
    // A status feed's whole backlog lands as baseline rows, never as 'added'.
    expect(perSource.get('openai-status')).toBe(25)
    expect(perSource.get('anthropic-status')).toBe(25)
    expect(perSource.get('google-cloud-status')).toBe(1)
    expect(perSource.get('mistral-status')).toBe(50)
    // 316 RSS items, one per (component, incident), fold to 97 incidents.
    expect(perSource.get('xai-status')).toBe(97)
    expect(perSource.get('deepseek-status')).toBe(28)
    // The disclosure index: 26 reports and 3 notices, a baseline like any first parse.
    expect(perSource.get('openai-misalignment-reports')).toBe(29)
    expect(perSource.has('openrouter-models')).toBe(false)
    expect(perSource.get('openrouter-rankings-daily')).toBe(1530)

    // Every stored row carries provenance from the fetch, not the fixture manifest.
    for (const e of entities) {
      expect(e.source_url).toBe(urlOf(e.source_id))
      expect(e.fetched_at).toMatch(/^2026-09-07T10:00:\d\d\.000Z$/)
      expect(e.first_seen_at).toBe(e.fetched_at)
      expect(contentHash(JSON.parse(e.payload))).toBe(e.content_hash)
    }

    // The two Anthropic pages share model keys and coexist because the
    // current set is scoped per source.
    const sonnet = entities.filter((e) => e.entity_key === 'model:anthropic:claude-sonnet-5-5')
    expect(sonnet.map((e) => e.source_id).sort()).toEqual([
      'anthropic-models-md',
      'anthropic-pricing-md',
    ])

    const keys = await rawKeys()
    expect(keys).toHaveLength(47)
    expect(keys).toContain(
      (await rows.snapshots()).find((s) => s.source_id === 'xai-models-md')!.raw_key,
    )
    expect(keys.find((k) => k.startsWith('raw/xai-models-md/'))).toMatch(
      /^raw\/xai-models-md\/2026-09-07T10:00:\d\d\.000Z\.md$/,
    )
    // Parses and stores all 46 sources; Workers Builds runs far slower than a laptop.
  }, 30_000)

  it('feeds the fleet counters and the per-source freshness on /api/status', async () => {
    await run('edgar', ['edgar-fts', 'edgar-submissions-spcx'])
    // The Nitro plugin that does this does not run under vitest.
    registerFleetExtraContributor({ key: 'terminal', collect: collectTerminalCounters })
    const { extra } = await collectFleetCounters(db, now())
    expect(extra.snapshots).toBe(2)
    expect(extra.changes).toBe(0)
    expect(extra.entities).toBeGreaterThan(0)
    expect(extra.lastOkTickEdgarMs).toBeGreaterThan(0)
    expect(extra.lastOkTickSurveyMs).toBe(0)
    expect(extra.lastFailureMs).toBe(0)

    const fresh = await latestFetchBySource(db)
    expect(Object.keys(fresh).sort()).toEqual(['edgar-fts', 'edgar-submissions-spcx'])
    expect(fresh['edgar-fts']).toMatch(/^2026-09-07T/)
  })
})

describe('second run', () => {
  it('with identical bytes writes a snapshot pointing at the existing raw object and no R2 put', async () => {
    await run('survey', ['xai-models-md', 'xai-spacex-greenhouse'])
    const first = (await rows.snapshots()).find((s) => s.source_id === 'xai-models-md')!
    const objects = await rawKeys()

    const report = await run('survey', ['xai-models-md', 'xai-spacex-greenhouse'])
    expect(report.sources.map((s) => [s.source_id, s.status])).toEqual([
      ['xai-models-md', 'unchanged'],
      ['xai-spacex-greenhouse', 'unchanged'],
      ['xai-spacex-greenhouse-departments', 'unchanged'],
    ])

    const second = (await rows.snapshots()).filter((s) => s.source_id === 'xai-models-md')
    expect(second).toHaveLength(2)
    expect(second.map((s) => s.raw_key)).toEqual([first.raw_key, first.raw_key])
    expect(await rawKeys()).toEqual(objects)
    expect(await rows.changes()).toHaveLength(0)
  })

  it('with one job removed and one price changed yields exactly those change rows and entity state', async () => {
    await run('survey', ['xai-models-md', 'xai-spacex-greenhouse'])
    const before = await rows.entities()
    const beforeJob = before.find((e) => e.entity_key === `job:xai:${REMOVED_JOB}`)!
    const beforePrice = before.find((e) => e.entity_key === 'model:xai:grok-4.6:standard')!

    const report = await run(
      'survey',
      ['xai-models-md', 'xai-spacex-greenhouse'],
      fixtureFetcher({
        'xai-spacex-greenhouse': xaiJobsWithout(REMOVED_JOB),
        'xai-models-md': xaiPricesRepriced(),
      }),
    )
    const byId = Object.fromEntries(report.sources.map((s) => [s.source_id, s]))
    expect(byId['xai-models-md']).toMatchObject({ status: 'ok', modified: 1, added: 0, removed: 0 })
    expect(byId['xai-spacex-greenhouse']).toMatchObject({
      status: 'ok',
      removed: 1,
      added: 0,
      modified: 0,
    })

    const changes = await rows.changes()
    expect(changes.map((c) => [c.entity_key, c.change_type]).sort()).toEqual([
      [`job:xai:${REMOVED_JOB}`, 'removed'],
      ['model:xai:grok-4.6:standard', 'modified'],
    ])
    const removed = changes.find((c) => c.change_type === 'removed')!
    expect(removed.before_hash).toBe(beforeJob.content_hash)
    expect(removed.after_json).toBeNull()
    // A removal is cited to the poll that found it gone, not the removed
    // row's first sighting.
    expect(removed.fetched_at).not.toBe(beforeJob.fetched_at)
    expect(removed.fetched_at).toBe(removed.detected_at)
    expect(removed.source_url).toBe(beforeJob.source_url)

    const modified = changes.find((c) => c.change_type === 'modified')!
    expect(modified.before_hash).toBe(beforePrice.content_hash)
    expect(JSON.parse(modified.before_json!).input_per_mtok).toBe(2)
    expect(JSON.parse(modified.after_json!).input_per_mtok).toBe(2.5)

    const after = await rows.entities()
    expect(after).toHaveLength(before.length - 1)
    expect(after.find((e) => e.entity_key === `job:xai:${REMOVED_JOB}`)).toBeUndefined()
    const price = after.find((e) => e.entity_key === 'model:xai:grok-4.6:standard')!
    expect(price.content_hash).toBe(modified.after_hash)
    expect(JSON.parse(price.payload).input_per_mtok).toBe(2.5)
    expect(price.first_seen_at).toBe(beforePrice.first_seen_at) // never rewritten
    expect(price.fetched_at > beforePrice.fetched_at).toBe(true)
    // Everything else is byte-for-byte what the baseline stored.
    const untouched = (list: typeof before) =>
      list.filter(
        (e) =>
          e.entity_key !== `job:xai:${REMOVED_JOB}` &&
          e.entity_key !== 'model:xai:grok-4.6:standard',
      )
    expect(untouched(after)).toEqual(untouched(before))
  })

  it('class-map drift: a rewritten vendor recommendation flips the check, logs a change and spools an ops event', async () => {
    await run('survey', ['xai-models-md'])
    const check = (await rows.entities()).find(
      (e) => e.entity_key === 'recommendation:xai:flagship',
    )!
    expect(check.entity_type).toBe('recommendation')
    expect(check.source_id).toBe('xai-models-md')
    expect(JSON.parse(check.payload)).toMatchObject({
      provider: 'xai',
      class: 'flagship',
      model_slug: 'grok-4.7',
      present: true,
    })

    // The vendor re-points developers at a successor: the sentence is gone.
    const rewritten = xaiFlagshipRewritten()
    const report = await run(
      'survey',
      ['xai-models-md'],
      fixtureFetcher({ 'xai-models-md': rewritten }),
    )
    expect(report.sources[0]).toMatchObject({ status: 'ok', modified: 1, added: 0, removed: 0 })

    const changes = await rows.changes()
    expect(changes.map((c) => [c.entity_key, c.change_type])).toEqual([
      ['recommendation:xai:flagship', 'modified'],
    ])
    expect(JSON.parse(changes[0]!.before_json!).present).toBe(true)
    expect(JSON.parse(changes[0]!.after_json!).present).toBe(false)

    const ops = await rows.ops()
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ kind: 'class_basis_stale', path: urlOf('xai-models-md') })
    expect(ops[0]!.detail).toContain('xai flagship (grok-4.7)')

    // The same page again: still absent, nothing new to say.
    await run('survey', ['xai-models-md'], fixtureFetcher({ 'xai-models-md': rewritten }))
    expect(await rows.changes()).toHaveLength(1)
    expect(await rows.ops()).toHaveLength(1)
  })

  it('class-map drift: a judge re-map re-runs the check on an unchanged page', async () => {
    const rewritten = xaiFlagshipRewritten()
    await run('survey', ['xai-models-md'])
    await run('survey', ['xai-models-md'], fixtureFetcher({ 'xai-models-md': rewritten }))
    const flagship = async () =>
      JSON.parse(
        (await rows.entities()).find((e) => e.entity_key === 'recommendation:xai:flagship')!
          .payload,
      )
    expect(await flagship()).toMatchObject({ model_slug: 'grok-4.7', present: false })

    // The judge re-maps the cell from the edited page; the page itself does not change again.
    await db.insert(schema.classMapDecisions).values({
      id: 'xai:flagship:test',
      provider: 'xai',
      class: 'flagship',
      model_slug: 'grok-4.8',
      basis: 'For text, reasoning, and code, use Grok 4.8',
      basis_source_id: 'xai-models-md',
      decided_at: new Date(tick).toISOString(),
      decided_by: 'judge',
      source_url: urlOf('xai-models-md'),
      fetched_at: new Date(tick).toISOString(),
    })
    const report = await run(
      'survey',
      ['xai-models-md'],
      fixtureFetcher({ 'xai-models-md': rewritten }),
    )
    expect(report.sources[0]).toMatchObject({ status: 'ok', modified: 1 })
    expect(await flagship()).toMatchObject({ model_slug: 'grok-4.8', present: true })

    // Checked against the map in effect, the next identical page is quiet again.
    const again = await run(
      'survey',
      ['xai-models-md'],
      fixtureFetcher({ 'xai-models-md': rewritten }),
    )
    expect(again.sources[0]!.status).toBe('unchanged')
  })

  it('re-parses a Greenhouse board when only its /departments join changed', async () => {
    await run('survey', ['xai-spacex-greenhouse'])
    const report = await run(
      'survey',
      ['xai-spacex-greenhouse'],
      fixtureFetcher({ 'xai-spacex-greenhouse-departments': xaiDepartmentsRenamed() }),
    )
    const byId = Object.fromEntries(report.sources.map((s) => [s.source_id, s]))
    expect(byId['xai-spacex-greenhouse-departments']!.status).toBe('ok')
    // The one fixture job under Supercompute Facilities Operations.
    expect(byId['xai-spacex-greenhouse']).toMatchObject({ status: 'ok', modified: 1 })
  })

  it('refuses to turn an empty payload into a mass removal', async () => {
    await run('survey', ['anthropic-greenhouse'])
    const report = await run(
      'survey',
      ['anthropic-greenhouse'],
      fixtureFetcher({ 'anthropic-greenhouse': '{"jobs":[]}' }),
    )
    const board = report.sources.find((s) => s.source_id === 'anthropic-greenhouse')!
    expect(board.status).toBe('failed')
    expect(board.detail).toContain('refusing to record a mass removal')
    expect(
      (await rows.entities()).filter((e) => e.source_id === 'anthropic-greenhouse'),
    ).toHaveLength(59)
    expect(await rows.changes()).toHaveLength(0)
  })

  it('an incident that resolves is one modified change; the rest of the feed is untouched', async () => {
    await run('survey', OPENAI_STATUS)
    const feed = JSON.parse(fixtureText('fixtures/status/openai-status.json')) as {
      incidents: { id: string; status: string; resolved_at?: string }[]
    }
    const open = feed.incidents.find((i) => i.id === '01M20PYYYGRT9303VHAPA7YNT2')!
    expect(open.resolved_at).toBeUndefined()
    open.status = 'resolved'
    open.resolved_at = '2026-09-08T22:30:00Z'

    const report = await run(
      'survey',
      OPENAI_STATUS,
      fixtureFetcher({ 'openai-status': JSON.stringify(feed) }),
    )
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 0, removed: 0, modified: 1 })
    const [change] = await rows.changes()
    expect(change).toMatchObject({
      entity_key: 'incident:openai:01M20PYYYGRT9303VHAPA7YNT2',
      entity_type: 'incident',
      change_type: 'modified',
    })
    expect(JSON.parse(change!.before_json!).resolved_at).toBeNull()
    expect(JSON.parse(change!.after_json!).resolved_at).toBe('2026-09-08T22:30:00Z')
  })

  it('a lane whose scope adds a field rewrites stored rows in place; the next change logs', async () => {
    // One incident under an id the RSS fixture lists, read first as openai-status
    // read before 2026-12-20: no components, and a basis with no scope.
    const ID = '01MA5BNV2RZZF6BR4WXDGV5ECD'
    const json = fixtureText('fixtures/status/openai-status.json').replaceAll(
      '01M20QBACYZMK2PRCJQCBSWTYJ',
      ID,
    )
    const noItems = '<rss version="2.0"><channel></channel></rss>'
    await run(
      'survey',
      OPENAI_STATUS,
      fixtureFetcher({ 'openai-status': json, 'openai-status-feed': noItems }),
    )
    const first = (await rows.runs()).find((r) => r.source_id === 'openai-status')!
    const { scope: _scope, ...unscoped } = JSON.parse(first.parse_basis!) as { scope?: string }
    await db
      .update(schema.sourceRuns)
      .set({ parse_basis: JSON.stringify(unscoped) })
      .where(eq(schema.sourceRuns.source_id, 'openai-status'))

    const joined = await run('survey', OPENAI_STATUS, fixtureFetcher({ 'openai-status': json }))
    expect(joined.sources[0]).toMatchObject({
      status: 'ok',
      added: 0,
      modified: 0,
      alerts: 0,
      detail:
        'scope widened to the RSS feed’s components on every stored incident it lists: 1 row rewritten in place, not logged as changes; 24 incidents not in the RSS feed yet: no components',
    })
    expect(await rows.changes()).toHaveLength(0)
    const stored = (await rows.entities()).find((e) => e.entity_key === `incident:openai:${ID}`)!
    expect((JSON.parse(stored.payload) as { components: string[] }).components).toContain('Dots')

    // Once joined, an incident that resolves is an ordinary modified row.
    const feed = JSON.parse(json) as {
      incidents: { id: string; status: string; resolved_at?: string }[]
    }
    const open = feed.incidents.find((i) => i.id === '01M20PYYYGRT9303VHAPA7YNT2')!
    open.status = 'resolved'
    open.resolved_at = '2026-09-08T22:30:00Z'
    const resolved = await run(
      'survey',
      OPENAI_STATUS,
      fixtureFetcher({ 'openai-status': JSON.stringify(feed) }),
    )
    expect(resolved.sources[0]).toMatchObject({ status: 'ok', modified: 1 })
    expect(await rows.changes()).toHaveLength(1)
  })

  it('an incident the JSON feed has dropped gains the RSS feed’s components in place, the rest as stored', async () => {
    // An incident under an id the RSS fixture lists, stored by a read from
    // before the lane filled stored rows: no components.
    const ID = '01M348TX2DX7KPM9X857N4APNV'
    const json = fixtureText('fixtures/status/openai-status.json').replaceAll(
      '01M20QBACYZMK2PRCJQCBSWTYJ',
      ID,
    )
    const noItems = '<rss version="2.0"><channel></channel></rss>'
    await run(
      'survey',
      OPENAI_STATUS,
      fixtureFetcher({ 'openai-status': json, 'openai-status-feed': noItems }),
    )
    const first = (await rows.runs()).find((r) => r.source_id === 'openai-status')!
    await db
      .update(schema.sourceRuns)
      .set({
        parse_basis: JSON.stringify({
          ...(JSON.parse(first.parse_basis!) as object),
          scope: 'incidents with the RSS feed’s components',
        }),
      })
      .where(eq(schema.sourceRuns.source_id, 'openai-status'))
    const key = `incident:openai:${ID}`
    const before = (await rows.entities()).find((e) => e.entity_key === key)!

    // The JSON feed has moved on: the incident is gone from it.
    const feed = JSON.parse(json) as { incidents: { id: string }[] }
    feed.incidents = feed.incidents.filter((i) => i.id !== ID)
    const moved = fixtureFetcher({ 'openai-status': JSON.stringify(feed) })
    const filled = await run('survey', OPENAI_STATUS, moved)
    expect(filled.sources[0]).toMatchObject({
      status: 'ok',
      added: 0,
      modified: 0,
      alerts: 0,
      detail:
        'scope widened to the RSS feed’s components on every stored incident it lists: 1 row rewritten in place, not logged as changes; 24 incidents not in the RSS feed yet: no components',
    })
    expect(await rows.changes()).toHaveLength(0)
    const after = (await rows.entities()).find((e) => e.entity_key === key)!
    expect(JSON.parse(after.payload)).toEqual({
      ...(JSON.parse(before.payload) as object),
      components: ['Conversations'],
    })
    expect(after.first_seen_at).toBe(before.first_seen_at)
    expect((await rows.entities()).filter((e) => e.source_id === 'openai-status')).toHaveLength(25)

    // The same feeds again: nothing to read, and nothing rewritten.
    const again = await run('survey', OPENAI_STATUS, moved)
    expect(again.sources[0]).toMatchObject({ status: 'unchanged' })
  })

  it('a source that moved URL rewrites known rows in place; only a new key is logged', async () => {
    await run('survey', ['anthropic-status'])
    // The last good run read another URL, as anthropic-status did before it
    // left the JSON API for the Atom feed on 2026-11-04.
    const oldUrl = 'https://status.example.com/incidents.json'
    await db.update(schema.snapshots).set({ source_url: oldUrl })

    const atom = fixtureText('fixtures/status/anthropic-status.xml')
    const entry = atom.match(/<entry>[\s\S]*?<\/entry>/)![0]
    const retitled = (text: string, title: string) =>
      text.replace(/<title>Issue with spend limits[^<]*<\/title>/, `<title>${title}</title>`)
    const newEntry = entry.replace('/incidents/phg1y2yh07n2', '/incidents/zzzznewcode1')
    const moved = retitled(atom, 'Issue with spend limits (re-read)').replace(
      entry,
      `${newEntry}\n  ${entry}`,
    )

    const report = await run(
      'survey',
      ['anthropic-status'],
      fixtureFetcher({ 'anthropic-status': moved }),
    )
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 1, removed: 0, modified: 0 })
    expect(report.sources[0]!.detail).toBe(
      `moved from ${oldUrl}: 1 row re-read in place, not logged as changes`,
    )
    expect((await rows.changes()).map((c) => [c.entity_key, c.change_type])).toEqual([
      ['incident:anthropic:zzzznewcode1', 'added'],
    ])
    const titles = (await rows.entities()).map((e) => JSON.parse(e.payload).title as string)
    expect(titles).toContain('Issue with spend limits (re-read)')

    // Settled at the new URL: the next edit is an ordinary logged change.
    const later = await run(
      'survey',
      ['anthropic-status'],
      fixtureFetcher({ 'anthropic-status': retitled(moved, 'Issue with spend limits (again)') }),
    )
    expect(later.sources[0]).toMatchObject({ status: 'ok', added: 0, modified: 1 })
    expect(later.sources[0]!.detail).toBeNull()
  })

  it('a filtered feed with no matching rows is an ordinary tick for an append-only lane, and its first row is then added', async () => {
    const feed = JSON.parse(fixtureText('fixtures/status/google-cloud-status.json')) as {
      id: string
      affected_products: { title: string }[]
    }[]
    const withoutGemini = JSON.stringify(
      feed.filter((i) => !i.affected_products.some((p) => p.title === 'Vertex Gemini API')),
    )

    // First observation with zero Gemini rows: a baseline of nothing, not a failure.
    const first = await run(
      'survey',
      ['google-cloud-status'],
      fixtureFetcher({ 'google-cloud-status': withoutGemini }),
    )
    expect(first.sources[0]).toMatchObject({
      status: 'baseline',
      detail: '0 entities; 5 incidents skipped: no Gemini / Vertex AI product',
    })

    // Still nothing: ok, not "refusing to record a mass removal".
    const again = await run(
      'survey',
      ['google-cloud-status'],
      fixtureFetcher({ 'google-cloud-status': withoutGemini.replace('"id":', '"id" :') }),
    )
    expect(again.sources[0]).toMatchObject({ status: 'ok', added: 0, removed: 0, modified: 0 })

    // The real feed: its one Gemini incident is the first 'added' change.
    const third = await run('survey', ['google-cloud-status'])
    expect(third.sources[0]).toMatchObject({ status: 'ok', added: 1 })
    expect((await rows.changes()).map((c) => [c.entity_key, c.change_type])).toEqual([
      ['incident:google:41E5S3mkTGDfkZuJZH5k', 'added'],
    ])
    expect(await rows.ops()).toHaveLength(0)
  })

  it('keeps filings that scroll out of an append-only feed', async () => {
    await run('edgar', ['edgar-submissions-spcx'])
    const doc = JSON.parse(fixtureText('fixtures/sec/edgar-submissions-spcx.json')) as {
      filings: { recent: Record<string, unknown[]> }
    }
    const recent = Object.fromEntries(
      Object.entries(doc.filings.recent).map(([k, v]) => [k, v.slice(1)]),
    )
    const trimmed = JSON.stringify({ ...doc, filings: { ...doc.filings, recent } })

    const report = await run(
      'edgar',
      ['edgar-submissions-spcx'],
      fixtureFetcher({ 'edgar-submissions-spcx': trimmed }),
    )
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 0, removed: 0, modified: 0 })
    expect((await rows.entities()).filter((e) => e.entity_type === 'filing')).toHaveLength(13)
    expect(await rows.changes()).toHaveLength(0)
  })
})

describe('repeats, retries and re-reads', () => {
  it('logs every move of an entity that returns to a state it left, not only the first', async () => {
    const PRICE = 'model:xai:grok-4.6:standard'
    const JOB = `job:xai:${REMOVED_JOB}`
    await run('survey', ['xai-models-md', 'xai-spacex-greenhouse'])
    const [repriced, closed] = [xaiPricesRepriced(), xaiJobsWithout(REMOVED_JOB)]
    const board = fixtureText('fixtures/hiring/xai-spacex-greenhouse.json')
    const prices = fixtureText('fixtures/pricing/xai-models.md')
    // 2.00 → 2.50 → 2.00 → 2.50; open → closed → reposted → closed.
    for (const [md, jobs] of [
      [repriced, closed],
      [prices, board],
      [repriced, closed],
    ]) {
      await run(
        'survey',
        ['xai-models-md', 'xai-spacex-greenhouse'],
        fixtureFetcher({ 'xai-models-md': md!, 'xai-spacex-greenhouse': jobs! }),
      )
    }
    const changes = await rows.changes()
    const of = (key: string) =>
      changes
        .filter((c) => c.entity_key === key)
        .sort((a, b) => (a.detected_at < b.detected_at ? -1 : 1))
    expect(of(PRICE).map((c) => c.change_type)).toEqual(['modified', 'modified', 'modified'])
    expect(of(JOB).map((c) => c.change_type)).toEqual(['removed', 'added', 'removed'])
    const [first, , repeat] = of(PRICE)
    expect(repeat!.before_hash).toBe(first!.before_hash)
    expect(repeat!.after_hash).toBe(first!.after_hash)
    expect(repeat!.id).not.toBe(first!.id)
  })

  it('re-parses a board whose /departments changed on a tick the board itself failed', async () => {
    await run('survey', ['xai-spacex-greenhouse'])
    const renamed = xaiDepartmentsRenamed()
    // The rename lands while the board is down: the side's run records it.
    const down = await run(
      'survey',
      ['xai-spacex-greenhouse'],
      fixtureFetcher({
        'xai-spacex-greenhouse-departments': renamed,
        'xai-spacex-greenhouse': { ok: false, status: 503, detail: 'HTTP 503' },
      }),
    )
    expect(down.sources.find((s) => s.source_id === 'xai-spacex-greenhouse')!.status).toBe('failed')

    // Both are byte-identical to their own last good runs now, but the board
    // has never been joined against the renamed departments.
    const back = await run(
      'survey',
      ['xai-spacex-greenhouse'],
      fixtureFetcher({ 'xai-spacex-greenhouse-departments': renamed }),
    )
    const byId = Object.fromEntries(back.sources.map((s) => [s.source_id, s]))
    expect(byId['xai-spacex-greenhouse-departments']!.status).toBe('unchanged')
    expect(byId['xai-spacex-greenhouse']).toMatchObject({ status: 'ok', modified: 1 })

    const again = await run(
      'survey',
      ['xai-spacex-greenhouse'],
      fixtureFetcher({ 'xai-spacex-greenhouse-departments': renamed }),
    )
    expect(again.sources.find((s) => s.source_id === 'xai-spacex-greenhouse')!.status).toBe(
      'unchanged',
    )
  })

  it('a baseline that died before its run row is retried, not wedged on its own rows', async () => {
    await run('survey', ['xai-spacex-greenhouse'])
    const stored = (await rows.entities()).filter((e) => e.source_id === 'xai-spacex-greenhouse')
    expect(stored).toHaveLength(42)
    // The entity writes landed; the run row that marks them good did not.
    await db.delete(schema.sourceRuns)

    const retry = await run(
      'survey',
      ['xai-spacex-greenhouse'],
      fixtureFetcher({ 'xai-spacex-greenhouse': xaiJobsWithout(REMOVED_JOB) }),
    )
    expect(retry.sources.find((s) => s.source_id === 'xai-spacex-greenhouse')).toMatchObject({
      status: 'baseline',
      detail:
        '41 entities; not SpaceXSI, skipped: Corporate 1, Falcon 2, Starlink 3, Starship 1, several 1',
    })
    const after = (await rows.entities()).filter((e) => e.source_id === 'xai-spacex-greenhouse')
    expect(after).toHaveLength(41)
    expect(after.find((e) => e.entity_key === `job:xai:${REMOVED_JOB}`)).toBeUndefined()
    expect(await rows.changes()).toHaveLength(0)
  })

  it('a retagged revenue filer rewrites its stored rows in place, without a change or an alert', async () => {
    const ID = 'edgar-companyfacts-spcx'
    await run('edgar', [ID])
    const providers = async () =>
      new Set((await rows.entities()).filter((e) => e.source_id === ID).map((e) => e.provider))
    expect(await providers()).toEqual(new Set(['xai']))
    expect((await rows.entities()).map((e) => e.entity_key).sort()[0]).toBe(
      'revenue:0001181412:RevenueFromContractWithCustomerExcludingAssessedTax:0001628280-26-052535:2025-01-01:2025-06-30',
    )

    const tag = '  xai:\n    ticker: SPCX\n    relation: parent\n    effective: 2026-09-21\n'
    expect(sourcesYaml).toContain(tag)
    const untagged = sourcesYaml.replace(tag, '  xai: null\n')
    const retag = (yaml: string) =>
      runRefresh({ ...deps(fixtureFetcher()), sourcesYaml: yaml }, 'edgar', [ID])

    // Same bytes, new sources.yaml: parsed again, rewritten, not logged.
    const report = await retag(untagged)
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 0, modified: 0, removed: 0 })
    expect(report.sources[0]!.detail).toContain(
      'parser or sources.yaml changed: 4 rows re-read in place, not logged as changes',
    )
    expect(await providers()).toEqual(new Set(['other']))
    expect(await rows.changes()).toHaveLength(0)
    expect(await rows.alerts()).toHaveLength(0)

    expect((await retag(untagged)).sources[0]!.status).toBe('unchanged')
    // Tagged back while the bytes also change: the restated value under the same
    // accession logs one modified row for the judge (no floor alert), the
    // provider flip on the other rows does not.
    const restated = await runRefresh(
      { ...deps(fixtureFetcher({ [ID]: spcxFactsRestated() })), sourcesYaml },
      'edgar',
      [ID],
    )
    expect(restated.sources[0]).toMatchObject({ status: 'ok', added: 0, modified: 1, alerts: 0 })
    expect(await providers()).toEqual(new Set(['xai']))
    const changes = await rows.changes()
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      entity_type: 'revenue',
      provider: 'xai',
      change_type: 'modified',
    })
    expect(JSON.parse(changes[0]!.after_json!)).toMatchObject({ val: 7_815_000_000, form: '10-Q' })
  })

  it('a run from before parse bases were recorded is re-read once, quietly', async () => {
    await run('survey', ['xai-models-md'])
    await db.update(schema.sourceRuns).set({ parse_basis: null })
    const reread = await run('survey', ['xai-models-md'])
    expect(reread.sources[0]).toMatchObject({ status: 'ok', detail: null, modified: 0 })
    expect(await rows.changes()).toHaveLength(0)
    expect((await run('survey', ['xai-models-md'])).sources[0]!.status).toBe('unchanged')
  })

  it('a lane that widens its scope stores the rows it starts reading without change rows or alerts', async () => {
    const ID = 'alibaba-pricing-html'
    const page = fixtureText('fixtures/pricing/alibaba-pricing.html')
    await run('survey', [ID])
    // The store as the parser left it before it read the open-weight section
    // (2026-12-04): those rows unread, and a basis with no scope.
    const open = (await rows.entities()).filter((e) => e.payload.includes('(open-weight)'))
    expect(open.length).toBeGreaterThan(0)
    await db.delete(schema.entities).where(
      inArray(
        schema.entities.entity_key,
        open.map((e) => e.entity_key),
      ),
    )
    const [first] = await rows.runs()
    const { scope: _scope, ...unscoped } = JSON.parse(first!.parse_basis!) as { scope?: string }
    await db.update(schema.sourceRuns).set({ parse_basis: JSON.stringify(unscoped) })

    // Alibaba's page differs on every fetch (a per-request trace id).
    const widened = await run('survey', [ID], fixtureFetcher({ [ID]: `${page}<!-- trace 2 -->` }))
    expect(widened.sources[0]).toMatchObject({ status: 'ok', added: 0, removed: 0, alerts: 0 })
    expect(widened.sources[0]!.detail).toBe(
      `scope widened to qwen text lines and open-weight generations: ${open.length} rows added without change rows`,
    )
    expect((await rows.entities()).filter((e) => e.payload.includes('(open-weight)'))).toHaveLength(
      open.length,
    )
    expect(await rows.changes()).toHaveLength(0)
    expect(await rows.alerts()).toHaveLength(0)

    // Once widened, a new open-weight model is an ordinary added row.
    const relisted = page.replaceAll('qwen4-35b-a3b', 'qwen4-36b-a3b')
    const launch = await run('survey', [ID], fixtureFetcher({ [ID]: relisted }))
    expect(launch.sources[0]).toMatchObject({ status: 'ok', added: 1, removed: 1, detail: null })
    expect((await rows.changes()).map((c) => [c.entity_key, c.change_type]).sort()).toEqual([
      ['model:alibaba:qwen4-35b-a3b', 'removed'],
      ['model:alibaba:qwen4-36b-a3b', 'added'],
    ])
  })

  it('a source that moved URL with byte-identical content still moves every row to the new URL', async () => {
    await run('survey', ['anthropic-status'])
    const oldUrl = 'https://status.example.com/incidents.json'
    await db.update(schema.snapshots).set({ source_url: oldUrl })
    await db.update(schema.entities).set({ source_url: oldUrl })
    // The URL is part of the parse's context, so the run read it under another one.
    const [first] = await db.select().from(schema.sourceRuns)
    await db
      .update(schema.sourceRuns)
      .set({ parse_basis: JSON.stringify({ ...JSON.parse(first!.parse_basis!), context: oldUrl }) })

    const report = await run('survey', ['anthropic-status'])
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 0, modified: 0, removed: 0 })
    expect(report.sources[0]!.detail).toBe(
      `moved from ${oldUrl}: 25 rows re-read in place, not logged as changes`,
    )
    const urls = new Set((await rows.entities()).map((e) => e.source_url))
    expect(urls).toEqual(new Set([urlOf('anthropic-status')]))
    expect(await rows.changes()).toHaveLength(0)
  })

  describe('a mass removal on a large set', () => {
    const ID = 'anthropic-greenhouse'
    const board = () =>
      JSON.parse(fixtureText('fixtures/hiring/anthropic-greenhouse.json')) as { jobs: unknown[] }
    const keep = (n: number) => JSON.stringify({ ...board(), jobs: board().jobs.slice(0, n) })
    const tick = async (n: number) =>
      (await run('survey', [ID], fixtureFetcher({ [ID]: keep(n) }))).sources.find(
        (s) => s.source_id === ID,
      )!
    const stored = async () => (await rows.entities()).filter((e) => e.source_id === ID)
    const failedMail = async () => (await rows.ops()).filter((o) => o.kind === 'source_failed')

    it('is refused once, and accepted when the next fetch is the same page', async () => {
      await run('survey', [ID])
      expect(board().jobs).toHaveLength(59)

      const refused = await tick(29)
      expect(refused).toMatchObject({
        status: 'failed',
        detail:
          'parse would remove 30 of 59 current entities; refusing to record a mass removal until the next fetch shows the same page',
      })
      expect(await stored()).toHaveLength(59)
      expect(await rows.changes()).toHaveLength(0)
      // Mailed like any failed run: a source_failed ops event for the digest.
      expect(await failedMail()).toHaveLength(1)
      expect((await failedMail())[0]!.detail).toContain(`${ID}: parse would remove 30 of 59`)

      const accepted = await tick(29)
      expect(accepted).toMatchObject({ status: 'ok', removed: 30 })
      expect(accepted.detail).toBe(
        'removal of 30 of 59 accepted: the same page was refused on the run before',
      )
      expect(await stored()).toHaveLength(29)
      expect((await rows.changes()).filter((c) => c.change_type === 'removed')).toHaveLength(30)
      expect(await failedMail()).toHaveLength(1)
    })

    it('stays refused while each fetch is a different page; a smaller cut goes through', async () => {
      await run('survey', [ID])
      expect((await tick(29)).status).toBe('failed')
      expect(await tick(28)).toMatchObject({
        status: 'failed',
        detail: expect.stringContaining('parse would remove 31 of 59'),
      })
      expect(await stored()).toHaveLength(59)
      expect(await rows.changes()).toHaveLength(0)

      expect(await tick(30)).toMatchObject({ status: 'ok', removed: 29, detail: null })
    })
  })
})

describe('s1-floor', () => {
  it('a new S-1 on a whitelisted CIK alerts; historical ones in the baseline and non-whitelist hits do not', async () => {
    await run('edgar', ['edgar-fts', 'edgar-submissions-spcx'])
    // The committed feeds already hold SPCX S-1 filings — a baseline is not news.
    expect(await rows.alerts()).toHaveLength(0)

    const report = await run(
      'edgar',
      ['edgar-fts'],
      fixtureFetcher({
        'edgar-fts': ftsWithNewHits([
          {
            adsh: '0001628280-26-099999',
            cik: SPCX_CIK,
            name: 'SPACE EXPLORATION TECHNOLOGIES CORP  (SPCX)  (CIK 0001181412)',
            form: 'S-1/A',
          },
          { adsh: '0009999999-26-000001', cik: '0009999999', name: 'Noise Corp', form: 'S-1' },
        ]),
      }),
    )
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 2, alerts: 1 })

    const [alert, ...others] = await rows.alerts()
    expect(others).toHaveLength(0)
    const change = (await rows.changes()).find(
      (c) => c.entity_key === 'filing:0001628280-26-099999',
    )!
    expect(alert).toMatchObject({
      rule: 's1-floor',
      severity: 'notable',
      change_ids: JSON.stringify([change.id]),
      created_at: change.detected_at,
      source_url: urlOf('edgar-fts'),
      fetched_at: change.fetched_at,
    })
    // Full-text search suffixes the name with its CIK; the headline drops it.
    expect(alert!.headline).toBe(
      'S-1/A filed by SPACE EXPLORATION TECHNOLOGIES CORP  (SPCX) (Sep 1, 2026)',
    )
    expect(alert!.explanation).toContain('Accession 0001628280-26-099999')
    expect(alert!.explanation).toContain(`CIK ${SPCX_CIK}`)

    // The filer's own submissions feed lists the same filing: one alert, not two.
    const subs = JSON.parse(fixtureText('fixtures/sec/edgar-submissions-spcx.json')) as {
      filings: { recent: Record<string, unknown[]> }
    }
    const values: Record<string, unknown> = {
      accessionNumber: '0001628280-26-099999',
      form: 'S-1/A',
      filingDate: '2026-09-01',
    }
    subs.filings.recent = Object.fromEntries(
      Object.entries(subs.filings.recent).map(([k, v]) => [k, [values[k] ?? '', ...v]]),
    )
    const second = await run(
      'edgar',
      ['edgar-submissions-spcx'],
      fixtureFetcher({ 'edgar-submissions-spcx': JSON.stringify(subs) }),
    )
    expect(second.sources[0]).toMatchObject({ status: 'ok', added: 1, alerts: 0 })
    expect(await rows.alerts()).toHaveLength(1)
  })
})

describe('periodic-floor', () => {
  it('a new 10-Q on a whitelisted CIK alerts notable; an 8-K and an untracked form do not', async () => {
    await run('edgar', ['edgar-submissions-msft'])
    expect(await rows.alerts()).toHaveLength(0)

    const doc = JSON.parse(fixtureText('fixtures/sec/edgar-submissions-msft.json')) as {
      filings: { recent: Record<string, unknown[]> }
    }
    const prepend = (accession: string, form: string) => {
      const recent = Object.fromEntries(
        Object.entries(doc.filings.recent).map(([k, v]) => [
          k,
          [
            k === 'accessionNumber'
              ? accession
              : k === 'form'
                ? form
                : k === 'filingDate'
                  ? '2026-09-20'
                  : '',
            ...v,
          ],
        ]),
      )
      doc.filings.recent = recent
    }
    prepend('0000950170-26-999901', '4') // dropped at parse
    prepend('0000950170-26-999902', '8-K') // tracked, left to the judge
    prepend('0000950170-26-999903', '10-Q') // the floor

    const report = await run(
      'edgar',
      ['edgar-submissions-msft'],
      fixtureFetcher({ 'edgar-submissions-msft': JSON.stringify(doc) }),
    )
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 2, alerts: 1 })
    expect(report.sources[0]!.detail).toBe('142 filings skipped: untracked form')

    const [alert, ...others] = await rows.alerts()
    expect(others).toHaveLength(0)
    const change = (await rows.changes()).find(
      (c) => c.entity_key === 'filing:0000950170-26-999903',
    )!
    expect(alert).toMatchObject({
      rule: 'periodic-floor',
      severity: 'notable',
      headline: '10-Q filed by MICROSOFT CORP (Sep 20, 2026)',
      change_ids: JSON.stringify([change.id]),
      created_at: change.detected_at,
      source_url: urlOf('edgar-submissions-msft'),
    })
    expect(alert!.explanation).toContain('CIK 0000789019')
    expect(alert!.explanation).toContain('periodic-floor rule')
  })
})

describe('failures', () => {
  it('a failed fetch is a failed run with an ops event, and the tick carries on', async () => {
    const report = await run(
      'survey',
      ['xai-models-md', 'openai-models-md'],
      fixtureFetcher({
        'xai-models-md': { ok: false, status: 404, detail: 'HTTP 404' },
      }),
    )
    expect(report.sources.map((s) => [s.source_id, s.status])).toEqual([
      ['openai-models-md', 'baseline'],
      ['xai-models-md', 'failed'],
    ])
    expect(report.failed).toBe(1)
    expect(report.all_failed).toBe(false)

    const runs = await rows.runs()
    const failed = runs.find((r) => r.source_id === 'xai-models-md')!
    expect(failed).toMatchObject({
      status: 'failed',
      detail: 'HTTP 404',
      snapshot_id: null,
      source_url: urlOf('xai-models-md'),
    })
    expect((await rows.snapshots()).map((s) => s.source_id)).toEqual(['openai-models-md'])

    const ops = await rows.ops()
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({
      kind: 'source_failed',
      detail: 'xai-models-md: HTTP 404',
      path: urlOf('xai-models-md'),
    })
  })

  it('a 429 backs the source off for a cooldown and mails only once it persists for 6 hours', async () => {
    const GOOGLE = 'google-pricing-html'
    let hits = 0
    const fetcher: SourceFetcher = async () => {
      hits++
      return { ok: false, status: 429, detail: 'HTTP 429' }
    }
    const at = (iso: string) =>
      runRefresh({ ...deps(fetcher), now: () => new Date(Date.parse(iso)) }, 'edgar', [GOOGLE])
    const mails = async () => (await rows.ops()).filter((o) => o.kind === 'source_failed')

    // First 429: recorded as a failed run, not mailed.
    const first = await at('2026-10-01T00:00:00Z')
    expect(first.sources[0]).toMatchObject({ status: 'failed', detail: 'HTTP 429' })
    expect(hits).toBe(1)
    expect(await mails()).toHaveLength(0)

    // The next 30-minute tick is inside the cooldown: no fetch, no run, no mail.
    const cooling = await at('2026-10-01T00:30:00Z')
    expect(cooling.sources).toEqual([])
    expect(hits).toBe(1)
    expect(await rows.runs()).toHaveLength(1)

    // Hourly attempts keep failing quietly until the streak is 6 hours old.
    for (const hour of [1, 2, 3, 4, 5]) await at(`2026-10-01T0${hour}:00:00Z`)
    expect(await mails()).toHaveLength(0)
    await at('2026-10-01T06:00:00Z')
    expect(await mails()).toHaveLength(1)
    expect((await mails())[0]!.detail).toContain(
      '429 on every attempt since 2026-10-01T00:00:00.000Z',
    )
    // One mail per crossing, not one per attempt.
    await at('2026-10-01T07:00:00Z')
    expect(await mails()).toHaveLength(1)

    // A good fetch ends the streak: the next 429 is a first one again.
    const good = fixtureFetcher({ [GOOGLE]: fixtureText('fixtures/pricing/google-pricing.md') })
    await runRefresh({ ...deps(good), now: () => new Date('2026-10-01T08:00:00Z') }, 'edgar', [
      GOOGLE,
    ])
    await at('2026-10-01T09:00:00Z')
    await at('2026-10-01T10:00:00Z')
    expect(await mails()).toHaveLength(1)
  })

  it('a lone 403 is a failed run without an ops event; a second in a row raises one', async () => {
    const ID = 'openai-models-md'
    const refused = fixtureFetcher({ [ID]: { ok: false, status: 403, detail: 'HTTP 403' } })
    const mails = async () => (await rows.ops()).filter((o) => o.kind === 'source_failed')

    const first = await run('survey', [ID], refused)
    expect(first.sources[0]).toMatchObject({ status: 'failed', detail: 'HTTP 403' })
    expect(await mails()).toHaveLength(0)

    // The next poll succeeds, so the one after it is a lone 403 again.
    await run('survey', [ID], fixtureFetcher({}))
    await run('survey', [ID], refused)
    expect(await mails()).toHaveLength(0)

    await run('survey', [ID], refused)
    expect((await mails()).map((o) => o.detail)).toEqual([`${ID}: HTTP 403`])
  })

  it('a lone vendor 5xx waits a tick too, and the page is read again on the next one', async () => {
    const ID = 'openai-models-md'
    const down = { ok: false, status: 504, detail: 'HTTP 504 after 3 attempts' } as const
    const mails = async () => (await rows.ops()).filter((o) => o.kind === 'source_failed')

    for (let burst = 0; burst < 2; burst++) {
      const failed = await run('survey', [ID], fixtureFetcher({ [ID]: down }))
      expect(failed.sources[0]).toMatchObject({ status: 'failed', detail: down.detail })
      const read = await run('survey', [ID], fixtureFetcher({}))
      expect(read.failed).toBe(0)
    }
    expect(await mails()).toHaveLength(0)

    await run('survey', [ID], fixtureFetcher({ [ID]: down }))
    await run('survey', [ID], fixtureFetcher({ [ID]: down }))
    expect((await mails()).map((o) => o.detail)).toEqual([`${ID}: ${down.detail}`])
  })

  it('an index that is empty from the start is quiet, not a mass-removal failure', async () => {
    const ID = 'openai-misalignment-reports'
    const empty = indexPage([])
    const fetcher = fixtureFetcher({ [ID]: empty })
    const first = await run('survey', [ID], fetcher)
    expect(first.sources[0]).toMatchObject({ status: 'baseline', detail: '0 entities' })
    const second = await run('survey', [ID], fixtureFetcher({ [ID]: `${empty}<!-- changed -->` }))
    expect(second.sources[0]).toMatchObject({ status: 'ok', added: 0, removed: 0 })
    expect(await rows.ops()).toHaveLength(0)
  })

  it('the Greenhouse join race holds its ops event for a tick; a join that stays broken still raises one', async () => {
    // The jobs feed and the departments feed are two requests about a second
    // apart, so a job posted between them is in one and not the other. The
    // source still fails — a cluster count that dips and recovers is the
    // shape of the hiring signal here — but nobody is mailed about a race
    // that the next tick clears on its own.
    const { ids, text } = anthropicDepartmentsWithout((jobs) => [jobs[0]!.id])
    const racing = ids[0]
    const unjoined = { 'anthropic-greenhouse-departments': text }

    const first = await run(
      'survey',
      ['openai-models-md', 'anthropic-greenhouse'],
      fixtureFetcher(unjoined),
    )
    expect(first.sources.find((r) => r.source_id === 'anthropic-greenhouse')).toMatchObject({
      status: 'failed',
    })
    expect((await rows.ops()).filter((o) => o.kind === 'source_failed')).toHaveLength(0)

    // Same failure a second time is not a race any more.
    await run('survey', ['openai-models-md', 'anthropic-greenhouse'], fixtureFetcher(unjoined))
    const raised = (await rows.ops()).filter((o) => o.kind === 'source_failed')
    expect(raised).toHaveLength(1)
    expect(raised[0]!.detail).toContain(`1 job(s) missing from departments join: ${racing}`)
  })

  it('a join broken past the race threshold is drift, and is mailed on the first tick', async () => {
    const { text } = anthropicDepartmentsWithout((jobs) =>
      jobs.slice(0, MAX_UNJOINED_JOBS + 1).map((j) => j.id),
    )
    await run(
      'survey',
      ['openai-models-md', 'anthropic-greenhouse'],
      fixtureFetcher({ 'anthropic-greenhouse-departments': text }),
    )
    expect((await rows.ops()).filter((o) => o.kind === 'source_failed')).toHaveLength(1)
  })

  it('a parser whose output fails its schema stores the snapshot and nothing else', async () => {
    const report = await run(
      'survey',
      ['openai-ashby'],
      fixtureFetcher({ 'openai-ashby': '{"jobs":[{"id":"","title":"Engineer"}]}' }),
    )
    const ashby = report.sources[0]!
    expect(ashby.status).toBe('failed')
    expect(ashby.detail).toContain('rows.0.job_id')
    expect(ashby.snapshot_id).not.toBeNull()
    expect(await rows.snapshots()).toHaveLength(1)
    expect(await rows.entities()).toHaveLength(0)
    // The only source in the tick failed, so the tick as a whole did too.
    expect((await rows.ops()).map((o) => o.kind)).toEqual(['source_failed', 'all_sources_failed'])
  })

  it('SEC sources are refused, not fetched, without the contact email', async () => {
    // The real fetcher with the real refusal; a fetch that throws proves it was never called.
    const { createFetcher } = await import('#layers/core/server/utils/pipeline-fetch')
    const fetcher = createFetcher({
      secContactEmail: '',
      appUrl: 'https://frontier-terminal.example',
      fetch: async () => {
        throw new Error('network reached')
      },
      sleep: async () => {},
    })
    const report = await runRefresh(deps(fetcher), 'edgar', ['edgar-fts', 'edgar-submissions-spcx'])
    expect(report.sources.map((s) => s.detail)).toEqual([
      'NUXT_SEC_CONTACT_EMAIL unset',
      'NUXT_SEC_CONTACT_EMAIL unset',
    ])
    expect(report.all_failed).toBe(true)
    expect((await rows.ops()).map((o) => o.kind)).toEqual([
      'source_failed',
      'source_failed',
      'all_sources_failed',
    ])
  })

  it('a Greenhouse board cannot be parsed when its /departments fetch failed this tick', async () => {
    const report = await run(
      'survey',
      ['xai-spacex-greenhouse'],
      fixtureFetcher({
        'xai-spacex-greenhouse-departments': { ok: false, status: 500, detail: 'HTTP 500' },
      }),
    )
    const byId = Object.fromEntries(report.sources.map((s) => [s.source_id, s]))
    expect(byId['xai-spacex-greenhouse']).toMatchObject({
      status: 'failed',
      detail: 'side source xai-spacex-greenhouse-departments unavailable this tick',
    })
    expect(await rows.entities()).toHaveLength(0)
  })

  it('records each source before fetching the next, so a tick that dies keeps what it finished', async () => {
    const fixtures = fixtureFetcher()
    const order: string[] = []
    const runsBefore = new Map<string, number>()
    const fetcher: SourceFetcher = async (source) => {
      order.push(source.source_id)
      runsBefore.set(source.source_id, (await rows.runs()).length)
      return fixtures(source)
    }
    await run('survey', ['openai-models-md', 'xai-spacex-greenhouse', 'xai-models-md'], fetcher)

    // Each source is fetched only after the one before it was recorded. The
    // board's /departments side is fetched right before the board, once, and
    // reused when its own turn comes.
    expect(order).toEqual([
      'openai-models-md',
      'xai-models-md',
      'xai-spacex-greenhouse-departments',
      'xai-spacex-greenhouse',
    ])
    expect(runsBefore.get('openai-models-md')).toBe(0)
    expect(runsBefore.get('xai-models-md')).toBe(1)
    expect(runsBefore.get('xai-spacex-greenhouse-departments')).toBe(2)
    expect(runsBefore.get('xai-spacex-greenhouse')).toBe(2)
    expect((await rows.runs()).map((r) => r.source_id)).toContain(
      'xai-spacex-greenhouse-departments',
    )
    expect((await rows.runs()).map((r) => r.status)).not.toContain('failed')
  })

  it('a parser that throws fails its own source only; the sources after it still commit', async () => {
    const report = await run(
      'survey',
      ['openai-models-md', 'google-careers', 'xai-models-md'],
      fixtureFetcher({ 'google-careers': '<jobs><job><employer>DeepMind</employer></job></jobs>' }),
    )
    expect(report.sources.map((s) => [s.source_id, s.status])).toEqual([
      ['openai-models-md', 'baseline'],
      ['xai-models-md', 'baseline'],
      ['google-careers', 'failed'],
    ])
    expect((await rows.runs()).map((r) => r.source_id).sort()).toEqual([
      'google-careers',
      'openai-models-md',
      'xai-models-md',
    ])
  })

  it('rejects a source id that is not an include source', async () => {
    await expect(run('survey', ['meta-hiring'])).rejects.toThrow('not include sources')
  })
})

describe('describeError', () => {
  it("leads with a wrapped error's cause, which the detail cap would otherwise cut", () => {
    const d1 = new Error('D1_ERROR: UNIQUE constraint failed: changes.id')
    const wrapped = new Error(`Failed query: insert into "changes" ${'?, '.repeat(400)}`, {
      cause: d1,
    })
    expect(describeError(wrapped).startsWith(d1.message)).toBe(true)
  })
})
