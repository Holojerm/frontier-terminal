import { beforeEach, describe, expect, it } from 'vitest'

import {
  contentHashOfText,
  SnapshotRow,
  StoredEntityRow,
} from '../../../core/server/utils/contracts'
import { normalizeRankings } from '../../server/pipeline/normalize'
import { parseOpenRouterRankings } from '../../server/pipeline/parsers/openrouter-rankings'
import { runRefresh, type RefreshDeps } from '../../../core/server/pipeline/refresh'
import { fixtureText, raw } from '#layers/core/test/pipeline/fixtures'

// Production holds rankings from before the live source began (backfilled
// 2026-11-20), each citing a windowed URL. A live tick must neither re-read
// nor remove them.

const SOURCE_ID = 'openrouter-rankings-daily'
const FIXTURE = 'fixtures/rankings/openrouter-rankings-daily.json'
const OLD_DAY = '2025-01-01'
const OLD_URL = `https://openrouter.ai/api/v1/datasets/rankings-daily?start_date=${OLD_DAY}&end_date=${OLD_DAY}`

/** One stored row from before the live series, as the backfill wrote it. */
function olderRow() {
  const fetched_at = '2026-11-20T12:00:00.000Z'
  const text = JSON.stringify({
    data: [{ date: OLD_DAY, model_permaslug: 'other', total_tokens: '7' }],
    meta: { as_of: fetched_at, version: 'v1', start_date: OLD_DAY, end_date: OLD_DAY },
  })
  const snapshot = SnapshotRow.parse({
    id: `${SOURCE_ID}:${fetched_at}`,
    source_id: SOURCE_ID,
    content_hash: contentHashOfText(text),
    raw_key: `raw/${SOURCE_ID}/${fetched_at}.json`,
    http_status: 200,
    bytes: text.length,
    source_url: OLD_URL,
    fetched_at,
  })
  const { rows } = parseOpenRouterRankings(text, { source_url: OLD_URL, fetched_at })
  const entities = normalizeRankings(rows, snapshot.id).map((row) =>
    StoredEntityRow.parse({ ...row, source_id: SOURCE_ID, first_seen_at: fetched_at }),
  )
  return { snapshot, entities }
}

describe('rankings stored before the live source', () => {
  let tick = Date.parse('2026-09-09T12:01:00Z')
  const deps = (text: string): RefreshDeps => ({
    db,
    raw,
    fetcher: (async () => ({ ok: true, status: 200, text, bytes: text.length })) as SourceFetcher,
    sourcesYaml: fixtureText('sources.yaml'),
    now: () => new Date((tick += 1000)),
  })

  beforeEach(async () => {
    for (const table of [
      schema.sourceRuns,
      schema.sourceStats,
      schema.changes,
      schema.entities,
      schema.snapshots,
    ]) {
      await db.delete(table)
    }
  })

  it('survive a live tick, which logs only its own revision', async () => {
    const live = fixtureText(FIXTURE)
    await runRefresh(deps(live), 'survey', [SOURCE_ID])

    const back = olderRow()
    await db.insert(schema.snapshots).values(back.snapshot)
    await db.insert(schema.entities).values(back.entities)

    const doc = JSON.parse(live) as { data: { date: string; total_tokens: string }[] }
    doc.data.find((r) => r.date === '2026-09-08')!.total_tokens = '1'
    const report = await runRefresh(deps(JSON.stringify(doc)), 'survey', [SOURCE_ID])
    expect(report.sources[0]).toMatchObject({ status: 'ok', added: 0, removed: 0, modified: 1 })

    const changes = await db.select().from(schema.changes)
    expect(changes.map((c) => c.change_type)).toEqual(['modified'])
    const kept = await db.select().from(schema.entities)
    expect(kept).toHaveLength(1531)
    expect(kept.find((e) => e.entity_key === `ranking:${OLD_DAY}:other`)).toMatchObject({
      source_url: OLD_URL,
    })
  })
})
