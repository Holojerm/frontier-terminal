import {
  StatuspageIncidentsOutput,
  registerParser,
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

export const OPENAI_STATUS_FEED = 'openai-status-feed'
const FEED_FIXTURE = 'fixtures/status/openai-status-feed.xml'

// Calls without `prov` read the fixture's provenance, keeping the determinism gate byte-identical.
export function parseOpenaiStatus(
  text: string,
  feedRss: string,
  prov: Provenance = fixtureProvenance('openai-status'),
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
  let unlisted = 0
  for (const row of rows) {
    const named = components.get(row.incident_id)
    if (named) row.components = named
    else unlisted += 1
  }
  return { ...StatuspageIncidentsOutput.parse({ rows }), unlisted }
}

registerParser({
  name: 'openai-status',
  fixturePath: 'fixtures/status/openai-status.json',
  sideFixturePaths: [FEED_FIXTURE],
  schema: StatuspageIncidentsOutput,
  // The registry hashes the schema-shaped output; `unlisted` is a run note.
  parse: (text, side) => ({ rows: parseOpenaiStatus(text, side(FEED_FIXTURE)).rows }),
})
