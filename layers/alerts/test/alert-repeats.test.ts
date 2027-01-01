import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { slimAlerts } from '../app/utils/overview-strip'
import {
  keptRepeatIds,
  readRepeatIds,
  withoutJudgeRepeats,
} from '../server/pipeline/stored-repeats'
import { freshRepeats, repeatAlertIds, type RepeatCandidate } from '../shared/utils/alert-repeats'

// The 2026-12-07 audit of /alerts, on production's rows: OpenAI's gpt-5.6-sol
// raise twice (the judge read the pricing page, then the model page, 90 minutes
// apart); Alibaba's qwen4-35b-a3b twice in one minute (the model floor, then the
// judge on the same change); Google's gemini-4-live and gemini-4-live-translate
// three times (a floor alert per model, then a judge alert citing both). And
// thirteen company alerts the Lab filter could not find, each under "Other":
// NVIDIA's late 10-Q and 8-Ks, SpaceX's 8-Ks, Marvell's 10-Q, Epoch's data
// centers, the B200 rental median.

interface Recorded {
  alerts: (typeof schema.alerts.$inferInsert & { change_ids: string[] })[]
  changes: (typeof schema.changes.$inferInsert)[]
}
const RECORDED = JSON.parse(fixtureText('fixtures/alerts/repeats-and-companies.json')) as Recorded

const NOW = new Date('2026-12-07T12:00:00Z')
const ctx = () => queryContext(fixtureText('sources.yaml'), null, () => NOW)

async function seed() {
  await db.delete(schema.alertCites)
  await db.delete(schema.alerts)
  await db.delete(schema.changes)
  // Changes first: the alert insert trigger reads them into alert_cites.
  for (const c of RECORDED.changes) await db.insert(schema.changes).values(c)
  for (const a of RECORDED.alerts) {
    await db.insert(schema.alerts).values({ ...a, change_ids: JSON.stringify(a.change_ids) })
  }
}

const ids = (data: AlertsData) => data.rows.map((r) => r.id.slice(0, 8))

describe('one event, one alert', () => {
  beforeEach(seed)

  it('hides the alerts that repeat a better one of their day, keeping the rule’s and the richer', async () => {
    const all = await queryAlerts(db, ctx(), 100, 'all')
    const shown = ids(all)
    // gpt-5.6-sol: the pricing-page alert citing all eight tiers stays; the model page's
    // single-row repeat 90 minutes later goes.
    expect(shown).toContain('d45e67c8')
    expect(shown).not.toContain('b6f94b3c')
    // qwen4-35b-a3b: the model floor's launch stays, the judge's restatement goes, and the
    // delisting the same day is its own event.
    expect(shown).toContain('3f36c755')
    expect(shown).not.toContain('c90e8745')
    expect(shown).toContain('3958b1cb')
    // gemini-4-live: one floor alert per model, the judge's combined row goes.
    expect(shown).toContain('7fa92489')
    expect(shown).toContain('3ac934d9')
    expect(shown).not.toContain('d799cc8e')
    expect(shown).toHaveLength(RECORDED.alerts.length - 3)
    // No two shown alerts cite the same change of the same entity on the same day.
    const seen = new Set<string>()
    for (const a of all.rows) {
      for (const c of new Set(
        a.changes.map((c) => `${a.created_at.slice(0, 10)} ${c.change_type} ${c.entity_key}`),
      )) {
        expect(seen.has(c), c).toBe(false)
        seen.add(c)
      }
    }
  })

  it('counts the total after hiding repeats, so a small page still reaches it', async () => {
    // Production, 2026-12-09: 50 rows fetched, 47 shown, "47 of 229" with 229 counting repeats.
    const all = await queryAlerts(db, ctx(), 100, 'all')
    expect(all.total).toBe(RECORDED.alerts.length - 3)
    expect(all.total).toBe(all.rows.length)
    const page = await queryAlerts(db, ctx(), 2, 'all')
    expect(page.total).toBe(all.total)
    const google = await queryAlerts(db, ctx(), 1, 'alert', { lab: 'google', topic: 'pricing' })
    expect(google.total).toBe(2)
  })

  it('hides a repeat the same way on a filtered page', async () => {
    const google = await queryAlerts(db, ctx(), 100, 'alert', { lab: 'google', topic: 'pricing' })
    expect(ids(google)).toEqual(['3ac934d9', '7fa92489'])
  })

  it('stops the judge storing a repeat of a stored alert (the writer’s side)', () => {
    const candidate = (prefix: string): RepeatCandidate => {
      const a = RECORDED.alerts.find((x) => x.id!.startsWith(prefix))!
      return {
        id: a.id!,
        severity: a.severity as RepeatCandidate['severity'],
        rule: a.rule,
        created_at: a.created_at,
        cites: a.change_ids.map((id) => RECORDED.changes.find((c) => c.id === id)!),
      }
    }
    const stored = ['3f36c755', '7fa92489', '3ac934d9', 'd45e67c8'].map(candidate)
    const fresh = ['c90e8745', 'd799cc8e', 'b6f94b3c', '3958b1cb'].map(candidate)
    expect([...freshRepeats(fresh, stored)].map((id) => id.slice(0, 8)).sort()).toEqual([
      'b6f94b3c',
      'c90e8745',
      'd799cc8e',
    ])
    // A critical judgment over a notable floor alert is not a repeat: it outranks it.
    const critical = { ...candidate('c90e8745'), severity: 'critical' as const }
    expect(freshRepeats([critical], stored).size).toBe(0)
    // A day later the same entity is news again.
    const later = { ...candidate('c90e8745'), created_at: '2026-12-05T03:00:54.290Z' }
    expect(freshRepeats([later], stored).size).toBe(0)
  })

  it('drops the judge’s repeats at its screen, against what the rules stored first', async () => {
    const judged = ['c90e8745', 'd799cc8e', 'b6f94b3c']
    await db.delete(schema.alertCites)
    await db.delete(schema.alerts)
    for (const a of RECORDED.alerts.filter((x) => !judged.includes(x.id!.slice(0, 8)))) {
      await db.insert(schema.alerts).values({ ...a, change_ids: JSON.stringify(a.change_ids) })
    }
    const sent = judged.map((prefix) => {
      const a = RECORDED.alerts.find((x) => x.id!.startsWith(prefix))!
      return {
        severity: a.severity as 'notable',
        headline: a.headline,
        explanation: a.explanation,
        change_ids: a.change_ids,
      }
    })
    // The screen reads only id, fetched_at, entity_key and change_type of a cited row.
    const cited = RECORDED.changes as ChangeRow[]
    expect(await withoutJudgeRepeats(db, sent, cited)).toEqual([])
    // A critical reading of the same launch outranks the floor's notable alert: stored.
    const critical = { ...sent[0]!, severity: 'critical' as const }
    expect(await withoutJudgeRepeats(db, [critical], cited)).toEqual([critical])
  })

  it('stores one of two judge alerts in a batch that cite the same changes, the higher ranked', async () => {
    await db.delete(schema.alertCites)
    await db.delete(schema.alerts)
    const a = RECORDED.alerts.find((x) => x.id!.startsWith('c90e8745'))!
    const reading = (severity: 'info' | 'notable', headline: string) => ({
      severity,
      headline,
      explanation: a.explanation,
      change_ids: a.change_ids,
    })
    const minor = reading('info', 'A minor reading')
    const major = reading('notable', a.headline)
    const cited = RECORDED.changes as ChangeRow[]
    expect(await withoutJudgeRepeats(db, [minor, major], cited)).toEqual([major])
    // Citing one change the other doesn't makes it its own event: both store.
    const narrower = { ...minor, change_ids: a.change_ids.slice(0, 1) }
    const other = RECORDED.alerts.find(
      (x) => !x.change_ids.some((id) => a.change_ids.includes(id)),
    )!
    const wider = { ...major, change_ids: [...a.change_ids, other.change_ids[0]!] }
    expect(await withoutJudgeRepeats(db, [narrower, wider], cited)).toEqual([wider])
    expect(
      await withoutJudgeRepeats(db, [minor, { ...major, change_ids: other.change_ids }], cited),
    ).toHaveLength(2)
  })

  it('never folds a day’s alerts into the weekly hiring roll-up', () => {
    const cites = [{ entity_key: 'job:xai:1', change_type: 'removed' }]
    const at = '2026-12-07T09:01:18.964Z'
    expect(
      repeatAlertIds([
        { id: 'rollup', severity: 'notable', rule: 'hiring-rollup', created_at: at, cites },
        { id: 'judge', severity: 'notable', rule: 'agent-judge', created_at: at, cites },
      ]).size,
    ).toBe(0)
  })
})

describe('company alerts under a lab and a ticker', () => {
  beforeEach(seed)

  it('finds a parent’s or issuer’s filing under its lab: SpaceX under xAI, Alphabet under Google', async () => {
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { lab: 'xai' }))).toEqual([
      'b8c0b885',
      '6ea25cc1',
      'a0672659',
    ])
    const google = ids(await queryAlerts(db, ctx(), 100, 'all', { lab: 'google' }))
    expect(google).toContain('c4382b0a') // Alphabet's 8-K
    expect(google).toContain('abb9741b') // Google Red Oak, owned by Google
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { lab: 'meta' }))).toEqual(['e2a24fb8'])
    // Colossus 2 is SpaceXAI's site with Anthropic among its users.
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { lab: 'anthropic' }))).toEqual([
      '6ea25cc1',
    ])
    // Lab with topic: one cited row has both.
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { lab: 'xai', topic: 'compute' }))).toEqual(
      ['6ea25cc1'],
    )
  })

  it('finds a company’s alerts by ticker', async () => {
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { company: 'NVDA' }))).toEqual([
      '4a550c41',
      '48e99135',
      'bf88d838',
      '11fb111d',
    ])
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { company: 'MRVL' }))).toEqual(['c6a29b4e'])
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { company: 'SPCX' }))).toEqual([
      'b8c0b885',
      'a0672659',
    ])
    expect(ids(await queryAlerts(db, ctx(), 100, 'all', { company: 'AMZN' }))).toEqual([])
  })

  it('labels the Lab column with the lab, else the ticker, else Other', async () => {
    const all = await queryAlerts(db, ctx(), 100, 'all')
    const label = (prefix: string) => alertLabLabel(all.rows.find((r) => r.id.startsWith(prefix))!)
    expect(label('4a550c41')).toBe('NVDA')
    expect(label('c6a29b4e')).toBe('MRVL')
    expect(label('b8c0b885')).toBe('xAI')
    expect(label('c4382b0a')).toBe('Google')
    expect(label('e2a24fb8')).toBe('Meta')
    expect(label('abb9741b')).toBe('Google')
    expect(label('6ea25cc1')).toBe('xAI, Anthropic')
    // Nothing names a company or a lab: a GPU rental median, a carrier's data center.
    expect(label('51af3646')).toBe('Other')
    expect(label('e604cfa3')).toBe('Other')
    // The slimmed rows the pages render keep what the label reads.
    expect(alertLabLabel(slimAlerts(all.rows).find((r) => r.id.startsWith('4a550c41'))!)).toBe(
      'NVDA',
    )
  })
})

describe('keptRepeatIds', () => {
  beforeEach(seed)

  it('ranks the log once however many payloads ask, and again once an alert is stored', async () => {
    const read = vi.fn((d: typeof db) => readRepeatIds(d))
    const repeats = keptRepeatIds(read)
    const before = await repeats(db)
    expect(before.size).toBe(3)
    await repeats(db)
    expect(read).toHaveBeenCalledTimes(1)

    // A second telling of an alert already shown, stored after the copy was kept.
    const shown = RECORDED.alerts.find((a) => a.id.startsWith('3f36c755'))!
    await db.insert(schema.alerts).values({
      ...shown,
      id: 'retold',
      rule: 'agent-judge',
      severity: 'info',
      change_ids: JSON.stringify(shown.change_ids),
    })
    expect(await repeats(db)).toContain('retold')
    expect(read).toHaveBeenCalledTimes(2)
  })
})
