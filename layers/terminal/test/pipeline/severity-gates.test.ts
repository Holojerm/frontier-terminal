import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'

import { remappedKey } from '../../../pricing/server/pipeline/judge/class-map'
import { incidentCounts } from '#layers/core/server/pipeline/judge/pending'
import { clampRoutineAlerts } from '../../server/pipeline/judge/severity-gates'
import { submitJudgeRun } from '../../../core/server/pipeline/judge/submit'
import { modelFloorAlerts } from '../../../models/server/pipeline/model-floor'
import {
  EIGHT_K_ITEMS_FROM,
  parseEdgarSubmissions,
} from '../../../companies/server/pipeline/parsers/sec/edgar-submissions'
import { eightKItems, isRoutine8K } from '../../../companies/server/pipeline/parsers/sec/forms'
import { parseCikWhitelistBlock } from '../../../companies/server/pipeline/parsers/sec/whitelist'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'

// The severity rules outside the hiring floor: routine 8-Ks and minor price
// moves stored as ticker lines, the incident window, and the model floor's
// memory of slugs a catalog has dropped.

const AT = '2026-11-09T18:00:00.000Z'
const URL = 'https://example.com/source'

let seq = 0
function change(
  entity_type: string,
  change_type: 'added' | 'removed' | 'modified',
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  detected_at = AT,
  provider = 'openai',
): ChangeRow {
  const n = ++seq
  return ChangeRow.parse({
    id: contentHash({ n }),
    entity_key: `${entity_type}:${provider}:${n}`,
    entity_type,
    provider,
    change_type,
    before_hash: before ? contentHash(before) : null,
    after_hash: after ? contentHash(after) : null,
    before_json: before ? JSON.stringify(before) : null,
    after_json: after ? JSON.stringify(after) : null,
    detected_at,
    source_url: URL,
    fetched_at: detected_at,
  })
}

const price = (model_slug: string, tier: string | null, input: number, output: number) => ({
  provider: 'openai',
  model_slug,
  tier,
  context_window: null,
  input_per_mtok: input,
  cached_input_per_mtok: null,
  output_per_mtok: output,
  currency: 'USD',
  effective_from: null,
  effective_until: null,
  notes: null,
})

const eightK = (items?: string[]) => ({
  accession_no: `acc-${++seq}`,
  form: '8-K',
  file_date: '2026-11-09',
  ciks: ['0000789019'],
  display_names: ['MICROSOFT CORP'],
  whitelist_cik: '0000789019',
  ...(items ? { items } : {}),
})

const alertOn = (...cited: ChangeRow[]) => ({
  severity: 'notable' as const,
  headline: 'A headline',
  change_ids: cited.map((c) => c.id),
})

const TRACKED = new Set(['openai:gpt-flagship'])
const gate = (...cited: ChangeRow[]) =>
  clampRoutineAlerts([alertOn(...cited)], cited, TRACKED).alerts[0]!.severity

describe('8-K items', () => {
  it('captions known items and keeps unknown numbers bare', () => {
    expect(eightKItems('2.02, 9.01,6.05')).toEqual([
      '2.02 Results of Operations and Financial Condition',
      '9.01 Financial Statements and Exhibits',
      '6.05',
    ])
    expect(eightKItems('')).toEqual([])
  })

  it('calls an 8-K routine only when every item is', () => {
    expect(isRoutine8K(eightKItems('7.01,9.01'))).toBe(true)
    expect(isRoutine8K(eightKItems('1.01,9.01'))).toBe(false)
    expect(isRoutine8K([])).toBe(false)
  })

  it('stores a routine 8-K as info, and leaves one with no items to the judge', () => {
    expect(gate(change('filing', 'added', null, eightK(eightKItems('8.01'))))).toBe('info')
    expect(gate(change('filing', 'added', null, eightK(eightKItems('5.02'))))).toBe('notable')
    expect(gate(change('filing', 'added', null, eightK()))).toBe('notable')
  })
})

describe('8-K items on the submissions feed', () => {
  it('sets them from the cutoff only, so stored filings do not diff', () => {
    const { rows } = parseEdgarSubmissions(
      JSON.stringify({
        cik: '789019',
        name: 'MICROSOFT CORP',
        filings: {
          recent: {
            accessionNumber: ['new', 'old', 'report'],
            form: ['8-K', '8-K', '10-Q'],
            filingDate: [EIGHT_K_ITEMS_FROM, '2026-11-08', EIGHT_K_ITEMS_FROM],
            items: ['2.02,9.01', '5.02', ''],
          },
        },
      }),
      parseCikWhitelistBlock(fixtureText('sources.yaml')),
      { source_url: URL, fetched_at: AT },
    )
    const by = new Map(rows.map((r) => [r.accession_no, r]))
    expect(by.get('new')?.items).toEqual(eightKItems('2.02,9.01'))
    expect(by.get('old')).not.toHaveProperty('items')
    expect(by.get('report')).not.toHaveProperty('items')
  })
})

describe('pricing materiality', () => {
  const was = price('gpt-mini', null, 1, 2)

  it('lowers discount-tier, cached-only and delisting moves on untracked models', () => {
    const batch = price('gpt-mini', 'batch', 0.5, 1)
    expect(gate(change('model', 'modified', batch, { ...batch, input_per_mtok: 0.4 }))).toBe('info')
    expect(gate(change('model', 'modified', was, { ...was, cached_input_per_mtok: 0.1 }))).toBe(
      'info',
    )
    expect(gate(change('model', 'removed', was, null))).toBe('info')
  })

  it('keeps a list-price change, a new SKU, and anything on a tracked model', () => {
    const flagship = price('gpt-flagship', 'batch', 5, 10)
    expect(gate(change('model', 'modified', was, { ...was, output_per_mtok: 3 }))).toBe('notable')
    expect(gate(change('model', 'added', null, price('gpt-new', 'batch', 1, 2)))).toBe('notable')
    expect(gate(change('model', 'removed', flagship, null))).toBe('notable')
  })

  it('keeps an alert that also cites something the rules do not cover', () => {
    const minor = change('model', 'removed', was, null)
    const launch = change('model', 'added', null, price('gpt-new', null, 1, 2))
    expect(gate(minor, launch)).toBe('notable')
  })
})

describe('a class-map sentence gone from the page', () => {
  const sentence = (model_slug: string, present: boolean) => ({
    provider: 'google',
    class: 'balanced',
    model_slug,
    basis: 'A sentence the vendor has since reworded.',
    present,
  })
  const gone = (model_slug = 'gemini-4-hydrogen') =>
    change(
      'recommendation',
      'modified',
      sentence(model_slug, true),
      sentence(model_slug, false),
      AT,
      'google',
    )
  const severity = (cited: ChangeRow[], remapped: ReadonlySet<string> = new Set()) =>
    clampRoutineAlerts([alertOn(...cited)], cited, TRACKED, new Set(), remapped).alerts[0]!.severity

  // Alibaba's models page lost all three quoted sentences on 2026-12-08, and the judge
  // rated it notable: the cells went under review, and Alibaba did nothing a reader acts on.
  it('is a ticker line while the cell is re-quoted or left under review', () => {
    const cited = [gone()]
    const { alerts, clamped } = clampRoutineAlerts([alertOn(...cited)], cited, TRACKED)
    expect(alerts[0]!.severity).toBe('info')
    expect(clamped).toEqual([
      {
        headline: 'A headline',
        from: 'notable',
        to: 'info',
        detail: 'a class-map sentence gone from the page, the cell not moved to another model',
      },
    ])
    expect(severity([gone(), gone('gemini-4-argon')])).toBe('info')
  })

  it('stays an alert when the run moved the cell to another model', () => {
    const moved = new Set([remappedKey({ provider: 'google', class: 'balanced' })])
    expect(severity([gone()], moved)).toBe('notable')
    expect(severity([gone()], new Set(['google:flagship']))).toBe('info')
  })

  it('stays an alert beside a change the rule does not cover', () => {
    const launch = change('model', 'added', null, price('gemini-new', null, 1, 2), AT, 'google')
    expect(severity([gone(), launch])).toBe('notable')
  })

  it('leaves a sentence still on the page to the judge', () => {
    const back = change(
      'recommendation',
      'modified',
      sentence('gemini-4-hydrogen', false),
      sentence('gemini-4-hydrogen', true),
      AT,
      'google',
    )
    expect(severity([back])).toBe('notable')
  })
})

describe('with the database', () => {
  beforeEach(async () => {
    await db.delete(schema.alerts)
    await db.delete(schema.changes)
    await db.delete(schema.judgeRuns)
  })

  it('applies the gates at the submit gate and reports them', async () => {
    const filing = change('filing', 'added', null, eightK(eightKItems('7.01,9.01')))
    await insertRows(db, 'changes', [filing])
    const report = await submitJudgeRun(
      db,
      JSON.stringify({
        alerts: [
          {
            severity: 'notable',
            headline: 'MICROSOFT CORP files an 8-K',
            explanation: 'MICROSOFT CORP filed an 8-K.',
            change_ids: [filing.id],
          },
        ],
        judged_through: AT,
        change_ids_seen: [filing.id],
      }),
      { clusters: [], now: new Date('2026-11-09T19:00:00Z') },
    )
    expect(report.clamped).toEqual([
      {
        headline: 'MICROSOFT CORP files an 8-K',
        from: 'notable',
        to: 'info',
        detail: 'an 8-K with routine items only',
      },
    ])
    const [stored] = await db.select().from(schema.alerts)
    expect(stored?.severity).toBe('info')
  })

  it('counts added incidents over the window, only when one is pending', async () => {
    const now = new Date(AT)
    const recent = change('incident', 'added', null, { title: 'a' }, '2026-11-09T06:00:00.000Z')
    const old = change('incident', 'added', null, { title: 'b' }, '2026-11-07T06:00:00.000Z')
    await insertRows(db, 'changes', [recent, old])

    expect(await incidentCounts(db, [recent], now)).toEqual({
      window_hours: 24,
      providers: [{ provider: 'openai', added: 1 }],
    })
    expect(await incidentCounts(db, [], now)).toEqual({ window_hours: 24, providers: [] })
  })

  const listed = (slug: string, detected_at = AT) =>
    change('model', 'added', null, price(slug, null, 1, 2), detected_at)

  it('announces a slug nothing has listed', async () => {
    const [alert, ...rest] = await modelFloorAlerts(db, 'src', [listed('gpt-brand-new')])
    expect(rest).toEqual([])
    expect(alert!.headline).toContain('gpt-brand-new')
  })

  it('does not announce a slug the change log already added', async () => {
    await insertRows(db, 'changes', [listed('gpt-returning', '2026-08-25T22:16:00.000Z')])
    expect(await modelFloorAlerts(db, 'src', [listed('gpt-returning')])).toEqual([])
  })

  it('does not announce a parser reading a table cell as a slug', async () => {
    expect(await modelFloorAlerts(db, 'src', [listed('gpt-5-(for-prompts-over-100,000)')])).toEqual(
      [],
    )
  })
})

describe('migration 0080: the caps on alerts stored before them', () => {
  beforeEach(async () => {
    await db.delete(schema.alerts)
    await db.delete(schema.changes)
    await db.delete(schema.classMapDecisions)
  })

  const stored = (id: string, severity: string, cited: readonly ChangeRow[]) => ({
    id,
    severity,
    headline: id,
    explanation: 'fixture',
    change_ids: JSON.stringify(cited.map((c) => c.id)),
    rule: 'agent-judge',
    created_at: AT,
    source_url: URL,
    fetched_at: AT,
  })
  const sentence = (provider: string, cls: string, model_slug: string, present: boolean) => ({
    provider,
    class: cls,
    model_slug,
    basis: 'A quoted sentence.',
    present,
  })
  const gone = (provider: string, cls: string, model_slug: string) =>
    change(
      'recommendation',
      'modified',
      sentence(provider, cls, model_slug, true),
      sentence(provider, cls, model_slug, false),
      AT,
      provider,
    )

  async function migrate() {
    const migration = env.TEST_MIGRATIONS.find((m) =>
      m.name.startsWith('0080_correct_alert_severity_caps'),
    )!
    await env.DB.batch(migration.queries.map((q) => env.DB.prepare(q)))
    const rows = await db.select().from(schema.alerts)
    return Object.fromEntries(rows.map((r) => [r.id, r.severity]))
  }

  it('lowers critical hiring-only alerts and drifted quotes, and nothing else', async () => {
    const dark = [1, 2, 3].map(() =>
      change('job', 'removed', { department: 'Data Science & Analytics' }, null, AT, 'anthropic'),
    )
    const filing = change('filing', 'added', null, eightK(eightKItems('2.02')))
    const alibaba = [
      gone('alibaba', 'flagship', 'qwen4-max'),
      gone('alibaba', 'balanced', 'qwen3.7-plus'),
    ]
    const argon = gone('google', 'flagship', 'gemini-4-argon')
    await insertRows(db, 'changes', [...dark, filing, ...alibaba, argon])
    // Google's flagship cell was later moved to another model: the vendor re-pointed.
    await db.insert(schema.classMapDecisions).values([
      {
        id: 'decision-1',
        provider: 'google',
        class: 'flagship',
        model_slug: 'gemini-5-argon',
        basis: 'Our most capable model.',
        basis_source_id: 'google-models-md',
        decided_at: '2026-11-10T00:00:00.000Z',
        decided_by: 'judge',
        source_url: URL,
        fetched_at: AT,
      },
    ])
    await insertRows(db, 'alerts', [
      stored('dark', 'critical', dark),
      stored('hiring-notable', 'notable', dark.slice(0, 2)),
      stored('cross-axis', 'critical', [dark[0]!, filing]),
      stored('alibaba', 'notable', alibaba),
      stored('argon', 'notable', [argon]),
      stored('missing', 'critical', [change('job', 'removed', {}, null)]),
    ])

    expect(await migrate()).toEqual({
      dark: 'notable',
      'hiring-notable': 'notable',
      'cross-axis': 'critical',
      alibaba: 'info',
      argon: 'notable',
      // A cited change no longer stored proves nothing: left as it is.
      missing: 'critical',
    })
  })
})
