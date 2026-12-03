import { setLane, type Lane } from '#layers/core/server/pipeline/lanes'
import { normalizeJobs } from './normalize'
import { parseAnthropicGreenhouse } from './parsers/hiring/anthropic-greenhouse'
import { parseGoogleCareers } from './parsers/hiring/google-careers'
import { parseMistralAshby } from './parsers/hiring/mistral-ashby'
import { parseOpenaiAshby } from './parsers/hiring/openai-ashby'
import { parseXaiSpacexGreenhouse } from './parsers/hiring/xai-spacex-greenhouse'

// The job boards' lanes. Every one is a 'set': the board IS the current list
// of open roles, so a role that leaves it closed. A Greenhouse board joins
// its /departments payload, fetched as a side in the same tick. Registered in
// server/registries/lanes.ts.

const set = setLane

export const TALENT_LANES: Readonly<Record<string, Lane>> = {
  'openai-ashby': set((text, { prov, snapshotId }) => ({
    entities: normalizeJobs(parseOpenaiAshby(text, prov).rows, snapshotId),
  })),
  'mistral-ashby': set((text, { prov, snapshotId }) => ({
    entities: normalizeJobs(parseMistralAshby(text, prov).rows, snapshotId),
  })),
  // The feed is Alphabet-wide; only DeepMind's roles become rows, and the
  // rest are counted in the run note.
  'google-careers': set((text, { prov, snapshotId }) => {
    const { rows, skipped } = parseGoogleCareers(text, prov)
    return {
      entities: normalizeJobs(rows, snapshotId),
      note: skipped ? `not DeepMind, skipped: ${skipped}` : undefined,
    }
  }),
  'anthropic-greenhouse': {
    sides: ['anthropic-greenhouse-departments'],
    removals: 'set',
    parse: (text, { prov, snapshotId, side }) => ({
      entities: normalizeJobs(
        parseAnthropicGreenhouse(text, side('anthropic-greenhouse-departments'), prov).rows,
        snapshotId,
      ),
    }),
  },
  // SpaceX's whole board; only its SpaceXSI roles (xAI's) become rows, and the
  // rest are counted in the run note.
  'xai-spacex-greenhouse': {
    sides: ['xai-spacex-greenhouse-departments'],
    removals: 'set',
    parse: (text, { prov, snapshotId, side }) => {
      const { rows, skipped } = parseXaiSpacexGreenhouse(
        text,
        side('xai-spacex-greenhouse-departments'),
        prov,
      )
      return {
        entities: normalizeJobs(rows, snapshotId),
        note: skipped ? `not SpaceXSI, skipped: ${skipped}` : undefined,
      }
    },
  },
}
