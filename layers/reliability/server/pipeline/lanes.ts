import type { Lane } from '#layers/core/server/pipeline/lanes'
import { IncidentRow, type EntityRow } from '#layers/core/server/utils/contracts'
import { normalizeIncidents } from './normalize'
import { parseAnthropicStatus } from './parsers/status/anthropic-status'
import { DEEPSEEK_ATOM, parseDeepseekStatus } from './parsers/status/deepseek-status'
import { parseGoogleCloudStatus } from './parsers/status/google-cloud-status'
import { parseMistralStatus } from './parsers/status/mistral-status'
import { OPENAI_STATUS_FEED, parseOpenaiStatus } from './parsers/status/openai-status'
import { parseXaiStatus } from './parsers/status/xai-status'

// The status feeds' lanes. Registered in server/registries/lanes.ts.

/**
 * A source's stored incident entities as rows. One whose payload is not in
 * today's row shape is counted and left alone: a parse never rewrites a row
 * it cannot read whole.
 */
function storedIncidents(entities: readonly EntityRow[]): { rows: IncidentRow[]; unread: number } {
  const rows: IncidentRow[] = []
  let unread = 0
  for (const e of entities) {
    if (e.entity_type !== 'incident') continue
    let payload: unknown
    try {
      payload = JSON.parse(e.payload)
    } catch {
      payload = null
    }
    const row = IncidentRow.safeParse({
      ...(payload as object | null),
      source_url: e.source_url,
      fetched_at: e.fetched_at,
    })
    if (row.success) rows.push(row.data)
    else unread += 1
  }
  return { rows, unread }
}

export const RELIABILITY_LANES: Readonly<Record<string, Lane>> = {
  // Status feeds are rolling windows (Statuspage caps at 50; OpenAI's page
  // holds about a month), so an incident scrolling out was not un-posted.
  // An incident that resolves diffs as 'modified' (resolved_at null → set).
  // The JSON feed names no component; the page's RSS feed, fetched in the same
  // tick, does, and for about three months of incidents where the JSON feed
  // holds 25. So the parse reads the stored incidents too and gives each one
  // the RSS feed still lists its components. The scope marks the parse that
  // first does: incidents already stored gain their components in place, not
  // as one change each.
  'openai-status': {
    sides: [OPENAI_STATUS_FEED],
    removals: 'append-only',
    scope: 'the RSS feed’s components on every stored incident it lists',
    scopeRewrites: true,
    readsStored: true,
    parse: (text, { prov, snapshotId, side, stored }) => {
      const held = storedIncidents(stored ?? [])
      const { rows, unlisted } = parseOpenaiStatus(text, side(OPENAI_STATUS_FEED), prov, held.rows)
      const notes = [
        unlisted ? `${unlisted} incidents not in the RSS feed yet: no components` : null,
        held.unread ? `${held.unread} stored incidents in an older row shape left as stored` : null,
      ].filter(Boolean)
      return {
        entities: normalizeIncidents(rows, snapshotId),
        note: notes.length ? notes.join('; ') : undefined,
      }
    },
  },
  'anthropic-status': {
    sides: [],
    removals: 'append-only',
    parse: (text, { prov, snapshotId }) => {
      const { rows, maintenances } = parseAnthropicStatus(text, prov)
      return {
        entities: normalizeIncidents(rows, snapshotId),
        note: maintenances ? `${maintenances} scheduled maintenances skipped` : undefined,
      }
    },
  },
  'mistral-status': {
    sides: [],
    removals: 'append-only',
    parse: (text, { prov, snapshotId }) => ({
      entities: normalizeIncidents(parseMistralStatus(text, prov).rows, snapshotId),
    }),
  },
  // The RSS feed gives each incident's start; its Atom twin, fetched in the
  // same tick, gives a resolved incident's end.
  'deepseek-status': {
    sides: [DEEPSEEK_ATOM],
    removals: 'append-only',
    parse: (text, { prov, snapshotId, side }) => ({
      entities: normalizeIncidents(
        parseDeepseekStatus(text, side(DEEPSEEK_ATOM), prov).rows,
        snapshotId,
      ),
    }),
  },
  'xai-status': {
    sides: [],
    removals: 'append-only',
    parse: (text, { prov, snapshotId }) => ({
      entities: normalizeIncidents(parseXaiStatus(text, prov).rows, snapshotId),
    }),
  },
  'google-cloud-status': {
    sides: [],
    removals: 'append-only',
    parse: (text, { prov, snapshotId }) => {
      const { rows, skipped } = parseGoogleCloudStatus(text, prov)
      return {
        entities: normalizeIncidents(rows, snapshotId),
        note: skipped ? `${skipped} incidents skipped: no Gemini / Vertex AI product` : undefined,
      }
    },
  },
}
