import { beforeEach, describe, expect, it } from 'vitest'

import { runRefresh } from '../../core/server/pipeline/refresh'
import { normalizeJobs } from '../server/pipeline/normalize'
import { parseGreenhouseBoard } from '../server/pipeline/parsers/hiring/common'
import { applyDiff, recordRun } from '#layers/core/server/utils/pipeline-store'
import { fixtureFetcher, fixtureText, provenanceOf, raw } from '#layers/core/test/pipeline/fixtures'
import { wipeStore } from '#layers/core/test/pipeline/harness'

// xAI's roles moved from its own Greenhouse board (retired, no longer polled) to
// SpaceX's. The retired board's rows stay in the store as they were last read, and
// the reads pick one board per instant (terminal-hiring-boards.ts): the new board
// once it has been read, the old one before. The switch is never closures or
// openings, and an as_of before it still answers from the old board.

const sourcesYaml = fixtureText('sources.yaml')
const OLD = 'xai-greenhouse'
const OLD_AT = '2026-09-01T10:00:00.000Z'
const BEFORE_SWITCH = '2026-09-03T00:00:00.000Z'

let tick = Date.parse('2026-09-05T10:00:00Z')
const now = () => new Date((tick += 1000))

/** The old board's baseline, written the way a refresh wrote it before it was retired. */
async function seedOldBoard(): Promise<number> {
  const prov = { ...provenanceOf(OLD), fetched_at: OLD_AT }
  const snapshotId = `${OLD}:${OLD_AT}`
  const rows = parseGreenhouseBoard(
    'xai',
    fixtureText('fixtures/hiring/xai-greenhouse.json'),
    fixtureText('fixtures/hiring/xai-greenhouse-departments.json'),
    prov,
  ).rows
  const snapshot = {
    id: snapshotId,
    source_id: OLD,
    content_hash: 'a'.repeat(64),
    raw_key: `raw/${OLD}/${OLD_AT}`,
    http_status: 200,
    bytes: 1,
    ...prov,
  }
  await applyDiff(db, OLD, {
    snapshot,
    upserts: normalizeJobs(rows, snapshotId).map((e) => ({
      ...e,
      source_id: OLD,
      first_seen_at: OLD_AT,
    })),
    removed: [],
    changes: [],
    alerts: [],
  })
  await recordRun(
    db,
    {
      id: `survey:${OLD}:${OLD_AT}`,
      scope: 'survey',
      source_id: OLD,
      started_at: OLD_AT,
      status: 'baseline',
      detail: `${rows.length} entities`,
      snapshot_id: snapshotId,
      added: 0,
      removed: 0,
      modified: 0,
      source_url: prov.source_url,
      parse_basis: null,
    },
    null,
  )
  return rows.length
}

const live = async () => queryContext(sourcesYaml, (await terminalStamps(db)).poll)
const asOf = async (at: string) =>
  queryContext(sourcesYaml, await pollStampAt(db, at), undefined, at)
const xaiOf = <P extends { provider: string }>(providers: P[]) =>
  providers.find((p) => p.provider === 'xai')!

let oldCount = 0
let switchedAt = ''

beforeEach(async () => {
  tick = Date.parse('2026-09-05T10:00:00Z')
  await wipeStore()
  oldCount = await seedOldBoard()
  const report = await runRefresh(
    { db, raw, fetcher: fixtureFetcher(), sourcesYaml, now },
    'survey',
    ['xai-spacex-greenhouse'],
  )
  expect(report.sources.find((s) => s.source_id === 'xai-spacex-greenhouse')!.status).toBe(
    'baseline',
  )
  switchedAt = (await sourceReads(db)).stamps.get('xai-spacex-greenhouse')!.newest.fetched_at
})

describe('a lab that changed job boards', () => {
  it('counts only the new board now, with no closures or openings at the switch', async () => {
    const xai = xaiOf((await queryHiring(db, await live())).providers)
    expect(xai).toMatchObject({ feed: 'ok', total: 42, company_names: ['SpaceX'] })
    expect(xai.sources[0]!.source_id).toBe('xai-spacex-greenhouse')
    expect(xai.caveat).toContain('SpaceXSI')
    // The old board's rows are still stored, frozen as last read.
    const stored = (await db.select().from(schema.entities)).filter((e) => e.source_id === OLD)
    expect(stored).toHaveLength(oldCount)
    expect(await db.select().from(schema.changes)).toEqual([])
  })

  it('answers an as_of before the switch from the old board', async () => {
    const ctx = await asOf(BEFORE_SWITCH)
    const xai = xaiOf((await queryHiring(db, ctx)).providers)
    expect(xai).toMatchObject({ feed: 'ok', total: oldCount, company_names: ['SpaceXAI'] })
    expect(xai.sources[0]!.source_id).toBe(OLD)
    expect(xai.caveat).toMatch(/^Retired 2026-12-03\b/)

    const history = xaiOf((await queryHiringHistory(db, ctx)).providers)
    expect(history.series_from).toBe(OLD_AT)
    expect(history.total.at(-1)).toBe(oldCount)
    expect(history.earlier_board).toBeNull()
  })

  it('says which board answered on a read after the switch', async () => {
    const ctx = await asOf(new Date(Date.parse(switchedAt) + 3_600_000).toISOString())
    const xai = xaiOf((await queryHiring(db, ctx)).providers)
    expect(xai.total).toBe(42)
    const method = [...ctx.notes.method].join(' ')
    expect(method).toContain(`from xai-spacex-greenhouse`)
    expect(method).toContain(`since its first read at ${switchedAt}, and from ${OLD} before then`)
    expect(method).toContain('A board change, not hiring')
  })

  it('starts the history again at the new board, and marks where', async () => {
    const xai = xaiOf((await queryHiringHistory(db, await live())).providers)
    expect(xai.series_from).toBe(switchedAt)
    expect(xai.dates[0]).toBe(switchedAt.slice(0, 10))
    expect(new Set(xai.total)).toEqual(new Set([42]))
    expect(xai.earlier_board).toMatchObject({
      source_id: OLD,
      label: 'xAI Greenhouse jobs (retired board)',
      source_url: 'https://boards-api.greenhouse.io/v1/boards/xai/jobs',
      until: switchedAt,
    })
  })

  it('carries the old board’s own days, up to its last read and never the switch day', async () => {
    const xai = xaiOf((await queryHiringHistory(db, await live())).providers)
    const before = xai.earlier_board!
    // Read once, on 2026-09-01; the new board took over on 2026-09-05.
    expect(before.dates).toEqual(['2026-09-01'])
    expect(before.total).toEqual([oldCount])
    expect(before.dates.at(-1)! < xai.dates[0]!).toBe(true)
    // The same count an as_of read before the switch answers with.
    const then = xaiOf((await queryHiringHistory(db, await asOf(BEFORE_SWITCH))).providers)
    expect(before.total.at(-1)).toBe(then.total.at(-1))
    const infra = then.clusters.find((c) => c.id === before.clusters[0]!.id)!
    expect(before.clusters[0]!.series.at(-1)).toBe(infra.series.at(-1))
    expect(before.clusters[0]!.series.at(-1)).toBeGreaterThan(0)
  })
})
