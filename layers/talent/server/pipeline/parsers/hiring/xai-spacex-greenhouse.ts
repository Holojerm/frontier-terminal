import {
  GreenhouseJobsOutput,
  registerParser,
  type Provenance,
} from '#layers/core/server/utils/contracts'
import { fixtureProvenance } from '#layers/core/server/utils/fixture-provenance'
import { joinGreenhouseDepartments, type GreenhouseJob } from './common'

// xAI's roles on SpaceX's combined Greenhouse board. xAI's own board (boards/xai) has
// answered 404 since 2026-12-01, and its roles were reposted here under new ids. The board
// is SpaceX-wide (~3,300 roles), so only roles whose Program metadata includes
// "SpaceXSI", SpaceX's own label for the xAI side, become rows; the rest are counted in
// the run note, never stored, as google-careers does with Alphabet's feed. The label is
// SpaceX's, not ours, and it also covers X (X Money, X Developer Platform): the
// sources.yaml caveat says so wherever the rows surface.
//
// company_name ("SpaceX") passes through verbatim. Department comes only from the
// /departments join, as on Anthropic's board.

export const XAI_PROGRAM = 'SpaceXSI'

const DEPARTMENTS_FIXTURE = 'fixtures/hiring/xai-spacex-greenhouse-departments.json'

/** A role's Program labels, as the board lists them (a multi-select). */
export function programsOf(job: GreenhouseJob): string[] {
  const value = job.metadata?.find((m) => m.name === 'Program')?.value
  if (typeof value === 'string') return [value]
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

// prov defaults to the fixture manifest's record, so fixture-only output is byte-identical
// for the determinism gate; the refresh orchestrator passes the live provenance and the
// live /departments payload.
export function parseXaiSpacexGreenhouse(
  jobsText: string,
  departmentsText: string,
  prov: Provenance = fixtureProvenance('xai-spacex-greenhouse'),
) {
  const payload = JSON.parse(jobsText) as { jobs?: GreenhouseJob[] }
  if (!Array.isArray(payload.jobs)) throw new Error('xai-spacex-greenhouse: no jobs array')
  const kept: GreenhouseJob[] = []
  const skipped = new Map<string, number>()
  for (const job of payload.jobs) {
    const programs = programsOf(job)
    if (programs.includes(XAI_PROGRAM)) {
      kept.push(job)
      continue
    }
    const label =
      programs.length === 0 ? 'no program' : programs.length === 1 ? programs[0]! : 'several'
    skipped.set(label, (skipped.get(label) ?? 0) + 1)
  }
  // No SpaceXSI role at all is a renamed label or a lost field, not xAI closing every
  // role; failing keeps the set lane from reading it as a mass removal.
  if (kept.length === 0) {
    throw new Error(`xai-spacex-greenhouse: no ${XAI_PROGRAM} roles on the board`)
  }
  const out = joinGreenhouseDepartments('xai-spacex-greenhouse', 'xai', kept, departmentsText, prov)
  const note = [...skipped.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([program, n]) => `${program} ${n}`)
    .join(', ')
  return { ...out, skipped: note }
}

registerParser({
  name: 'xai-spacex-greenhouse',
  lane: 'hiring',
  fixturePath: 'fixtures/hiring/xai-spacex-greenhouse.json',
  sideFixturePaths: [DEPARTMENTS_FIXTURE],
  schema: GreenhouseJobsOutput,
  // The registry hashes the schema-shaped output; `skipped` is a run note.
  parse: (text, side) => ({ rows: parseXaiSpacexGreenhouse(text, side(DEPARTMENTS_FIXTURE)).rows }),
})
