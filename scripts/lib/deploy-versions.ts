// What scripts/deploy.ts reads off wrangler and the new build. Pure, no wrangler, no network.

/** The version id `wrangler versions upload` wrote to WRANGLER_OUTPUT_FILE_PATH, one JSON object a line. */
export function uploadedVersion(output: string): string | null {
  for (const line of output.split('\n')) {
    if (!line.trim()) continue
    const entry = JSON.parse(line) as { type?: string; version_id?: string | null }
    if (entry.type === 'version-upload') return entry.version_id ?? null
  }
  return null
}

/** The version taking all the traffic in `wrangler deployments status --json`, or null when it is split or unreadable. */
export function liveVersion(stdout: string): string | null {
  const start = stdout.indexOf('{')
  const end = stdout.lastIndexOf('}')
  if (start === -1 || end < start) return null
  let status: { versions?: { version_id: string; percentage: number }[] }
  try {
    status = JSON.parse(stdout.slice(start, end + 1)) as typeof status
  } catch {
    return null
  }
  return status.versions?.find((v) => v.percentage === 100)?.version_id ?? null
}

/** The header that sends one request to `version`, whatever its share of the traffic. */
export const overrideHeader = (worker: string, version: string): Record<string, string> => ({
  'Cloudflare-Workers-Version-Overrides': `${worker}="${version}"`,
})

export type PublishAnswer = 'done' | 'other-build' | 'wait'

/**
 * What POST /api/publish said. A location that has not heard of the deployment yet ignores the
 * override and lets the live build answer, so only an answer naming our own build counts.
 */
export function publishAnswer(body: unknown, build: string): PublishAnswer {
  const answer = body as { status?: string; build?: string | null } | null
  if (answer?.build !== build) return 'other-build'
  return answer.status === 'current' || answer.status === 'published' ? 'done' : 'wait'
}
