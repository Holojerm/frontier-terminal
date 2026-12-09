import { describe, expect, it } from 'vitest'

import {
  impactLevel,
  isIncidentOpen,
  medianIncidentMinutes,
  minutesWithIncidentOpen,
} from '../shared/utils/incident-state'

describe('isIncidentOpen', () => {
  it('is closed once the feed gives a resolution time', () => {
    expect(isIncidentOpen({ resolved_at: '2026-12-07T13:40:00Z', status: 'investigating' })).toBe(
      false,
    )
  })

  it("trusts the vendor's final status when no resolution time was parsed", () => {
    expect(isIncidentOpen({ resolved_at: null, status: 'Resolved' })).toBe(false)
    expect(isIncidentOpen({ resolved_at: null, status: 'postmortem' })).toBe(false)
    expect(isIncidentOpen({ resolved_at: null, status: 'completed' })).toBe(false)
  })

  it('is open while the vendor says it is still being worked', () => {
    expect(isIncidentOpen({ resolved_at: null, status: 'investigating' })).toBe(true)
    expect(isIncidentOpen({ resolved_at: null, status: 'Monitoring' })).toBe(true)
    expect(isIncidentOpen({ resolved_at: null, status: '' })).toBe(true)
    expect(isIncidentOpen({ resolved_at: null })).toBe(true)
  })
})

describe('impactLevel', () => {
  it('puts every vendor word on one scale', () => {
    expect(impactLevel('none')).toBe('minor')
    expect(impactLevel('info')).toBe('minor')
    expect(impactLevel('Minor')).toBe('minor')
    expect(impactLevel('disruption')).toBe('major')
    expect(impactLevel('major')).toBe('major')
    expect(impactLevel('critical')).toBe('outage')
    expect(impactLevel('outage')).toBe('outage')
  })

  it('has no level where the feed publishes none or uses a word we do not know', () => {
    expect(impactLevel(null)).toBeNull()
    expect(impactLevel('degraded-ish')).toBeNull()
  })
})

describe('minutesWithIncidentOpen', () => {
  const from = Date.parse('2026-12-01T00:00:00Z')
  const to = Date.parse('2026-12-02T00:00:00Z')

  it('counts overlapping incidents once', () => {
    const rows = [
      { started_at: '2026-12-01T01:00:00Z', resolved_at: '2026-12-01T03:00:00Z' },
      { started_at: '2026-12-01T02:00:00Z', resolved_at: '2026-12-01T04:00:00Z' },
      { started_at: '2026-12-01T10:00:00Z', resolved_at: '2026-12-01T10:30:00Z' },
    ]
    expect(minutesWithIncidentOpen(rows, from, to)).toBe(210)
  })

  it('clips to the window and runs an open incident to its end', () => {
    const rows = [
      { started_at: '2026-11-30T23:00:00Z', resolved_at: '2026-12-01T01:00:00Z' },
      { started_at: '2026-12-01T23:00:00Z', resolved_at: null, status: 'investigating' },
    ]
    expect(minutesWithIncidentOpen(rows, from, to)).toBe(120)
  })

  it('adds nothing for a resolved incident with no resolution time', () => {
    const rows = [{ started_at: '2026-12-01T01:00:00Z', resolved_at: null, status: 'Resolved' }]
    expect(minutesWithIncidentOpen(rows, from, to)).toBe(0)
  })
})

describe('medianIncidentMinutes', () => {
  it('takes the median of incidents with both ends', () => {
    expect(
      medianIncidentMinutes([
        { started_at: '2026-12-01T00:00:00Z', resolved_at: '2026-12-01T00:10:00Z' },
        { started_at: '2026-12-01T00:00:00Z', resolved_at: '2026-12-01T00:30:00Z' },
        { started_at: '2026-12-01T00:00:00Z', resolved_at: null },
      ]),
    ).toBe(20)
    expect(medianIncidentMinutes([])).toBeNull()
  })
})
