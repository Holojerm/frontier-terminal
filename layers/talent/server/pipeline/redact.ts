// Fields a job board returns that name people, removed before a payload is
// hashed, archived to R2 or parsed (layers/core/server/pipeline/lanes.ts ›
// PayloadRedaction). "Store the source bytes" means the bytes we rely on, not
// personal data a vendor happens to include: xAI's Greenhouse board put each
// role's Team Lead (name, work email, employee id) in `metadata`.
//
// A Greenhouse board's `metadata` is whatever custom fields its owner defines, so it is
// cut to an allowlist rather than scrubbed of known personal fields. The one kept is
// SpaceX's Program label, which the xai-spacex-greenhouse parser filters on.

import type { PayloadRedaction } from '#layers/core/server/pipeline/lanes'

/** Metadata fields kept by name: labels a board owner puts on a role, never a person. */
const KEPT_METADATA: ReadonlySet<string> = new Set(['Program'])

/** Greenhouse jobs and departments payloads: every job's `metadata` cut to KEPT_METADATA. */
function stripGreenhouseMetadata(text: string): string {
  const data = JSON.parse(text) as {
    jobs?: Record<string, unknown>[]
    departments?: { jobs?: Record<string, unknown>[] }[]
  }
  const jobs = [...(data.jobs ?? []), ...(data.departments ?? []).flatMap((d) => d.jobs ?? [])]
  for (const job of jobs) {
    const kept = Array.isArray(job.metadata)
      ? job.metadata.filter((m: { name?: unknown } | null) => KEPT_METADATA.has(String(m?.name)))
      : []
    // An empty list is deleted, so a board with no kept field hashes as it did before.
    if (kept.length) job.metadata = kept
    else delete job.metadata
  }
  return JSON.stringify(data)
}

export const GREENHOUSE_REDACTION: PayloadRedaction = {
  matches: (url) => url.startsWith('https://boards-api.greenhouse.io/'),
  redact: stripGreenhouseMetadata,
}
