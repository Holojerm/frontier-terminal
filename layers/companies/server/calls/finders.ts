// Where a company's next call document appears, for the companies whose page
// answers our client and names the file in a way a rule can check. Pure.
//
// Two shapes. A results page lists every call, so a link is taken only when it
// is new and its file name states the call's quarter or date. An event page is
// one call's own page (its address is built from the quarter), and is itself
// the document.
//
// Not here, and still added by hand to curated/earnings-calls.json: the sites
// on Q4 Inc's platform (Alphabet, Meta, Amazon, NVIDIA, Qualcomm, Ciena, Super
// Micro, CoreWeave, DTE), whose terms bar automated reading and whose pages
// answer our client 403; Intel, whose terms bar automated reading (section
// 4.1.14, read 2026-12-10); and Hut 8, whose files carry no name to check.
// docs/source-audit.md has each site's terms as read on 2026-12-10.

export interface CallFinder {
  kind: 'transcript' | 'remarks' | 'audio'
  /** The page read: a results page, or with {placeholders} the call's own event page. */
  page: string
  /** The file a results page links, as written in the page. Absent: the event page is the document. */
  link?: RegExp
  /** What an event page holds once the document is on it, with {placeholders}. */
  holds?: string
}

/** One call a document is looked for: the quarter it reported and the day its release was filed. */
export interface SoughtCall {
  fiscal_year: number
  quarter: number
  filed: string
}

export const CALL_FINDERS: Readonly<Record<string, CallFinder>> = {
  // The event page is up before the call; the transcript's anchor arrives with it.
  MSFT: {
    kind: 'transcript',
    page: 'https://www.microsoft.com/en-us/investor/events/fy-{fy}/earnings-fy-{fy}-q{q}',
    holds: 'transcriptfy-?{fy2}q{q}',
  },
  AMD: {
    kind: 'transcript',
    page: 'https://ir.amd.com/financial-information/financial-results',
    link: /https:\/\/d1io3yog0oux5\.cloudfront\.net\/_[0-9a-f]{32}\/amd\/db\/\d+\/\d+\/webcast_transcript\/[^"'<>\s\\]+\.pdf/,
  },
  DELL: {
    kind: 'transcript',
    page: 'https://investors.delltechnologies.com/financial-information/financial-results',
    link: /https:\/\/investors\.delltechnologies\.com\/_assets\/_[0-9a-f]{32}\/delltechnologies\/db\/\d+\/\d+\/webcast_transcript\/[^"'<>\s\\]+\.pdf/,
  },
  HPE: {
    kind: 'transcript',
    page: 'https://investors.hpe.com/financial/quarterly-results',
    link: /\/~\/media\/Files\/H\/HP-Enterprise-IR\/documents\/[^"'<>\s\\]*transcript[^"'<>\s\\]*\.pdf/,
  },
  CORZ: {
    kind: 'remarks',
    page: 'https://investors.corescientific.com/financial-information/financial-results',
    link: /https:\/\/d1io3yog0oux5\.cloudfront\.net\/_[0-9a-f]{32}\/corescientific\/db\/\d+\/\d+\/prepared_remarks\/[^"'<>\s\\]+\.pdf/,
  },
  AEP: {
    kind: 'audio',
    page: 'https://www.aep.com/investors/events/',
    link: /https:\/\/docs\.aep\.com\/docs\/newsroom\/resources\/earnings\/\d{4}-\d{2}\/\d{4}q[1-4]_conf_call\.mp3/,
  },
  GEV: {
    kind: 'transcript',
    page: 'https://www.gevernova.com/investors',
    link: /\/sites\/default\/files\/gev_webcast_transcript_\d{8}\.pdf/,
  },
}

/** A page address or `holds` pattern with the call's quarter and date filled in. */
export function fillCall(template: string, call: SoughtCall): string {
  const [yyyy, mm, dd] = call.filed.split('-') as [string, string, string]
  const parts: Record<string, string> = {
    fy: String(call.fiscal_year),
    fy2: String(call.fiscal_year).slice(2),
    q: String(call.quarter),
    yyyy,
    mm,
    dd,
  }
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => parts[key] ?? whole)
}

/**
 * A file's address without the part its host changes on every site build
 * (`/_<32 hex>/` on Equisolve's file hosts), so a file held under last
 * quarter's address isn't taken for a new one.
 */
export const fileKey = (url: string) => url.replace(/\/_[0-9a-f]{32}\//, '/')

/** Each distinct file a page links that the finder's pattern matches, as an absolute URL, in page order. */
export function pageLinks(html: string, finder: CallFinder, pageUrl: string): string[] {
  if (!finder.link) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of html.matchAll(new RegExp(finder.link.source, 'gi'))) {
    let url: string
    try {
      url = new URL(m[0].replaceAll('&amp;', '&'), pageUrl).href
    } catch {
      continue
    }
    if (seen.has(fileKey(url))) continue
    seen.add(fileKey(url))
    out.push(url)
  }
  return out
}

const ORDINAL = ['first', 'second', 'third', 'fourth']

const shiftDay = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * Whether a file's address states this call: its quarter and fiscal year
 * ("Q3_FY27", "3Q26", "2026q3", "q4-2026/", "Fourth Quarter and Full Year
 * 2025"), or its date within a day of the filing ("10282026").
 */
export function namesCall(url: string, call: SoughtCall): boolean {
  let name = fileKey(url)
  try {
    name = decodeURIComponent(new URL(name).pathname)
  } catch {
    // An address that doesn't decode is matched as written.
  }
  name = name.toLowerCase().replaceAll('+', ' ')
  const y4 = String(call.fiscal_year)
  const q = call.quarter
  const gap = '[^a-z0-9]*'
  const year = `(?:fy)?${gap}'?(?:${y4}|${y4.slice(2)})(?!\\d)`
  const stated = [
    `q${q}${gap}${year}`,
    `(?<!\\d)${q}q${gap}${year}`,
    `(?<!\\d)${y4}${gap}q${q}(?!\\d)`,
    `${ORDINAL[q - 1]}${gap}quarter.{0,40}?${y4}`,
  ]
  if (stated.some((p) => new RegExp(p).test(name))) return true
  for (const n of [-1, 0, 1]) {
    const [y, m, d] = shiftDay(call.filed, n).split('-') as [string, string, string]
    if (
      [`${m}${d}${y}`, `${y}${m}${d}`, `${y}-${m}-${d}`, `${m}-${d}-${y}`].some((s) =>
        name.includes(s),
      )
    )
      return true
  }
  return false
}

export interface PageReading {
  /** The files to take for the call. */
  found: string[]
  /** What the page showed, kept on the read log. */
  note: string
}

/**
 * What a fetched page offers for a call: the files to take, or why none.
 * `held` is the fileKey of every document already held for the company.
 */
export function readFinderPage(
  html: string,
  finder: CallFinder,
  call: SoughtCall,
  held: ReadonlySet<string>,
): PageReading {
  const pageUrl = fillCall(finder.page, call)
  if (finder.holds && !new RegExp(fillCall(finder.holds, call), 'i').test(html))
    return { found: [], note: 'the event page is up, the document is not on it yet' }
  if (!finder.link) {
    return held.has(fileKey(pageUrl))
      ? { found: [], note: 'already held' }
      : { found: [pageUrl], note: 'the event page holds the document' }
  }
  const links = pageLinks(html, finder, pageUrl)
  if (!links.length) return { found: [], note: 'no link on the page matches the pattern' }
  const fresh = links.filter((u) => !held.has(fileKey(u)))
  if (!fresh.length) return { found: [], note: `${links.length} links, none new` }
  const named = fresh.filter((u) => namesCall(u, call))
  if (!named.length)
    return { found: [], note: `${fresh.length} new, none names the quarter: ${fresh[0]}` }
  return { found: named, note: `${named.length} new of ${links.length} links` }
}
