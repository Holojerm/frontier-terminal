import { GreenhouseJobsOutput, type Provenance } from '#layers/core/server/utils/contracts'
import { TransientParseError } from '#layers/core/server/pipeline/lanes'

// Shared helpers for the hiring lane. Deterministic: no clocks, no
// randomness, no locale-sensitive compares.

// Plain code-unit compare: localeCompare is environment-sensitive and would break the
// determinism gate's cross-machine promise.
export function compareByJobId(a: { job_id: string }, b: { job_id: string }): number {
  return a.job_id < b.job_id ? -1 : a.job_id > b.job_id ? 1 : 0
}

// ---- Greenhouse (shared by the anthropic and SpaceX boards) -----------------

export interface GreenhouseJob {
  id: number
  title: string
  location: { name: string } | null
  first_published: string | null
  updated_at: string | null
  company_name: string | null
  /** The board owner's custom fields, cut to an allowlist before parsing (redact.ts). */
  metadata?: { name: string; value: unknown }[] | null
}

interface GreenhouseDepartment {
  name: string
  jobs: { id: number }[]
}

/**
 * A join mismatch small enough to be the snapshot race rather than drift.
 *
 * The board is two HTTP requests about a second apart, so a job posted between them is in
 * /jobs and not yet in /departments. The throw stays: dropping the job, or emitting it
 * with a null department, moves a cluster count by one for a tick, and a count that dips
 * and recovers is the shape of the hiring signal this terminal alerts on. Losing one tick
 * is cheaper than a headline saying a lab pulled a role it did not pull. The type changes
 * who hears about it: for a TransientParseError (layers/core/server/pipeline/lanes.ts) the
 * refresh raises the ops event only when the next tick has not cleared it.
 */
export class JoinRaceError extends TransientParseError {}

/**
 * Unjoined jobs that can still be the race rather than a changed payload. Above this the
 * two feeds disagree about more than a second's worth of postings, which is drift; if
 * Greenhouse stops listing ids under departments, every job is unjoined at once and lands
 * well clear of it.
 */
export const MAX_UNJOINED_JOBS = 5

export function greenhouseRow(
  job: GreenhouseJob,
  provider: 'anthropic' | 'xai',
  department: string | null,
  prov: Provenance,
) {
  return {
    provider,
    job_id: String(job.id),
    title: job.title,
    department,
    team: null, // Greenhouse board API has no team concept
    location: job.location?.name ?? null,
    employment_type: null, // not carried by the Greenhouse jobs endpoint
    published_at: job.first_published ?? null,
    updated_at: job.updated_at ?? null,
    // Passed through verbatim, never rewritten: on SpaceX's board, read for xAI's
    // roles, this is "SpaceX" (the old xAI board said "SpaceXAI", then "SpaceXSI").
    company_name: job.company_name ?? null,
    source_url: prov.source_url,
    fetched_at: prov.fetched_at,
  }
}

// A Greenhouse jobs payload carries no department field, so every Greenhouse parser takes
// the /departments payload too. Live boards are joined against their own live
// /departments, never the committed fixture.
export function parseGreenhouseBoard(
  provider: 'anthropic' | 'xai',
  jobsText: string,
  departmentsText: string,
  prov: Provenance,
) {
  const payload = JSON.parse(jobsText) as { jobs: GreenhouseJob[] }
  return joinGreenhouseDepartments(
    `${provider}-greenhouse`,
    provider,
    payload.jobs,
    departmentsText,
    prov,
  )
}

/**
 * Rows for `jobs`, each joined to its department. `board` names the source in errors.
 * A filtered board passes only the jobs it keeps, so a role it skips can never fail
 * the join.
 */
export function joinGreenhouseDepartments(
  board: string,
  provider: 'anthropic' | 'xai',
  jobs: readonly GreenhouseJob[],
  departmentsText: string,
  prov: Provenance,
) {
  const departmentsPayload = JSON.parse(departmentsText) as {
    departments: GreenhouseDepartment[]
  }

  const deptByJobId = new Map<number, string>()
  for (const dept of departmentsPayload.departments) {
    for (const job of dept.jobs) {
      // First mapping wins (file order, deterministic). The committed fixtures are
      // join-consistent: no job id appears under two departments.
      if (!deptByJobId.has(job.id)) deptByJobId.set(job.id, dept.name)
    }
  }

  // Fail loudly rather than emit a null department: the join is this source's
  // whole reason for a second fetch, and silent nulls would hide source drift
  // from the repair path. Every unjoined id is named, not just the first, so
  // the run detail says whether this was one posting or a broken payload.
  const unjoined = jobs.filter((job) => !deptByJobId.has(job.id)).map((job) => job.id)
  if (unjoined.length > 0) {
    const message = `${board}: ${unjoined.length} job(s) missing from departments join: ${unjoined.join(', ')}`
    throw unjoined.length <= MAX_UNJOINED_JOBS ? new JoinRaceError(message) : new Error(message)
  }

  const rows = jobs
    .map((job) => greenhouseRow(job, provider, deptByJobId.get(job.id)!, prov))
    .sort(compareByJobId)
  return GreenhouseJobsOutput.parse({ rows })
}
