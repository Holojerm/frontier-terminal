// Why a disclosure figure is absent, for /disclosures and the per-lab table. A report's
// dates come from its own page: a page we haven't read, or whose title failed our check, is
// unread on our side (Not readable); a page that prints no such date is the lab's silence
// (Not disclosed). The two never share a label.

import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import type {
  DisclosureProviderView,
  DisclosureTimeline,
  DisclosureView,
} from '../types/disclosures'

/**
 * Why a report row shows no dates: its page is unread, or failed the title check. Null for
 * a row with a timeline, and for a notice, whose page is off-site and has no dates to state.
 */
export function timelineGap(status: DisclosureView['timeline_status']): Gap | null {
  if (status === 'not_fetched')
    return absent('notReadable', 'We haven’t checked the report page yet.')
  if (status === 'title_mismatch')
    return absent(
      'notReadable',
      'The report page’s title doesn’t match the index, so we show no dates from it.',
    )
  return null
}

/** Why a report has no discovery date. Null when its page states one. */
export function discoveredGap(
  t: Pick<DisclosureTimeline, 'discovered_on'>,
  title: string,
): Gap | null {
  return t.discovered_on === null
    ? absent(
        'notDisclosed',
        'The report gives the date of the incident and no discovery date.',
        `Why ${title} has no discovery date`,
      )
    : null
}

/** Why a report has no disclosure date. Null when its page prints one or the index lists one. */
export function disclosedGap(
  t: Pick<DisclosureTimeline, 'disclosed_on'>,
  title: string,
): Gap | null {
  return t.disclosed_on === null
    ? absent(
        'notDisclosed',
        'The report page prints no disclosure date, and the index lists none beside the report.',
        `Why ${title} has no disclosure date`,
      )
    : null
}

/** Why a report has no days from discovery to disclosure: the gap of the date it lacks. */
export function lagGap(
  t: Pick<DisclosureTimeline, 'discovered_on' | 'disclosed_on' | 'days_to_disclosure'>,
  title: string,
): Gap | null {
  if (t.days_to_disclosure !== null) return null
  const missing = discoveredGap(t, title) ?? disclosedGap(t, title)
  return missing
    ? { ...missing, name: `Why ${title} has no days to disclosure` }
    : absent('notReadable', 'We couldn’t read both dates as calendar days.')
}

/** Why a report names no model and no period. Null when the index or its page states either. */
export function reportModelGap(
  r: Pick<DisclosureView, 'model' | 'observed_during' | 'timeline_status' | 'title'>,
): Gap | null {
  if (r.model || r.observed_during) return null
  const name = `Why ${r.title} names no model`
  return r.timeline_status === 'ok'
    ? absent('notDisclosed', 'The index and the report page name no model.', name)
    : absent(
        'notReadable',
        'The index names no model, and we hold no reading of the report page.',
        name,
      )
}

/**
 * Why a lab with an index has no median lag: it lists no report, we hold no dates for some
 * of its report pages yet, or no report prints both dates. Null when it has a median.
 */
export function medianLagGap(
  p: Pick<
    DisclosureProviderView,
    'display' | 'reports' | 'median_days_to_disclosure' | 'unread_reports'
  >,
): Gap | null {
  if (p.median_days_to_disclosure !== null) return null
  const name = `Why ${p.display} has no median lag`
  if (p.reports === 0) return absent('notDisclosed', 'Its index lists no report to time.', name)
  return p.unread_reports > 0
    ? absent(
        'notReadable',
        `We hold no dates yet for ${p.unread_reports} of its ${p.reports} report pages, and none of the rest prints both.`,
        name,
      )
    : absent('notDisclosed', 'No report prints both its discovery and publication dates.', name)
}
