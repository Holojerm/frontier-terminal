import { describe, expect, it } from 'vitest'

import { EMPTY } from '#layers/core/shared/utils/empty-states'
import {
  disclosedGap,
  discoveredGap,
  lagGap,
  medianLagGap,
  reportModelGap,
  timelineGap,
} from '../shared/utils/disclosure-gaps'
import { releaseScoreGap } from '../shared/utils/release-models'

describe('a report’s dates', () => {
  it('tells an unread page from a notice, which has no dates to state', () => {
    expect(timelineGap('not_fetched')?.title).toBe(EMPTY.notReadable)
    expect(timelineGap('title_mismatch')?.title).toBe(EMPTY.notReadable)
    expect(timelineGap('not_applicable')).toBeNull()
    expect(timelineGap('ok')).toBeNull()
  })

  it('states the date a page doesn’t print as the lab’s silence', () => {
    const t = { discovered_on: null, disclosed_on: '2026-08-20', days_to_disclosure: null }
    expect(discoveredGap(t, 'A report')?.title).toBe(EMPTY.notDisclosed)
    expect(disclosedGap(t, 'A report')).toBeNull()
    expect(disclosedGap({ disclosed_on: null }, 'A report')?.title).toBe(EMPTY.notDisclosed)
  })

  it('gives the days the reason of the date they lack', () => {
    const t = { discovered_on: null, disclosed_on: '2026-08-20', days_to_disclosure: null }
    expect(lagGap(t, 'A report')).toMatchObject({
      title: EMPTY.notDisclosed,
      reason: discoveredGap(t, 'A report')!.reason,
      name: 'Why A report has no days to disclosure',
    })
    expect(
      lagGap(
        { discovered_on: '2026-08-01', disclosed_on: '2026-08-20', days_to_disclosure: 19 },
        'A report',
      ),
    ).toBeNull()
  })

  it('says whether a missing model is the lab’s or an unread page', () => {
    const row = { title: 'A report', model: null, observed_during: null }
    expect(reportModelGap({ ...row, timeline_status: 'ok' })?.title).toBe(EMPTY.notDisclosed)
    expect(reportModelGap({ ...row, timeline_status: 'not_fetched' })?.title).toBe(
      EMPTY.notReadable,
    )
    expect(reportModelGap({ ...row, model: 'GPT-5', timeline_status: 'ok' })).toBeNull()
  })
})

describe('medianLagGap', () => {
  const lab = { display: 'OpenAI', reports: 4, median_days_to_disclosure: null, unread_reports: 0 }

  it('is null with a median', () => {
    expect(medianLagGap({ ...lab, median_days_to_disclosure: 12 })).toBeNull()
  })

  it('is the lab’s silence when every page is read and none prints both dates', () => {
    expect(medianLagGap(lab)).toMatchObject({
      title: EMPTY.notDisclosed,
      // The tear sheet's line for the same lab (tear-sheet-panels.ts › disclosuresFigure).
      reason: 'No report prints both its discovery and publication dates.',
    })
  })

  it('is ours while report pages are unread', () => {
    const gap = medianLagGap({ ...lab, unread_reports: 3 })
    expect(gap?.title).toBe(EMPTY.notReadable)
    expect(gap?.reason).toContain('3 of its 4 report pages')
  })

  it('says an index with no report has nothing to time', () => {
    expect(medianLagGap({ ...lab, reports: 0 })?.title).toBe(EMPTY.notDisclosed)
  })
})

describe('releaseScoreGap', () => {
  it('names the model on the info control', () => {
    expect(releaseScoreGap('genie-4')).toMatchObject({
      title: EMPTY.notDisclosed,
      name: 'Why genie-4 has no score',
    })
  })
})
