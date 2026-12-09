import { describe, expect, it } from 'vitest'

import { miscountedIncidents } from '../shared/utils/incident-checks'

const TO = '2026-12-09T03:00:00.000Z'
const read = (provider: LabId, last_window: number, prior_window: number) => ({
  provider,
  feed: 'ok' as const,
  reason: null,
  window_to: TO,
  last_window,
  prior_window,
})
const cut = (
  provider: LabId,
  last_window = 0,
  reason: string | null = 'No public status feed.',
) => ({
  provider,
  feed: 'no_public_feed' as const,
  reason,
  window_to: null,
  last_window,
  prior_window: 0,
})
const started = (provider: LabId, ...days: string[]) =>
  days.map((day) => ({ provider, started_at: `${day}T12:00:00.000Z` }))
const payload = (
  providers: ReturnType<typeof read | typeof cut>[],
  incidents: ReturnType<typeof started>,
) => ({ window_days: 30, history_days: 90, providers, incidents })

describe('miscountedIncidents', () => {
  const incidents = started('openai', '2026-12-01', '2026-11-20', '2026-10-25')

  it('passes counts that match the list, beside a lab with no feed and a stated reason', () => {
    expect(miscountedIncidents(payload([read('openai', 2, 1), cut('meta')], incidents))).toEqual([])
  })

  it('flags a window that is not a count of the listed incidents', () => {
    expect(miscountedIncidents(payload([read('openai', 3, 1)], incidents))).toEqual([
      'openai: states 3 and 1 before, the list holds 2 and 1',
    ])
  })

  // The home incidents line: a lab with no status feed must read as a gap, never as 0.
  it('flags a lab with no feed that states no reason or counts incidents', () => {
    expect(miscountedIncidents(payload([cut('meta', 0, null), cut('alibaba', 4)], []))).toEqual([
      'meta: no feed, no reason',
      'alibaba: feed no_public_feed, yet counts 4 and 0 with 0 listed',
    ])
  })

  it('skips the recount when the list is shorter than the two windows', () => {
    const short = { ...payload([read('openai', 9, 9)], incidents), history_days: 30 }
    expect(miscountedIncidents(short)).toEqual([])
  })
})
