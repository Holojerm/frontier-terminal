// The label on a link to one of the site's own machine-readable routes: an export
// file, an API route, the alerts feed (DESIGN.md › Link targets). These are what /data
// is for, so the target stays, and the label says what opens before the click.
// TerminalFileLink is the one component that prints such a link.

export type FileFormat = 'CSV' | 'JSON' | 'NDJSON' | 'Parquet' | 'Atom'

const BY_EXTENSION: Record<string, FileFormat> = {
  csv: 'CSV',
  json: 'JSON',
  ndjson: 'NDJSON',
  parquet: 'Parquet',
}

/** What a site path opens, or null for a page. A query or hash changes nothing. */
export function fileFormat(to: string): FileFormat | null {
  const path = to.split(/[?#]/)[0]!
  if (path === '/alerts.xml') return 'Atom'
  const extension = path.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
  if (extension && BY_EXTENSION[extension]) return BY_EXTENSION[extension]
  // Every /api route answers in JSON.
  if (/^\/api(\/|$)/.test(path)) return 'JSON'
  return null
}

/**
 * The link's text with its format: "Sample (CSV)", "/api/probes (JSON)". Text that names
 * the format already ("CSV", "Atom feed", "/export/dictionary.json") is left as it is.
 */
export function fileLinkText(text: string, format: FileFormat): string {
  return text.toLowerCase().includes(format.toLowerCase()) ? text : `${text} (${format})`
}
