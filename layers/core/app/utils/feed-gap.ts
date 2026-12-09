// How a per-lab feed that has nothing to show says so. Three axes share the
// same three states (ok, an audited cut, registered but unparsed), worded by
// layers/core/shared/utils/empty-states.ts: a cut states the label its
// registry entry names (`gap`, "Not covered" when it names none), an
// unparsed feed "Not readable".

import {
  EMPTY,
  NOT_LOADED,
  type Gap,
  type GapLabel,
  type NotCoveredItem,
} from '../../shared/utils/empty-states'

type FeedAxis = 'hiring' | 'incidents' | 'disclosures'

const WHAT: Record<FeedAxis, string> = {
  hiring: 'public job feed',
  incidents: 'public status feed',
  disclosures: 'disclosure index',
}

/**
 * What a citation, a readout cell and a feed row say when their source has
 * failed every check for hours (Prov.failing_since). `at` is the formatted
 * time the failures began.
 */
export const failingSince = (at: string) => `checks failing since ${at}`

interface FeedRow {
  feed: 'ok' | 'no_public_feed' | 'no_rows'
  /** The label an audited cut states; Not covered when it names none. */
  gap?: GapLabel
  display: string
  reason?: string | null
  sources: unknown[]
}

/** The stated gap for a feed row, or null when the feed has rows to show. */
export function feedGap(axis: FeedAxis, p: FeedRow): Gap | null {
  if (p.feed === 'ok') return null
  if (p.feed === 'no_public_feed') {
    return {
      title: p.gap ?? EMPTY.notCovered,
      reason: p.reason ?? null,
      name: `Why ${p.display} has no ${WHAT[axis]}`,
    }
  }
  return {
    title: EMPTY.notReadable,
    reason: p.sources.length
      ? 'We’ve fetched it but haven’t read any rows from it yet.'
      : 'Not checked yet.',
    name: `Why ${p.display} shows no rows`,
  }
}

/**
 * Why a lab's headline figure on a feed axis (open roles, incidents, disclosures) is absent,
 * for every page that prints it. feedGap, and past it the two cases a figure adds: the
 * payload didn't load, and a feed that is fine but has no reading stored yet.
 */
export function feedFigureGap(axis: FeedAxis, p: FeedRow | null | undefined): Gap {
  if (!p) return { title: EMPTY.notReadable, reason: NOT_LOADED }
  return (
    feedGap(axis, p) ?? {
      title: EMPTY.notReadable,
      reason: 'We read the feed. No count is stored from it yet.',
      name: `Why ${p.display} shows no figure`,
    }
  )
}

/**
 * The lab's line in a page's "Not covered for …" when it has no feed on this axis. A cut
 * that states another label is stated where the figure would be instead.
 */
export function feedNotCovered(
  axis: FeedAxis,
  p: Pick<FeedRow, 'feed' | 'gap' | 'reason'> | null | undefined,
): NotCoveredItem | null {
  return p?.feed === 'no_public_feed' && (p.gap ?? EMPTY.notCovered) === EMPTY.notCovered
    ? { label: WHAT[axis], reason: p.reason ?? null }
    : null
}
