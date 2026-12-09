// sources.yaml › `page:` as the pairs the pages read (layers/core/shared/utils/source-pages.ts).
// Pure text in, text out: scripts/source-pages.ts writes the file, and
// layers/core/test/source-link.test.ts fails when the committed file is behind.

/** A fetched URL without its query string, and the readable page for it. */
export type SourcePage = readonly [fetched: string, page: string]

const withoutQuery = (url: string) => url.replace(/[?#].*$/, '')

/** Every `url:` that is followed by a `page:` in the same entry, once each, sorted. */
export function readSourcePages(sourcesYaml: string): SourcePage[] {
  const pages = new Map<string, string>()
  let url: string | null = null
  for (const line of sourcesYaml.split('\n')) {
    if (/^ {0,2}\S/.test(line)) url = null // a new entry or block
    const field = line.match(/^ {4}(url|page):\s+(\S.*?)\s*$/)
    if (!field) continue
    if (field[1] === 'url') {
      url = withoutQuery(field[2]!)
      continue
    }
    if (url === null) throw new Error(`sources.yaml: page ${field[2]} has no url above it`)
    const known = pages.get(url)
    if (known !== undefined && known !== field[2]) {
      throw new Error(`sources.yaml: ${url} has two pages, ${known} and ${field[2]}`)
    }
    pages.set(url, field[2]!)
  }
  return [...pages].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
}

export function renderSourcePages(pages: readonly SourcePage[]): string {
  const rows = pages.map(([fetched, page]) => `  [${quote(fetched)}, ${quote(page)}],`).join('\n')
  return `// GENERATED from sources.yaml › \`page:\` by \`bun run sources:pages\`. Do not edit:
// change the field in sources.yaml and run it again.

/**
 * A source's fetched URL (no query string; \`{…}\` stands for a part that varies
 * by run) and the publisher's page a person can read for the same data.
 */
export const SOURCE_PAGES: ReadonlyArray<readonly [fetched: string, page: string]> = [
${rows}
]
`
}

function quote(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}
