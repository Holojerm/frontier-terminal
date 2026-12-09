import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import type { ReportedSeries } from '../shared/types/reported'
import { reportedMedianGap } from '../shared/utils/press-gaps'

describe('reportedMedianGap', () => {
  it('states revenue reports that name no period, which are not pooled', () => {
    const recent = { median: 1e9 } as ReportedSeries['recent']
    expect(reportedMedianGap({ metric: 'revenue', recent })).toBeNull()
    expect(reportedMedianGap({ metric: 'revenue', recent: null })?.title).toBe(EMPTY.notDisclosed)
  })
})
