// Decides whether server.json needs publishing to the MCP Registry; run by
// .github/workflows/mcp-publish.yml. A published version is immutable, so an
// edited server.json under an already-published version fails here rather
// than reaching nobody.

import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const REGISTRY = (process.env.REGISTRY ?? 'https://registry.modelcontextprotocol.io').replace(
  /\/+$/,
  '',
)
const local = JSON.parse(
  readFileSync(resolve(import.meta.dir, '..', 'server.json'), 'utf8'),
) as Record<string, unknown>
const label = `${local.name}@${local.version}`

function output(publish: boolean) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `publish=${publish}\n`)
}

/** Key order is not part of a JSON document; compare without it. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

const url = `${REGISTRY}/v0.1/servers/${encodeURIComponent(String(local.name))}/versions/${encodeURIComponent(String(local.version))}`
const res = await fetch(url, {
  headers: { accept: 'application/json' },
  signal: AbortSignal.timeout(30_000),
})

if (res.status === 404) {
  console.info(`mcp-registry: will publish ${label}`)
  output(true)
} else if (res.ok) {
  const published = ((await res.json()) as { server?: Record<string, unknown> }).server ?? {}
  // Only the fields server.json sets: the registry adds its own beside them.
  const changed = Object.keys(local).filter((k) => canonical(published[k]) !== canonical(local[k]))
  if (changed.length) {
    console.error(
      `mcp-registry: ${label} is already published with different ${changed.join(', ')}.`,
    )
    console.error('Bump "version" in server.json.')
    process.exit(1)
  }
  console.info(`mcp-registry: ${label} is already published, unchanged`)
  output(false)
} else {
  console.error(`mcp-registry: ${url} answered HTTP ${res.status}`)
  process.exit(1)
}
