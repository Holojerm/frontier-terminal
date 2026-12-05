import { describe, expect, it } from 'vitest'

// Month-to-date: the monthly fold, the straight-line projection on the running month only,
// and the spend join run over the month's days.

describe('month arithmetic', () => {
  it('knows each month’s length, leap years included', () => {
    expect(daysInMonthOf('2026-02-10')).toBe(28)
    expect(daysInMonthOf('2028-02-01')).toBe(29)
    expect(daysInMonthOf('2026-12-31')).toBe(31)
    expect(lastDayOf('2026-11-03')).toBe('2026-11-30')
    expect(monthStart('2026-11-03')).toBe('2026-11-01')
  })

  it('steps back a month across a year', () => {
    expect(previousMonth('2026-11-01')).toBe('2026-10-01')
    expect(previousMonth('2027-01-15')).toBe('2026-12-01')
  })

  it('projects a running month once it has enough days, never a closed one', () => {
    expect(projectable('2026-11-03', 3)).toBe(true)
    expect(projectable('2026-11-02', 2)).toBe(false)
    expect(projectable('2026-11-30', 30)).toBe(false)
    expect(projectMonth(300, 3, 30)).toBe(3000)
  })
})

describe('foldRankingMonths', () => {
  const months = foldRankingMonths([
    { week: '2026-10-01', prefix: 'openai', tokens: 3100, mask: 0x7fffffff },
    { week: '2026-10-01', prefix: 'other', tokens: 3100, mask: 0x7fffffff },
    // November: days 1, 2, 4 and 5 present, the 3rd missing.
    { week: '2026-11-01', prefix: 'openai', tokens: 400, mask: 0b11011 },
    { week: '2026-11-01', prefix: 'anthropic', tokens: 400, mask: 0b11011 },
  ])

  it('folds by calendar month with every day of a 31-day month in the mask', () => {
    expect(months.map((m) => [m.month, m.from, m.to, m.days, m.days_in_month])).toEqual([
      ['2026-10-01', '2026-10-01', '2026-10-31', 31, 31],
      ['2026-11-01', '2026-11-01', '2026-11-05', 4, 30],
    ])
    expect(months[0]).toMatchObject({ projected: null, projected_total: null })
  })

  it('projects the newest month from the days present, the missing day left out, not zero', () => {
    expect(months[1]!.projected_total).toBe((800 / 4) * 30)
    expect(months[1]!.projected!.openai).toBe((400 / 4) * 30)
    expect(months[1]!.projected!.google).toBe(0)
  })
})

describe('spendMonthToDate', () => {
  const prov = {
    source_url: 'https://openrouter.ai/api/v1/datasets/rankings-daily',
    fetched_at: '2026-11-06T12:00:00Z',
  }
  const obs = (date: string, model_permaslug: string, total_tokens: number) => ({
    date,
    provider: splitPermaslug(model_permaslug)?.provider ?? ('other' as const),
    model_permaslug,
    total_tokens,
    ...prov,
  })
  const catalog: SkuPrice[] = [
    {
      entity_key: 'model:anthropic:claude-opus-5-5',
      provider: 'anthropic',
      model_slug: 'claude-opus-5-5',
      tier: null,
      input_per_mtok: 5,
      output_per_mtok: 25,
      effective_from: null,
      source_url: 'https://platform.claude.com/docs/en/about-claude/pricing.md',
      fetched_at: '2026-11-06T06:00:00Z',
    },
  ]
  const rows = [
    // October's last day is read (31 days back) but is not this month.
    obs('2026-10-31', 'anthropic/claude-opus-5-5', 9_000_000),
    ...['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'].map((d) =>
      obs(d, 'anthropic/claude-opus-5-5', 1_000_000),
    ),
    obs('2026-11-04', 'openai/gpt-9', 1_000_000),
  ]

  it('joins the month’s days only and stretches the priced spend to the month', () => {
    const m = spendMonthToDate(rows, catalog)!
    expect(m).toMatchObject({ month: '2026-11-01', from: '2026-11-01', to: '2026-11-04', days: 4 })
    const anthropic = m.providers.find((p) => p.provider === 'anthropic')!
    expect(anthropic).toMatchObject({ tokens: 4_000_000, spend_low: 20, spend_high: 100 })
    expect(anthropic.projected_low).toBe(150)
    expect(anthropic.projected_high).toBe(750)
    // A lab with tokens and nothing priced has no projected dollars, and is named.
    const openai = m.providers.find((p) => p.provider === 'openai')!
    expect(openai).toMatchObject({ tokens: 1_000_000, projected_low: null })
    expect(m.excluded.map((e) => e.provider)).toEqual(['openai'])
    expect(m.totals).toMatchObject({ spend_low: 20, projected_low: 150, projected_high: 750 })
  })

  it('has no projection under MIN_PROJECTION_DAYS, and nothing with no rows', () => {
    const m = spendMonthToDate(rows.slice(0, 3), catalog)!
    expect(m.days).toBe(2)
    expect(m.totals.projected_low).toBeNull()
    expect(spendMonthToDate([], catalog)).toBeNull()
  })
})
