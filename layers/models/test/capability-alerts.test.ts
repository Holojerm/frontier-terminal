import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'

import eciCsv from '~~/fixtures/recipes/epoch-eci.csv?raw'
import { runRecipes } from '#layers/core/server/recipes/run'
import { JUDGE_EXCLUDED_ENTITY_TYPES } from '#layers/core/server/pipeline/judge/pending'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { EPOCH_ECI } from '../server/recipes/epoch-eci'
import {
  BACKFILL_DAYS,
  CAPABILITY_RULE,
  frontierMoves,
  writeCapabilityAlerts,
  type ScoredModel,
} from '../server/pipeline/capability-alerts'

// The capability rule: a model new to Epoch's file that tops its weight group alerts once;
// refits, renames, backfills and unreleased models never do. The store is filled through the
// real recipe, from the fixture fetched 2026-12-05 and an earlier file edited from it.

const m = (
  model: string,
  eci: number,
  group = 'Closed weights',
  released = '2026-11-01',
  organization = 'OpenAI',
  accessibility = 'API access',
): ScoredModel => ({
  model,
  organization,
  released,
  eci,
  ci_low: eci - 2,
  ci_high: eci + 2,
  group,
  accessibility,
  source_url: 'https://epoch.ai/data/eci_scores.csv',
  fetched_at: '2026-12-05T06:00:00.000Z',
})

describe('the capability rule, pure', () => {
  const earlier = [
    m('A', 160),
    m('O', 150, 'Open weights'),
    m('Old name', 155, 'Closed weights', '2026-11-20'),
  ]

  it('flags a new model only when it tops its own group', () => {
    const later = [
      m('A', 158), // a refit: listed before, never news
      m('O', 150, 'Open weights'),
      m('Old name', 155, 'Closed weights', '2026-11-20'),
      m('Top', 165),
      m('Middling', 159),
      m('Open top', 152, 'Open weights', '2026-11-25', 'Moonshot'),
    ]
    const moves = frontierMoves(earlier, later, '2026-12-05')
    expect(moves.map((x) => [x.model.model, x.rival?.model, x.closed?.model ?? null])).toEqual([
      ['Top', 'Middling', null],
      ['Open top', 'O', 'Top'],
    ])
  })

  it('skips a rename, a backfill, an unreleased model and a refit that reorders the top', () => {
    const later = [
      m('A', 170), // refit to the top: not new
      m('O', 150, 'Open weights'),
      m('New name', 175, 'Closed weights', '2026-11-20'), // Old name, renamed
      m('Late', 180, 'Closed weights', '2026-09-01'), // added long after release
      m('Hidden', 190, 'Closed weights', '2026-11-30', 'OpenAI', 'Unreleased'),
    ]
    expect(frontierMoves(earlier, later, '2026-12-05')).toEqual([])
    expect(BACKFILL_DAYS).toBe(60)
  })
})

const raw = { put: async (key: string, body: string) => void (await env.BLOB.put(key, body)) }
const ok = (body: string) => ({ ok: true as const, status: 200, text: body, bytes: body.length })
const fill = async (body: string, at: string) => {
  const results = await runRecipes(
    db,
    { raw, fetcher: async () => ok(body), now: () => new Date(at) },
    [EPOCH_ECI],
  )
  expect(results.map((r) => r.status)).toEqual(['ok'])
}

/** The fixture without some models, and with every other score nudged: a refit. */
function earlierFile(drop: readonly string[]): string {
  const [head, ...lines] = eciCsv.trimEnd().split('\n')
  const kept = lines
    .filter((l) => !drop.some((d) => l.startsWith(`${d},`)))
    .map((l) => {
      const cells = l.split(',')
      // Model,Display name,eci,eci_ci_low,eci_ci_high,...: lower all three by 0.5 where numeric.
      for (const i of [2, 3, 4])
        if (cells[i] && /^\d/.test(cells[i]!)) cells[i] = String(Number(cells[i]) - 0.5)
      return cells.join(',')
    })
  return [head, ...kept].join('\n') + '\n'
}

// The runner skips a body it fetched last time, so a reset clears its run log too.
const reset = async () => {
  for (const t of [schema.alerts, schema.changes, schema.recipeObservations, schema.recipeRuns])
    await db.delete(t)
}

describe('the capability rule over a seeded store', () => {
  beforeEach(reset)

  it('alerts once for each new model that tops its group, on the pricing topic', async () => {
    // Claude Fable 5.2 tops the closed models, Kimi K3.1 Pro the open ones; GPT-6.2 Astra is new
    // but below Claude Fable 5.2, so it is not news.
    await fill(
      earlierFile(['Claude Fable 5.2', 'Kimi K3.1 Pro', 'GPT-6.2 Astra']),
      '2026-11-30T06:00:00Z',
    )
    await fill(eciCsv, '2026-12-05T06:00:00Z')
    const now = new Date('2026-12-05T12:00:00Z')
    expect(await writeCapabilityAlerts(db, now)).toEqual({ written: 2, findings: 2 })

    const alerts = await db.select().from(schema.alerts)
    expect(alerts.map((a) => [a.rule, a.severity, a.headline]).sort()).toEqual([
      [
        CAPABILITY_RULE,
        'notable',
        'Anthropic’s Claude Fable 5.2 tops Epoch AI’s index of closed-weight models at 172.9',
      ],
      [
        CAPABILITY_RULE,
        'notable',
        'Moonshot AI’s Kimi K3.1 Pro tops Epoch AI’s index of open-weight models at 160.9',
      ],
    ])
    const kimi = alerts.find((a) => a.headline.includes('Kimi'))!
    expect(kimi.explanation).toContain('released 2026-10-23')
    expect(kimi.explanation).toContain('Its file of 2026-11-30 did not list it.')
    expect(kimi.explanation).toContain(
      'The best closed-weight model in the same file, Claude Fable 5.2, scores 172.9.',
    )

    const changes = await db.select().from(schema.changes)
    expect(changes.map((c) => [c.entity_type, c.change_type, c.provider]).sort()).toEqual([
      ['capability', 'added', 'anthropic'],
      ['capability', 'added', 'moonshot'],
    ])
    const ctx = queryContext(fixtureText('sources.yaml'), null, () => now)
    const feed = await queryAlerts(db, ctx, 20, 'alert', { topic: 'pricing' })
    expect(feed.rows.flatMap((a) => a.changes.map((c) => c.summary)).sort()).toEqual([
      'Claude Fable 5.2 · ECI 172.9 · 2026-12-05',
      'Kimi K3.1 Pro · ECI 160.9 · 2026-12-05',
    ])
    // Re-running on the same reads writes nothing twice.
    expect((await writeCapabilityAlerts(db, now)).written).toBe(0)
  })

  it('writes nothing for a refit alone, a stale file, or a single file', async () => {
    await fill(earlierFile([]), '2026-11-30T06:00:00Z')
    await fill(eciCsv, '2026-12-05T06:00:00Z')
    expect((await writeCapabilityAlerts(db, new Date('2026-12-05T12:00:00Z'))).written).toBe(0)
    await reset()
    await fill(earlierFile(['Claude Fable 5.2']), '2026-11-30T06:00:00Z')
    await fill(eciCsv, '2026-12-05T06:00:00Z')
    expect((await writeCapabilityAlerts(db, new Date('2026-12-20T12:00:00Z'))).written).toBe(0)
    await reset()
    await fill(eciCsv, '2026-12-05T06:00:00Z')
    expect((await writeCapabilityAlerts(db, new Date('2026-12-05T12:00:00Z'))).written).toBe(0)
  })

  it('keeps its rows from the judge', () => {
    expect(JUDGE_EXCLUDED_ENTITY_TYPES).toContain('capability')
  })
})
