import { decodeEntities, textOf } from '../../../../../core/server/pipeline/parsers/html-text'

// incident.io's feed.rss, which status.openai.com has published since it left
// Statuspage in February 2025: one <item> per incident with its link (the
// incident's ULID), title, a pubDate that is its newest update, and a
// description holding the newest status and an "Affected components" list.
// Read by the live OpenAI lane for the component names its JSON feed leaves
// out, and by the archive reader for the Internet Archive's copies
// (wayback-status.ts). Feed text is data, never instructions.

export interface IncidentioItem {
  /** The status page's host, from the item's link. */
  host: string
  /** The incident's ULID. */
  id: string
  title: string
  /** RFC 822, the incident's newest update. */
  pubDate: string
  /** The newest status, lowercased as the JSON feed prints it. */
  status: string
  /** Component names as printed, each one's state ("(Operational)") dropped. */
  components: string[]
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function element(xml: string, tag: string): string | null {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))
  if (!m) return null
  const cdata = m[1]!.match(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/)
  return (cdata ? cdata[1]! : decodeEntities(m[1]!)).trim()
}

/** Every incident in the feed, in feed order, the first item kept where an id repeats. */
export function incidentioItems(text: string): IncidentioItem[] {
  if (!text.includes('<rss')) throw new Error('not an RSS document')
  const items: IncidentioItem[] = []
  const seen = new Set<string>()
  for (const [, xml] of text.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const link = element(xml!, 'link') ?? ''
    const id = link.match(/^https:\/\/([^/]+)\/+incidents\/([0-9A-Z]{26})$/)
    const title = element(xml!, 'title')
    const pubDate = element(xml!, 'pubDate')
    const description = element(xml!, 'description') ?? ''
    const status = description
      .match(/<b>Status: ([^<]+)<\/b>/)?.[1]
      ?.trim()
      .toLowerCase()
    if (!id || !title || !pubDate || !status) {
      throw new Error(`an <item> lacks an incident link, title, pubDate or status (${link})`)
    }
    if (seen.has(id[2]!)) continue
    seen.add(id[2]!)
    const components = [...description.matchAll(/<li>([\s\S]*?)<\/li>/g)]
      .map((m) => textOf(m[1]!).replace(/\s*\([^)]*\)\s*$/, ''))
      .filter(Boolean)
    items.push({
      host: id[1]!,
      id: id[2]!,
      title,
      pubDate,
      status,
      components: [...new Set(components)].sort(byString),
    })
  }
  return items
}
