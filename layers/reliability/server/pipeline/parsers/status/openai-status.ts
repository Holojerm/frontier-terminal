import {
  StatuspageIncidentsOutput,
  registerParser,
  type IncidentRow,
  type Provenance,
} from '#layers/core/server/utils/contracts'
import { fixtureProvenance } from '#layers/core/server/utils/fixture-provenance'
import { incidentioItems } from './incidentio-rss'
import { parseStatuspageIncidents } from './statuspage'

// openai-status — status.openai.com incidents (Statuspage v2 shape, served by
// incident.io), joined to the page's RSS feed (openai-status-feed, /feed.rss).
//
// The JSON feed states each incident's impact, status, start and end and no
// component. The RSS feed lists the same incidents by the same ULID with the
// components each was filed under (Chat Completions, Conversations, Dots) and
// no impact. So a row is the JSON feed's, with the RSS item's component names.
// An incident the RSS feed does not list yet (a post between the two fetches)
// keeps an empty list until the next tick reads both again.
//
// The JSON feed holds its newest 25 incidents and the RSS feed about three
// months of them. An incident stored from an earlier read that has left the
// JSON feed is still in the RSS feed, so it is emitted again as stored with
// the RSS item's components. Nothing else on it is read from the RSS item,
// and an RSS item with no stored row yields no row: the feed prints no impact.

export const OPENAI_STATUS_FEED = 'openai-status-feed'
const FEED_FIXTURE = 'fixtures/status/openai-status-feed.xml'

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Calls without `prov` read the fixture's provenance, keeping the determinism gate byte-identical.
export function parseOpenaiStatus(
  text: string,
  feedRss: string,
  prov: Provenance = fixtureProvenance('openai-status'),
  stored: readonly IncidentRow[] = [],
) {
  let items
  try {
    items = incidentioItems(feedRss)
  } catch (err) {
    throw new Error(`openai-status: the RSS side: ${err instanceof Error ? err.message : err}`, {
      cause: err,
    })
  }
  const components = new Map(items.map((i) => [i.id, i.components]))
  const { rows } = parseStatuspageIncidents('openai', text, prov)
  const listed = new Set<string>()
  let unlisted = 0
  for (const row of rows) {
    listed.add(row.incident_id)
    const named = components.get(row.incident_id)
    if (named) row.components = named
    else unlisted += 1
  }
  // Stored incidents the JSON feed has dropped and the RSS feed still lists.
  let refilled = 0
  for (const held of stored) {
    const named = components.get(held.incident_id)
    if (held.provider !== 'openai' || listed.has(held.incident_id) || !named) continue
    listed.add(held.incident_id)
    rows.push({ ...held, components: named, ...prov })
    refilled += 1
  }
  rows.sort((a, b) => byString(a.incident_id, b.incident_id))
  return { ...StatuspageIncidentsOutput.parse({ rows }), unlisted, refilled }
}

registerParser({
  name: 'openai-status',
  fixturePath: 'fixtures/status/openai-status.json',
  sideFixturePaths: [FEED_FIXTURE],
  schema: StatuspageIncidentsOutput,
  // The registry hashes the schema-shaped output; `unlisted` and `refilled` are run notes.
  parse: (text, side) => ({ rows: parseOpenaiStatus(text, side(FEED_FIXTURE)).rows }),
})
