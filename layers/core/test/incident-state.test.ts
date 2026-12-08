import { describe, expect, it } from 'vitest'

import { isIncidentOpen } from '../shared/utils/incident-state'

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
