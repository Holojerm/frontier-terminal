import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import { rampGap, rampMonthGap, rampRow } from '../shared/utils/adoption-views'
import { NO_FULL_WEEK_GAP, weekCell } from '../shared/utils/adoption-weeks'
import { agentPrGap, agentWeekGap } from '../shared/utils/agent-pr-gap'
import { BELOW_CUT_REASON } from '../shared/utils/below-cut'
import {
  downloadAdjustedGap,
  downloadChangeGap,
  downloadShareGap,
} from '../shared/utils/download-gaps'
import { MIN_PROJECTION_DAYS, NO_PROJECTION_GAP } from '../shared/utils/month-to-date'
import { spendGap, spendModelGap } from '../shared/utils/spend-gaps'

const months = Array.from(
  { length: 14 },
  (_, i) => `${2025 + Math.floor((9 + i) / 12)}-${String(((9 + i) % 12) + 1).padStart(2, '0')}-01`,
)

describe('the Ramp table’s gaps', () => {
  const full = months.map((_, i) => 10 + i)
  const late = months.map((_, i) => (i < 6 ? null : 0.2 + i / 100))

  it('prints a vendor with every month as three figures', () => {
    const row = rampRow(months, { key: 'openai', label: 'OpenAI', values: full })
    expect(row.now).toEqual({ value: '23.0%', gap: null })
    expect(row.year).toEqual({ value: '11.0%', gap: null })
    expect(row.change).toEqual({ value: '+12.0', gap: null })
  })

  it('states the blank month, and gives the change that month’s reason', () => {
    const row = rampRow(months, { key: 'xai', label: 'xAI', values: late })
    expect(row.now.gap).toBeNull()
    expect(row.year.gap).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: 'Ramp reports no share for Nov 2025.',
    })
    expect(row.change.gap?.reason).toBe(row.year.gap?.reason)
    expect(row.change.gap?.name).toBe('Why xAI has no change')
  })

  it('says the index is under a year old instead of reading before its first month', () => {
    const short = months.slice(0, 5)
    const row = rampRow(short, { key: 'overall', label: 'Any AI', values: full.slice(0, 5) })
    expect(row.year.gap).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: 'Ramp’s index doesn’t reach back a year yet.',
    })
  })

  it('words a lab’s newest month as the lab page does', () => {
    const blank = [...full.slice(0, -1), null]
    const ramp = { months, series: [{ lab: 'google' as const, values: blank }] }
    const cell = rampMonthGap(months, blank, months.length - 1)
    const page = rampGap(ramp, 'google', 'Google')
    expect(cell).toMatchObject({ title: page!.title, reason: page!.reason })
    expect(rampMonthGap(months, full, months.length - 1)).toBeNull()
  })
})

describe('weekCell', () => {
  const weeks = [
    { week: '2026-11-02', total: 4 },
    { week: '2026-11-16', total: 9 },
  ]
  const text = (w: { total: number }) => String(w.total)

  it('prints a week on record', () => {
    expect(weekCell(weeks, '2026-11-16', text)).toEqual({ value: '9', gap: null })
  })

  it('leaves out a week before the series began', () => {
    expect(weekCell(weeks, '2026-10-26', text)).toBeNull()
    expect(weekCell([], '2026-10-26', text)).toBeNull()
  })

  it('states a week inside the history that has no row', () => {
    expect(weekCell(weeks, '2026-11-09', text)?.gap).toMatchObject({
      title: EMPTY.notReadable,
      reason: 'We hold no count for this week.',
    })
  })

  it('gives a week past the last the series’ own reason when it has one', () => {
    const stopped = { title: EMPTY.notReadable, reason: 'No count since Nov 22, 2026.' }
    expect(weekCell(weeks, '2026-11-23', text, stopped)?.gap).toBe(stopped)
    expect(weekCell(weeks, '2026-11-09', text, stopped)?.gap?.reason).toBe(
      'We hold no count for this week.',
    )
  })

  it('has a gap for a series with no full week', () => {
    expect(NO_FULL_WEEK_GAP.title).toBe(EMPTY.notReadable)
  })
})

describe('agentWeekGap', () => {
  const days = (n: number, from = 1) =>
    Array.from({ length: n }, (_, i) => ({
      date: `2026-12-${String(from + i).padStart(2, '0')}`,
      value: i,
    }))

  it('is null with seven current days', () => {
    expect(agentWeekGap({ days: days(7) }, '2026-12-07')).toBeNull()
  })

  it('says how many days are counted when under seven', () => {
    expect(agentWeekGap({ days: days(3) }, '2026-12-03')).toMatchObject({
      title: EMPTY.notReadable,
      reason: '3 of 7 days counted so far. We count one a day with GitHub’s search API.',
    })
  })

  it('is the stopped gap when the count has stopped', () => {
    const a = { days: days(8) }
    expect(agentWeekGap(a, '2026-12-20')).toEqual(agentPrGap(a, '2026-12-20'))
  })
})

describe('the downloads table’s gaps', () => {
  const npm = {
    package: 'openai',
    last_28d: 100,
    prior_28d: 80,
    normalized_last_28d: 1.2,
    normalized_prior_28d: 1.1,
    share_28d: 0.4,
    series: { normalized: 'n', share: 's' },
  }

  it('is null where the figure exists', () => {
    expect(downloadChangeGap(npm)).toBeNull()
    expect(downloadAdjustedGap(npm)).toBeNull()
    expect(downloadShareGap(npm)).toBeNull()
  })

  it('says a change needs the 28 days before', () => {
    const young = { ...npm, prior_28d: null, normalized_prior_28d: null }
    expect(downloadChangeGap(young)?.title).toBe(EMPTY.notReadable)
    expect(downloadAdjustedGap(young)?.title).toBe(EMPTY.notReadable)
  })

  it('says a PyPI package is not adjusted and an agent package has no share', () => {
    const pypi = {
      ...npm,
      normalized_last_28d: null,
      normalized_prior_28d: null,
      share_28d: null,
      series: { normalized: null, share: null },
    }
    expect(downloadAdjustedGap(pypi)?.title).toBe(EMPTY.notCovered)
    expect(downloadShareGap(pypi)?.title).toBe(EMPTY.notCovered)
    expect(downloadShareGap({ ...npm, share_28d: null })?.title).toBe(EMPTY.notReadable)
  })
})

describe('the spend gaps', () => {
  const excluded = [
    {
      provider: 'moonshot' as const,
      display: 'Moonshot AI (Kimi)',
      reason: 'its price page draws its prices with scripts, which we don’t run',
    },
    {
      provider: 'openai' as const,
      display: 'OpenAI',
      reason: 'listed SKUs carry no published price on the vendor page',
    },
  ]
  const lab = (provider: string, tokens: number, priced_tokens: number) => ({
    provider,
    display: provider,
    tokens,
    priced_tokens,
  })

  it('is null for a lab with priced tokens', () => {
    expect(spendGap(lab('anthropic', 10, 9), excluded)).toBeNull()
  })

  it('is the below-cut gap for a lab with no tokens', () => {
    expect(spendGap(lab('meta', 0, 0), excluded)).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: BELOW_CUT_REASON,
    })
  })

  it('tells an unreadable price page from a page with no price', () => {
    expect(spendGap(lab('moonshot', 10, 0), excluded)).toMatchObject({
      title: EMPTY.notReadable,
      reason: 'Its price page draws its prices with scripts, which we don’t run.',
    })
    expect(spendGap(lab('openai', 10, 0), excluded)).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: 'Listed SKUs carry no published price on the vendor page.',
    })
  })

  it('states why a ranked model has no price', () => {
    const model = (reason: 'free' | 'unlisted' | 'unpriced' | null) => ({
      reason,
      model_permaslug: 'x/y',
    })
    expect(spendModelGap(model(null), 'openai')).toBeNull()
    expect(spendModelGap(model('free'), 'openai')?.title).toBe(EMPTY.notCovered)
    expect(spendModelGap(model('unlisted'), 'openai')?.title).toBe(EMPTY.notCovered)
    expect(spendModelGap(model('unpriced'), 'openai')?.title).toBe(EMPTY.notDisclosed)
    expect(spendModelGap(model('unpriced'), 'moonshot')?.title).toBe(EMPTY.notReadable)
  })

  it('names the days a projection waits for', () => {
    expect(NO_PROJECTION_GAP.reason).toContain(`${MIN_PROJECTION_DAYS} days`)
  })
})

describe('shares the rankings leave out', () => {
  it('states a lab with no share in a period as below the cut, and a share as a figure', () => {
    expect(periodShareGap(0.12)).toBeNull()
    // A real zero share is a figure.
    expect(periodShareGap(0)).toBeNull()
    expect(periodShareGap(null, 'Mistral')).toEqual({
      title: EMPTY.notDisclosed,
      reason: BELOW_CUT_REASON,
      name: 'Why Mistral has no share',
    })
  })

  it('states a group with no lab above the cut, and an unread window as unread', () => {
    expect(regionShareGap(0.4)).toBeNull()
    expect(regionShareGap(null, { display: 'EU labs' })).toMatchObject({
      title: EMPTY.notDisclosed,
      name: 'Why EU labs have no share',
    })
    expect(regionShareGap(null, { unread: true })).toEqual({
      title: EMPTY.notReadable,
      reason: 'We hold no OpenRouter rankings for this window yet.',
    })
  })

  it('states a model with no lab total to take its share over', () => {
    expect(modelShareGap(0.5, 'x/y')).toBeNull()
    expect(modelShareGap(null, 'x/y')?.title).toBe(EMPTY.notReadable)
  })

  it('states a package with no full 28 days once for its row', () => {
    expect(downloadWindowGap({ package: 'openai', last_28d: 10 })).toBeNull()
    expect(downloadWindowGap({ package: 'openai', last_28d: null })).toEqual({
      title: EMPTY.notReadable,
      reason: 'No full 28 days on record yet.',
      name: 'Why openai has no figures',
    })
  })
})
