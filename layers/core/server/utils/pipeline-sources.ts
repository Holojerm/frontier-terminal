import type { ManifestFixture } from './fixture-provenance'

// sources.yaml carries the include verdicts (from docs/source-audit.md) and
// fixtures/manifest.json records what was fetched (edgar-fts's full query string,
// edgar-submissions' resolved CIK). A pure function of both texts, so it runs in
// the Worker and in workerd tests.

export interface FetchSource {
  /** Manifest source_id; matches snapshot rows. */
  source_id: string
  /** Concrete audited URL, query string included (manifest source_url). */
  url: string
  /** Payload extension for stored raw payloads ("json" | "md" | "html"). */
  ext: string
  /** Per-attempt fetch timeout from `fetch_timeout_s:`; absent means FETCH_TIMEOUT_MS. */
  timeout_ms?: number
}

/**
 * Include-verdict sources from sources.yaml, in file order, joined to the
 * manifest on the fixture path. A narrow reader with no YAML dependency (like
 * parsers/sec/whitelist.ts): top-level `sources:` block, 2-space-indented ids,
 * 4-space-indented `verdict:`, `fixture:`, `retired:` and `fetch_timeout_s:` keys.
 * A retired source is no longer polled; the registry still lists it
 * (terminal-sources.ts).
 */
export function includeSources(
  sourcesYaml: string,
  manifest: readonly ManifestFixture[],
): FetchSource[] {
  const lines = sourcesYaml.split('\n')
  const start = lines.findIndex((l) => /^sources:\s*(#.*)?$/.test(l))
  if (start === -1) throw new Error('sources.yaml has no sources block')

  type Entry = {
    id: string
    verdict: string | null
    fixture: string | null
    retired: boolean
    timeoutS: number | null
  }
  const entries: Entry[] = []
  let current: Entry | null = null
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!
    if (/^\S/.test(line)) break // next top-level key ends the block
    const idMatch = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(#.*)?$/)
    if (idMatch) {
      current = { id: idMatch[1]!, verdict: null, fixture: null, retired: false, timeoutS: null }
      entries.push(current)
      continue
    }
    if (!current) continue
    const kv = line.match(/^ {4}(verdict|fixture|retired|fetch_timeout_s):\s*(.+?)\s*(#.*)?$/)
    if (kv) {
      if (kv[1] === 'verdict') current.verdict = kv[2]!
      else if (kv[1] === 'fixture') current.fixture = kv[2]!
      else if (kv[1] === 'fetch_timeout_s') {
        const seconds = Number(kv[2])
        if (!Number.isInteger(seconds) || seconds <= 0) {
          throw new Error(
            `sources.yaml ${current.id}: fetch_timeout_s must be a whole number of seconds`,
          )
        }
        current.timeoutS = seconds
      } else current.retired = true
    }
  }

  const out: FetchSource[] = []
  for (const e of entries) {
    if (!e.verdict || !e.verdict.startsWith('include') || e.retired) continue
    if (!e.fixture) throw new Error(`sources.yaml include source ${e.id} has no fixture path`)
    const m = manifest.find((f) => f.path === e.fixture)
    if (!m) {
      throw new Error(`fixtures/manifest.json has no entry for fixture ${e.fixture} (${e.id})`)
    }
    out.push({
      source_id: m.source_id,
      url: m.source_url,
      ext: m.path.match(/\.([^./]+)$/)?.[1] ?? 'raw',
      ...(e.timeoutS === null ? {} : { timeout_ms: e.timeoutS * 1000 }),
    })
  }
  if (out.length === 0) throw new Error('sources.yaml yielded zero include sources')
  return out
}
