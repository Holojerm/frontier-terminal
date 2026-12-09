import { describe, expect, it } from 'vitest'

import { EMPTY, NOT_LOADED } from '#layers/core/shared/utils/empty-states'
import { incidentDuration, medianLengthGap } from '../shared/utils/incident-gaps'
import { probeGap } from '../shared/utils/probe-gap'

describe('incidentDuration', () => {
  it('is the minutes between start and resolution', () => {
    expect(
      incidentDuration({ started_at: '2026-12-01T10:00:00Z', resolved_at: '2026-12-01T11:30:00Z' }),
    ).toEqual({ value: 90, gap: null })
  })

  it('has no cell while the incident is open', () => {
    expect(incidentDuration({ started_at: '2026-12-01T10:00:00Z', resolved_at: null })).toBeNull()
  })

  it('states times that give no length', () => {
    const backwards = incidentDuration({
      started_at: '2026-12-01T10:00:00Z',
      resolved_at: '2026-12-01T09:00:00Z',
    })
    expect(backwards?.gap?.title).toBe(EMPTY.notReadable)
    expect(
      incidentDuration({ started_at: 'soon', resolved_at: '2026-12-01T09:00:00Z' })?.gap?.title,
    ).toBe(EMPTY.notReadable)
  })
})

describe('medianLengthGap', () => {
  const lab = { display: 'xAI', last_window: 2, median_minutes_last_window: null }

  it('is null with a median, and with no incident to measure', () => {
    expect(medianLengthGap({ ...lab, median_minutes_last_window: 40 })).toBeNull()
    expect(medianLengthGap({ ...lab, last_window: 0 })).toBeNull()
  })

  it('says the feed states no full span for the window’s incidents', () => {
    expect(medianLengthGap(lab)?.title).toBe(EMPTY.notDisclosed)
  })
})

describe('probeGap', () => {
  const placement = { label: 'eastern North America' }
  const window = { strained_share: 0.1 }
  const lab = {
    display: 'Anthropic',
    status: 'probed' as const,
    gap: null,
    days: [{ complete: true }],
    window,
    other_series: [],
  } as unknown as Parameters<typeof probeGap>[0]

  it('is null once the trailing window has a reading', () => {
    expect(probeGap(lab, placement)).toBeNull()
  })

  it('is not readable when the payload didn’t load', () => {
    expect(probeGap(null, placement)).toEqual({ title: EMPTY.notReadable, reason: NOT_LOADED })
  })

  it('is not covered for a lab with no endpoint, with the audit’s reason', () => {
    const gap = probeGap(
      { ...lab!, status: 'not_probed', gap: 'No first-party endpoint.' },
      placement,
    )
    expect(gap).toMatchObject({ title: EMPTY.notCovered, reason: 'No first-party endpoint.' })
  })

  it('is not readable before the first probe and before the first complete day', () => {
    expect(
      probeGap({ ...lab!, status: 'waiting', gap: 'First probe pending.' }, placement),
    ).toMatchObject({
      title: EMPTY.notReadable,
      reason: 'First probe pending.',
    })
    const young = probeGap({ ...lab!, days: [], window: null }, placement)
    expect(young).toMatchObject({
      title: EMPTY.notReadable,
      reason: 'A reading needs one complete UTC day of probes. The first probes are in.',
    })
    const moved = probeGap(
      { ...lab!, days: [], window: null, other_series: [{}] } as unknown as typeof lab,
      placement,
    )
    expect(moved?.reason).toContain('in eastern North America')
  })

  it('is not readable when no probe in the window was counted', () => {
    expect(
      probeGap({ ...lab!, window: { strained_share: null } } as unknown as typeof lab, placement)
        ?.reason,
    ).toBe('No probe in the window was counted.')
  })
})
