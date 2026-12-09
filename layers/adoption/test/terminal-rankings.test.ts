import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'

import { runRefresh, type RefreshDeps } from '../../core/server/pipeline/refresh'
import { EXPORT_TABLES } from '#server/registries/export-tables'
import { fixtureText, raw } from '#layers/core/test/pipeline/fixtures'
import { wipeStore } from '#layers/core/test/pipeline/harness'

// The share arithmetic without a database, then the query against the real
// D1 in each of the three states the panel has to render honestly.

const PROV = {
  source_url: 'https://openrouter.ai/api/v1/datasets/rankings-daily',
  fetched_at: '2026-09-07T10:00:00Z',
}
const day = (offset: number) => daysBefore('2026-09-30', offset)

/** N days of synthetic observations, newest = 2026-09-30. Tokens per provider
 * per day are fixed so every expected share below is arithmetic on them. */
function synthetic(days: number): RankingObservation[] {
  const rows: RankingObservation[] = []
  for (let i = 0; i < days; i++) {
    const date = day(i)
    const older = i >= 7 // the prior window and beyond carry a different mix
    rows.push(
      {
        date,
        provider: 'openai',
        model_permaslug: 'openai/a',
        total_tokens: older ? 300 : 200,
        ...PROV,
      },
      { date, provider: 'openai', model_permaslug: 'openai/b', total_tokens: 100, ...PROV },
      {
        date,
        provider: 'anthropic',
        model_permaslug: 'anthropic/a',
        total_tokens: older ? 200 : 300,
        ...PROV,
      },
      { date, provider: 'google', model_permaslug: 'google/a', total_tokens: 100, ...PROV },
      { date, provider: 'xai', model_permaslug: 'x-ai/a', total_tokens: 50, ...PROV },
      { date, provider: 'other', model_permaslug: 'z-ai/a', total_tokens: 150, ...PROV },
      { date, provider: 'other', model_permaslug: 'other', total_tokens: 100, ...PROV },
    )
  }
  return rows
}

describe('summarizeRankings', () => {
  it('is empty, not a throw, on no rows', () => {
    const s = summarizeRankings([])
    expect(s.coverage).toEqual({
      days: 0,
      first_date: null,
      last_date: null,
      window: null,
      prior_window: null,
    })
    expect(s.shares.map((p) => [p.provider, p.share, p.delta_pp])).toEqual([
      ['openai', null, null],
      ['anthropic', null, null],
      ['google', null, null],
      ['xai', null, null],
      ['meta', null, null],
      ['mistral', null, null],
      ['deepseek', null, null],
      ['alibaba', null, null],
      ['moonshot', null, null],
      ['other', null, null],
    ])
    expect(s.top_models.map((t) => t.models)).toEqual([[], [], [], [], [], [], [], [], []])
    expect(s.series).toEqual([])
  })

  it('shares are of the newest seven days present and sum to one; the delta is against the seven before', () => {
    const s = summarizeRankings(synthetic(20))
    expect(s.coverage).toMatchObject({
      days: 20,
      window: { from: day(6), to: day(0) },
      prior_window: { from: day(13), to: day(7) },
    })
    // Window day total 1000; prior day total 1000 with openai/anthropic swapped.
    const byId = Object.fromEntries(s.shares.map((p) => [p.provider, p]))
    expect(byId.openai).toMatchObject({
      tokens: 7 * 300,
      share: 0.3,
      prior_tokens: 7 * 400,
      prior_share: 0.4,
    })
    expect(byId.openai!.delta_pp).toBeCloseTo(-10, 9)
    expect(byId.anthropic!.delta_pp).toBeCloseTo(10, 9)
    expect(byId.google).toMatchObject({ share: 0.1, delta_pp: 0 })
    expect(byId.other).toMatchObject({ share: 0.25, delta_pp: 0 })
    expect(s.shares.reduce((acc, p) => acc + (p.share ?? 0), 0)).toBeCloseTo(1, 9)
  })

  // Production, 2026-12-07: xAI's last top-50 day was 2026-11-17 and Mistral's 2026-11-29.
  it('a lab that drops out of the top 50 is unlisted with a null share, not 0%', () => {
    const rows = synthetic(20).filter((r) => !(r.provider === 'xai' && r.date >= day(6)))
    const byId = Object.fromEntries(summarizeRankings(rows).shares.map((p) => [p.provider, p]))
    expect(byId.xai).toMatchObject({ listed: false, tokens: 0, share: null, delta_pp: null })
    expect(byId.xai!.prior_share).toBeCloseTo(50 / 1000, 12)
    // Meta never placed: unlisted in both windows.
    expect(byId.meta).toMatchObject({ listed: false, share: null, prior_share: null })
    expect(byId.openai).toMatchObject({ listed: true })
    expect(byId.other).toMatchObject({ listed: true })
  })

  it('every lab is listed while the store is empty: nothing is below a cut yet', () => {
    expect(summarizeRankings([]).shares.every((p) => p.listed)).toBe(true)
  })

  it('with fewer than eight days there is no prior window and no delta, not a change from zero', () => {
    const s = summarizeRankings(synthetic(5))
    expect(s.coverage.prior_window).toBeNull()
    for (const p of s.shares) {
      expect(p.prior_share).toBeNull()
      expect(p.delta_pp).toBeNull()
    }
    expect(s.shares.find((p) => p.provider === 'openai')!.share).toBe(0.3)
  })

  it('top models are per lab within the window, by tokens, never the aggregate row', () => {
    const s = summarizeRankings(synthetic(20))
    const openai = s.top_models.find((t) => t.provider === 'openai')!
    expect(openai.models.map((m) => [m.model_permaslug, m.tokens, m.share_of_provider])).toEqual([
      ['openai/a', 1400, 1400 / 2100],
      ['openai/b', 700, 700 / 2100],
    ])
    expect(openai.models[0]).toMatchObject(PROV)
    expect(s.top_models.map((t) => t.provider)).toEqual([
      'openai',
      'anthropic',
      'google',
      'xai',
      'meta',
      'mistral',
      'deepseek',
      'alibaba',
      'moonshot',
    ])
    expect(s.top_models.flatMap((t) => t.models.map((m) => m.model_permaslug))).not.toContain(
      'other',
    )
  })

  it('the series is the newest SERIES_DAYS days, ascending, with the day total', () => {
    const s = summarizeRankings(synthetic(45))
    expect(s.series).toHaveLength(SERIES_DAYS)
    expect(s.series[0]!.date).toBe(day(SERIES_DAYS - 1))
    expect(s.series.at(-1)).toEqual({
      date: day(0),
      tokens: {
        openai: 300,
        anthropic: 300,
        google: 100,
        xai: 50,
        meta: 0,
        mistral: 0,
        deepseek: 0,
        alibaba: 0,
        moonshot: 0,
        other: 250,
      },
      total: 1000,
    })
  })

  it('daysBefore is calendar arithmetic in UTC', () => {
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28')
    expect(daysBefore('2026-01-01', 1)).toBe('2025-12-31')
    expect(daysBefore('2026-09-30', 0)).toBe('2026-09-30')
  })
})

describe('foldRankingWeeks', () => {
  it('maps each prefix to its lab, shares over every provider, and unions the days present', () => {
    const weeks = foldRankingWeeks([
      // Out of order on purpose: the fold sorts.
      { week: '2025-01-13', prefix: 'openai', tokens: 100, mask: 0b0000001 },
      { week: '2025-01-06', prefix: 'openai', tokens: 300, mask: 0b0011100 },
      { week: '2025-01-06', prefix: 'qwen', tokens: 100, mask: 0b0001100 },
      { week: '2025-01-06', prefix: 'meta-llama', tokens: 50, mask: 0b0100000 },
      { week: '2025-01-06', prefix: 'meta', tokens: 50, mask: 0b0000100 },
      { week: '2025-01-06', prefix: 'z-ai', tokens: 100, mask: 0b0010000 },
      { week: '2025-01-06', prefix: 'other', tokens: 400, mask: 0b0011100 },
    ])
    expect(weeks.map((w) => w.week)).toEqual(['2025-01-06', '2025-01-13'])
    const [first, second] = weeks
    // Days 2..5 of the week of Monday 6 January: Wednesday 8 to Saturday 11.
    expect(first).toMatchObject({ from: '2025-01-08', to: '2025-01-11', days: 4, total: 1000 })
    expect(first!.tokens.alibaba).toBe(100)
    expect(first!.tokens.meta).toBe(100)
    // An unmapped prefix and the aggregate row are both `other`, and both count.
    expect(first!.tokens.other).toBe(500)
    expect(first!.share.openai).toBeCloseTo(0.3, 12)
    expect(first!.share.other).toBeCloseTo(0.5, 12)
    expect(Object.values(first!.share).reduce((a, s) => a! + (s ?? 0), 0)).toBeCloseTo(1, 12)
    expect(second).toMatchObject({ from: '2025-01-13', to: '2025-01-13', days: 1, total: 100 })
    expect(second!.share.openai).toBe(1)
    // No anthropic row that week: below OpenRouter's top-50 cut, unmeasured rather than 0%.
    expect(second!.share.anthropic).toBeNull()
    expect(second!.share.other).toBe(0)
  })

  it('reads a `~` latest-alias prefix as its lab', () => {
    const [w] = foldRankingWeeks([
      { week: '2025-01-06', prefix: '~x-ai', tokens: 30, mask: 1 },
      { week: '2025-01-06', prefix: 'x-ai', tokens: 70, mask: 1 },
      { week: '2025-01-06', prefix: 'other', tokens: 100, mask: 1 },
    ])
    expect(w!.tokens.xai).toBe(100)
    expect(w!.share.xai).toBe(0.5)
  })

  it('a week with no tokens has null shares, not zero', () => {
    const [w] = foldRankingWeeks([{ week: '2025-01-06', prefix: 'openai', tokens: 0, mask: 1 }])
    expect(w!.share.openai).toBeNull()
  })
})

// ── against D1 ──────────────────────────────────────────────────────────────

const sourcesYaml = fixtureText('sources.yaml')
const SOURCE_ID = 'openrouter-rankings-daily'
let tick = Date.parse('2026-09-07T10:00:00Z')
const now = () => new Date((tick += 1000))
const deps = (fetcher: SourceFetcher): RefreshDeps => ({ db, raw, fetcher, sourcesYaml, now })
const FIXED_NOW = () => new Date('2026-09-07T12:00:00Z')
const ctx = async () => queryContext(sourcesYaml, (await terminalStamps(db)).poll, FIXED_NOW)

const fixtureFetcher: SourceFetcher = async () => {
  const text = fixtureText('fixtures/rankings/openrouter-rankings-daily.json')
  return { ok: true, status: 200, text, bytes: text.length }
}
const skippedFetcher: SourceFetcher = async () => ({
  ok: false,
  status: null,
  detail: OPENROUTER_KEY_UNSET,
  skipped: true,
})

beforeEach(async () => {
  await wipeStore()
})

describe('groupRankingDays', () => {
  it('groups days into ISO weeks and months, with a bit per day present', () => {
    const days = [
      // Sunday 5 January belongs to the week of Monday 30 December.
      { day: '2025-01-05', prefix: 'openai', tokens: 5 },
      { day: '2025-01-06', prefix: 'openai', tokens: 10 },
      { day: '2025-01-08', prefix: 'openai', tokens: 20 },
      { day: '2025-01-08', prefix: 'qwen', tokens: 7 },
      { day: '2025-01-31', prefix: 'openai', tokens: 1 },
    ]
    expect(groupRankingDays(days, 'week')).toEqual([
      { week: '2024-12-30', prefix: 'openai', tokens: 5, mask: 0b1000000 },
      { week: '2025-01-06', prefix: 'openai', tokens: 30, mask: 0b0000101 },
      { week: '2025-01-06', prefix: 'qwen', tokens: 7, mask: 0b0000100 },
      { week: '2025-01-27', prefix: 'openai', tokens: 1, mask: 0b0010000 },
    ])
    expect(groupRankingDays(days, 'month')).toEqual([
      {
        week: '2025-01-01',
        prefix: 'openai',
        tokens: 36,
        mask: (1 << 4) | (1 << 5) | (1 << 7) | (1 << 30),
      },
      { week: '2025-01-01', prefix: 'qwen', tokens: 7, mask: 1 << 7 },
    ])
  })
})

// ranking_days is kept by triggers on entities (migration 0089). These drive the
// table the way the pipeline does: an insert, an upsert that restates a day, a delete.
describe('the ranking day rollup', () => {
  const put = (key: string, payload: unknown) =>
    env.DB.prepare(
      `insert into entities (source_id, entity_key, entity_type, provider, content_hash, payload, snapshot_id, first_seen_at, source_url, fetched_at)
       values ('${SOURCE_ID}', ?1, 'ranking', 'openai', 'h', ?2, 's', 't', 'u', 't')
       on conflict (source_id, entity_key) do update set payload = excluded.payload`,
    )
      .bind(key, JSON.stringify(payload))
      .run()
  const sums = () =>
    rankingDays(db).then((rows) =>
      rows.sort((a, b) => (a.day + a.prefix).localeCompare(b.day + b.prefix)),
    )

  it('sums inserts per day and prefix, and leaves out a row the sums never counted', async () => {
    await put('a', { date: '2026-09-01', model_permaslug: 'openai/a', total_tokens: 100 })
    await put('b', { date: '2026-09-01', model_permaslug: 'openai/b', total_tokens: 50 })
    await put('c', { date: '2026-09-01', model_permaslug: 'other', total_tokens: 9 })
    await put('d', { date: '2026-09-02', model_permaslug: 'openai/a', total_tokens: 1 })
    await put('bad-tokens', {
      date: '2026-09-02',
      model_permaslug: 'openai/a',
      total_tokens: 'n/a',
    })
    await put('bad-date', { date: 'soon', model_permaslug: 'openai/a', total_tokens: 5 })
    expect(await sums()).toEqual([
      { day: '2026-09-01', prefix: 'openai', tokens: 150 },
      { day: '2026-09-01', prefix: 'other', tokens: 9 },
      { day: '2026-09-02', prefix: 'openai', tokens: 1 },
    ])
  })

  it('a restated row replaces its old count, and a deleted one takes its group with it', async () => {
    await put('a', { date: '2026-09-01', model_permaslug: 'openai/a', total_tokens: 100 })
    await put('b', { date: '2026-09-01', model_permaslug: 'openai/b', total_tokens: 50 })
    await put('d', { date: '2026-09-02', model_permaslug: 'openai/a', total_tokens: 1 })
    await put('a', { date: '2026-09-01', model_permaslug: 'openai/a', total_tokens: 120 })
    // A restatement that moves the row to another lab's prefix.
    await put('b', { date: '2026-09-01', model_permaslug: 'anthropic/b', total_tokens: 50 })
    await env.DB.prepare(`delete from entities where entity_key = 'd'`).run()
    expect(await sums()).toEqual([
      { day: '2026-09-01', prefix: 'anthropic', tokens: 50 },
      { day: '2026-09-01', prefix: 'openai', tokens: 120 },
    ])
  })

  it('agrees with a sum over the ranking rows themselves, on the fixture', async () => {
    await runRefresh(deps(fixtureFetcher), 'survey', [SOURCE_ID])
    const { results } = await env.DB.prepare(
      `select date(json_extract(payload, '$.date')) as day,
          case when instr(s, '/') > 0 then substr(s, 1, instr(s, '/') - 1) else s end as prefix,
          sum(json_extract(payload, '$.total_tokens')) as tokens
        from (select payload, json_extract(payload, '$.model_permaslug') as s from entities where entity_type = 'ranking')
        group by day, prefix order by day, prefix`,
    ).all()
    expect(results.length).toBeGreaterThan(100)
    expect(await sums()).toEqual(results)
  })
})

describe('queryRankings', () => {
  it('empty store: no_rows, with the source, its license and the citation template still served', async () => {
    const r = await queryRankings(db, await ctx())
    expect(r.status).toBe('no_rows')
    expect(r.as_of).toBeNull()
    expect(r.provenance).toBeNull()
    expect(r.source).toMatchObject({
      source_id: SOURCE_ID,
      label: 'OpenRouter usage rankings (daily)',
      url: 'https://openrouter.ai/api/v1/datasets/rankings-daily',
      last_run: null,
      newest_snapshot: null,
    })
    expect(r.source.license).toContain('CC BY 4.0')
    expect(r.source.caveat).toContain('OpenRouter share, not market share')
    expect(r.meta.as_of).toBeNull()
    expect(r.meta.citation).toBe(
      'Source: OpenRouter (openrouter.ai/rankings), as of (as_of not yet recorded). Licensed under CC BY 4.0.',
    )
    expect(r.shares.every((p) => p.share === null)).toBe(true)
  })

  it('after a skipped run: not_configured, and the coverage panel says so', async () => {
    await runRefresh(deps(skippedFetcher), 'survey', [SOURCE_ID])
    const r = await queryRankings(db, await ctx())
    expect(r.status).toBe('not_configured')
    expect(r.source.last_run).toMatchObject({ status: 'skipped', detail: OPENROUTER_KEY_UNSET })
    expect(r.provenance).toBeNull()

    const coverage = await queryCoverage(db, await ctx())
    const row = coverage.sources.find((s) => s.source_id === SOURCE_ID)!
    expect(row.last_run!.status).toBe('skipped')
    expect(row.axis).toBe('demand-share')
  })

  it('after a baseline of the fixture: ok, the exact citation with OpenRouter’s as_of, and provenance from the fetch', async () => {
    await runRefresh(deps(fixtureFetcher), 'survey', [SOURCE_ID])
    const r = await queryRankings(db, await ctx())
    expect(r.status).toBe('ok')
    expect(r.meta.as_of).toBe('2026-09-09T12:00:03.352Z')
    expect(r.meta.citation).toBe(
      'Source: OpenRouter (openrouter.ai/rankings), as of 2026-09-09T12:00:03.352Z. Licensed under CC BY 4.0.',
    )
    expect(r.provenance!.source_url).toBe('https://openrouter.ai/api/v1/datasets/rankings-daily')
    expect(r.provenance!.fetched_at).toMatch(/^2026-09-07T10:00:\d\d\.000Z$/)
    expect(r.meta.coverage).toEqual({
      days: 30,
      first_date: '2026-08-10',
      last_date: '2026-09-08',
      window: { from: '2026-09-02', to: '2026-09-08' },
      prior_window: { from: '2026-08-26', to: '2026-09-01' },
    })
    // Fixture arithmetic: every anthropic/* row dated 2026-09-02..08, and the
    // prior seven days, summed by hand from the payload.
    const anthropic = r.shares.find((p) => p.provider === 'anthropic')!
    expect(anthropic.tokens).toBe(5_479_856_483_101)
    expect(anthropic.prior_tokens).toBe(4_286_332_317_301)
    expect(r.shares.find((p) => p.provider === 'openai')!.tokens).toBe(18_526_584_734_856)
    expect(r.shares.reduce((acc, p) => acc + (p.share ?? 0), 0)).toBeCloseTo(1, 9)
    expect(
      r.top_models.find((t) => t.provider === 'anthropic')!.models.map((m) => m.model_permaslug),
    ).toEqual([
      'anthropic/claude-opus-5-20260723',
      'anthropic/claude-4.6-sonnet-20260217',
      'anthropic/claude-sonnet-5-20260630',
      'anthropic/claude-fable-5.1-20260831',
      'anthropic/claude-4.8-opus-20260528',
    ])
    expect(r.series).toHaveLength(30)
    expect(r.series[0]!.date).toBe('2026-08-10')
    expect(r.series.at(-1)!.date).toBe('2026-09-08')
    expect(r.series[0]!.tokens.other).toBe(4_749_891_595_607)
    expect(r.series[0]!.tokens.openai).toBe(1_299_773_079_324)

    // The weekly fold is summed in SQL, the series in JS: over the same 30
    // days they must agree to the token. 2026-08-10 is a Monday.
    expect(r.weekly.map((w) => [w.week, w.from, w.to, w.days])).toEqual([
      ['2026-08-10', '2026-08-10', '2026-08-16', 7],
      ['2026-08-17', '2026-08-17', '2026-08-23', 7],
      ['2026-08-24', '2026-08-24', '2026-08-30', 7],
      ['2026-08-31', '2026-08-31', '2026-09-06', 7],
      ['2026-09-07', '2026-09-07', '2026-09-08', 2],
    ])
    for (const w of r.weekly) {
      const days = r.series.filter((d) => d.date >= w.from && d.date <= w.to)
      for (const p of Object.keys(w.tokens) as (keyof typeof w.tokens)[]) {
        expect(w.tokens[p]).toBe(days.reduce((acc, d) => acc + d.tokens[p], 0))
      }
      expect(w.total).toBe(days.reduce((acc, d) => acc + d.total, 0))
    }

    // The monthly fold covers the same days; September is running, August is closed.
    expect(r.monthly.map((m) => [m.month, m.from, m.to, m.days])).toEqual([
      ['2026-08-01', '2026-08-10', '2026-08-31', 22],
      ['2026-09-01', '2026-09-01', '2026-09-08', 8],
    ])
    expect(r.monthly.reduce((acc, m) => acc + m.total, 0)).toBe(
      r.series.reduce((acc, d) => acc + d.total, 0),
    )
    expect(r.monthly[0]!.projected_total).toBeNull()
    expect(r.monthly[1]!.projected_total).toBeCloseTo((r.monthly[1]!.total / 8) * 30, 0)

    // Regions fold the same shares: the four add up to the whole, week by week.
    expect(r.regions.map((x) => x.region)).toEqual(['us', 'china', 'eu', 'other'])
    expect(r.regions.reduce((acc, x) => acc + (x.share ?? 0), 0)).toBeCloseTo(1, 9)
    expect(r.weekly_regions.map((w) => w.week)).toEqual(r.weekly.map((w) => w.week))
    for (const w of r.weekly_regions) {
      expect(Object.values(w.share).reduce((acc: number, s) => acc + (s ?? 0), 0)).toBeCloseTo(1, 9)
    }

    // The per-model rows are read here, never bulk-exported (OpenRouter's
    // "not … a competing free API"; docs/source-audit.md).
    expect(EXPORT_TABLES).not.toHaveProperty('rankings_daily')
  })
})
