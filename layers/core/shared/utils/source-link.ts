// What a page links to for a source URL (DESIGN.md › Link targets). A datum's
// source_url is the URL we fetched, and a third of them open JSON, a feed, an
// API endpoint or a bare EDGAR folder. A page links to the publisher's page a
// person can read and prints the fetched URL beside it, labelled with its
// format. The API, the exports and the MCP tools keep the fetched URL as it is.

import { SOURCE_PAGES } from './source-pages'

/** The label on a link to a fetched URL that is not a page. */
export type SourceFormat = 'JSON' | 'XML' | 'CSV' | 'ZIP' | 'feed' | 'API' | 'folder' | 'data'

export interface SourceLink {
  /** The URL the datum carries. */
  url: string
  /** The page a person can read; null when the URL isn't one and no page is known for it. */
  page: string | null
  /**
   * Set when `url` isn't a readable page and is worth its own link: the label
   * that link carries. Null when `url` is the page, or when the page is the
   * same thing in readable form (an EDGAR folder and its index).
   */
  format: SourceFormat | null
}

const SEC = 'https://www.sec.gov'
const companyPage = (cik: string) =>
  `${SEC}/cgi-bin/browse-edgar?action=getcompany&CIK=${cik.padStart(10, '0')}`

/** '0001628280-26-059795' from the 18 digits an EDGAR folder is named. */
const dashed = (digits: string) =>
  `${digits.slice(0, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`

const PAGE_FILE = /\.(html?|md|pdf|txt|aspx|php|mp3|mp4)$/i

/** The format of a URL that opens something other than a page, or null for a page. */
export function sourceFormat(url: string): SourceFormat | null {
  const u = parse(url)
  if (!u) return null
  const capture = waybackCapture(u)
  if (capture) return capture.calendar ? null : sourceFormat(capture.of)
  const path = u.pathname.toLowerCase()
  // A host's front page is a page, whatever the host is named (openapi.twse.com.tw).
  if (path === '/' || PAGE_FILE.test(path)) return null
  if (/\.(zip|gz|tgz|tar)$/.test(path)) return 'ZIP'
  if (/\.json$/.test(path)) return 'JSON'
  if (/\.csv\/?$/.test(path)) return 'CSV'
  if (/\.(atom|rss)$/.test(path) || /(^|\/)(rss|feed|atom)(\/index)?(\.xml)?\/?$/.test(path)) {
    return 'feed'
  }
  if (/\.(xml|xsd)$/.test(path)) return 'XML'
  if (u.host === 'www.sec.gov' && /^\/archives\/edgar\/data(\/\d+){0,2}\/?$/.test(path)) {
    return 'folder'
  }
  // An API by its name alone: a host label that ends in "api" (api., boards-api.,
  // openapi.) or a versioned /api/v1/ path. A bare /api/ is also where docs and
  // price pages live (openai.com/api/pricing), so it counts only for a URL the
  // registry gives a page (sourceLink).
  if (/(^|[.-])[a-z]*api\./.test(u.host) || /\/api\/v\d+\//.test(path)) return 'API'
  if (u.host === 'efts.sec.gov' || (u.host === 'web.archive.org' && path.startsWith('/cdx/'))) {
    return 'API'
  }
  return null
}

/** The page to link and, when it differs from the fetched URL, the label for the fetched one. */
export function sourceLink(url: string): SourceLink {
  const u = parse(url)
  if (!u) return { url, page: url, format: null }

  const derived = edgarPage(u) ?? waybackPage(u)
  if (derived) return { url, ...derived }

  const format = sourceFormat(url)
  const page =
    registeredPage(u) ??
    UNRATED_PAGES[`${u.origin}${u.pathname}`] ??
    schemePage(u) ??
    (format ? siblingPage(u) : null)
  if (page) return { url, page, format: format ?? (u.pathname.includes('/api/') ? 'API' : 'data') }
  return { url, page: format ? null : url, format }
}

/** The URL a page links for a source: the readable page, or the fetched URL when none is known. */
export function sourcePage(url: string): string {
  return sourceLink(url).page ?? url
}

function parse(url: string): URL | null {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null
  } catch {
    return null
  }
}

/**
 * EDGAR's own URL scheme, which no registry entry can list: a filing and a
 * company are per row. A filing's folder and its XBRL files go to the filing's
 * index page; a company's JSON goes to its filing list; a full-text search
 * goes to the search page with the same query.
 */
function edgarPage(u: URL): Pick<SourceLink, 'page' | 'format'> | null {
  if (u.host === 'www.sec.gov') {
    const filing = u.pathname.match(/^\/Archives\/edgar\/data\/(\d+)\/(\d{18})(?:\/([^/]*))?$/)
    if (filing) {
      const [, cik, digits, file = ''] = filing
      const index = `${SEC}/Archives/edgar/data/${cik}/${digits}/${dashed(digits!)}-index.htm`
      // The index page is the folder's listing with the form and the documents named.
      if (file === '') return { page: index, format: null }
      const format = sourceFormat(u.href)
      return format ? { page: index, format } : null
    }
    const company = u.pathname.match(/^\/Archives\/edgar\/data\/(\d+)\/?$/)
    if (company) return { page: companyPage(company[1]!), format: null }
    return null
  }
  if (u.host === 'data.sec.gov') {
    const cik = u.pathname.match(/^\/(?:submissions|api\/xbrl\/[a-z]+)\/CIK(\d+)[./-]/)
    return cik ? { page: companyPage(cik[1]!), format: 'JSON' } : null
  }
  if (u.host === 'efts.sec.gov' && u.pathname === '/LATEST/search-index') {
    const query = u.search.slice(1)
    return { page: `${SEC}/edgar/search/${query ? `#/${query}` : ''}`, format: 'API' }
  }
  return null
}

/** A Wayback Machine URL: the capture's stamp, the URL captured, and whether it is the calendar. */
function waybackCapture(u: URL): { stamp: string; of: string; calendar: boolean } | null {
  if (u.host !== 'web.archive.org') return null
  const m = `${u.pathname}${u.search}`.match(/^\/web\/(\d{4,14})(\*|[a-z]{2}_)?\/(https?:\/.+)$/)
  if (!m) return null
  return { stamp: m[1]!, of: m[3]!.replace(/^(https?:\/)(?!\/)/, '$1/'), calendar: m[2] === '*' }
}

/**
 * A backfill reads a capture's original bytes (`id_`). The page is the same
 * capture as the Wayback Machine replays it. A capture of a feed or of JSON
 * has no replay to read, so it goes to that year's calendar of captures.
 */
function waybackPage(u: URL): Pick<SourceLink, 'page' | 'format'> | null {
  const capture = waybackCapture(u)
  if (!capture || capture.calendar) return null
  const format = sourceFormat(capture.of)
  if (format) {
    const year = capture.stamp.slice(0, 4)
    return { page: `https://web.archive.org/web/${year}*/${capture.of}`, format }
  }
  const replay = `https://web.archive.org/web/${capture.stamp}/${capture.of}`
  return replay === u.href ? null : { page: replay, format: null }
}

/**
 * URLs our own rows cite that sources.yaml doesn't rate, since nothing is read
 * from them: the endpoint the latency probes call.
 */
const UNRATED_PAGES: Readonly<Record<string, string>> = {
  'https://openrouter.ai/api/v1/chat/completions':
    'https://openrouter.ai/docs/api-reference/chat-completion',
}

/**
 * Two vendors' URL schemes a registry entry can't list. GitHub's search API
 * and its search page take the same query, which differs by day. A Statuspage
 * site serves its incident history as a page beside the v2 API, at whatever
 * host a source read before it moved.
 */
function schemePage(u: URL): string | null {
  if (u.host === 'api.github.com' && u.pathname === '/search/issues') {
    const q = u.searchParams.get('q')
    return q ? `https://github.com/search?q=${encodeURIComponent(q)}&type=pullrequests` : null
  }
  if (/^\/api\/v2\/[a-z-]+\.json$/.test(u.pathname)) return `${u.origin}/history`
  return null
}

interface Registered {
  origin: string
  /** The path's folders: '/electricity/data/eia861/zip/'. */
  folder: string
  page: string
}

let exact: Map<string, string> | undefined
let patterns: Array<readonly [RegExp, string]> | undefined
let registered: Registered[] | undefined

function load() {
  exact = new Map()
  patterns = []
  registered = []
  for (const [fetched, page] of SOURCE_PAGES) {
    if (fetched.includes('{')) patterns.push([templatePattern(fetched), page])
    else exact.set(fetched, page)
    const u = parse(fetched.replace(/\{[a-z_]+\}/g, 'x'))
    if (u) registered.push({ origin: u.origin, folder: folderOf(u.pathname), page })
  }
}

/** sources.yaml › `page:`, matched on the fetched URL without its query string. */
function registeredPage(u: URL): string | null {
  if (!exact || !patterns) load()
  const key = `${u.origin}${decoded(u.pathname)}`
  return exact!.get(key) ?? patterns!.find(([pattern]) => pattern.test(key))?.[1] ?? null
}

/**
 * A file beside a registered source is the same publisher's dataset: another
 * half-year of EIA's balance files, another year of its utility file, another
 * endpoint of the same API. It takes the page of the registered URLs it shares
 * the most folders with (two at least), when those agree on one.
 */
function siblingPage(u: URL): string | null {
  if (!registered) load()
  const folder = folderOf(u.pathname)
  let depth = 2
  let pages = new Set<string>()
  for (const r of registered!) {
    if (r.origin !== u.origin) continue
    const shared = sharedFolders(folder, r.folder)
    if (shared < depth) continue
    if (shared > depth) pages = new Set()
    depth = shared
    pages.add(r.page)
  }
  return pages.size === 1 ? [...pages][0]! : null
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

function sharedFolders(a: string, b: string): number {
  const left = a.split('/')
  const right = b.split('/')
  let n = 0
  // Both start with '' (the leading slash) and end with '' (the trailing one).
  while (n + 1 < left.length - 1 && n + 1 < right.length - 1 && left[n + 1] === right[n + 1]) n++
  return n
}

function decoded(path: string): string {
  try {
    return decodeURI(path)
  } catch {
    return path
  }
}

/** `{start}` in a registered URL stands for a run of anything but a slash. */
function templatePattern(template: string): RegExp {
  const escaped = template
    .split(/\{[a-z_]+\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]+')
  return new RegExp(`^${escaped}$`)
}
