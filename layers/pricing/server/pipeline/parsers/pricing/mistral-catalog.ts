// docs.mistral.ai is a Next.js site (since 2026-11-24, when the .md exports went away). Each
// page streams its model records as React Server Components payload in
// `self.__next_f.push([1,"…"])` scripts: the HTML tables carry no API names, the records do.
// Both Mistral parsers read those records. A model is listed (on the price list and the catalog
// alike) when it is GA or in public preview and either has a catalogPosition or is a dated
// release with an API name: Mistral 5 Flash and Nano launched (2026-12-17) with no position. What
// is left out is the undated family stubs ("Ministral 3") and research models. The records nested
// under relatedModels and replacedBy are links to other models, not rows.

export interface MistralPrice {
  label: string
  priceUsd: number | null
  unit: string | null
}

export interface MistralModel {
  slug: string
  name: string
  status: string
  catalogGroup: string
  catalogPosition: number | null
  modelIds: string[]
  contextWindow: number | null
  shortDescription: string | null
  releasedAt: string | null
  tags?: string[]
  isFree: boolean
  pricing: MistralPrice[]
}

const PUSH = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g
const ROW = /^[0-9a-f]+:([[{].*)$/
const LISTED_STATUS = new Set(['ga', 'publicPreview'])
const UNLISTED_STATUS = new Set(['deprecated', 'retired'])
const LINKS = new Set(['relatedModels', 'replacedBy'])

/** The decoded RSC payload, one `<id>:<json>` row per line. */
function payload(html: string): string {
  let out = ''
  for (const m of html.matchAll(PUSH)) out += JSON.parse(`"${m[1]}"`) as string
  if (out === '') throw new Error('no __next_f payload: the page is no longer server-rendered')
  return out
}

const isModel = (o: Record<string, unknown>): boolean =>
  Array.isArray(o.modelIds) && typeof o.slug === 'string' && typeof o.name === 'string'

function collect(node: unknown, out: Map<string, MistralModel>): void {
  if (Array.isArray(node)) {
    for (const v of node) collect(v, out)
    return
  }
  if (node === null || typeof node !== 'object') return
  const o = node as Record<string, unknown>
  if (isModel(o) && !out.has(o.slug as string))
    out.set(o.slug as string, o as unknown as MistralModel)
  for (const [k, v] of Object.entries(o)) if (!LINKS.has(k)) collect(v, out)
}

/** Every model record on the page, once per slug. */
export function mistralModels(html: string): MistralModel[] {
  const bySlug = new Map<string, MistralModel>()
  for (const line of payload(html).split('\n')) {
    const json = line.match(ROW)?.[1]
    if (!json) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(json)
    } catch {
      continue // text rows (CSS hints, module refs) are not JSON
    }
    collect(parsed, bySlug)
  }
  if (bySlug.size === 0) throw new Error('no model records in the page payload')
  return [...bySlug.values()]
}

const isListed = (m: MistralModel): boolean =>
  LISTED_STATUS.has(m.status) &&
  (m.catalogPosition !== null || (m.modelIds.length > 0 && Boolean(m.releasedAt)))

/** The models the page lists as current, by family, then position (unplaced ones first). */
export function listedModels(html: string): MistralModel[] {
  const listed: MistralModel[] = []
  for (const m of mistralModels(html)) {
    if (!LISTED_STATUS.has(m.status) && !UNLISTED_STATUS.has(m.status)) {
      throw new Error(`${m.name}: unrecognized status ${m.status}`)
    }
    if (isListed(m)) listed.push(m)
  }
  if (listed.length === 0) throw new Error('no listed model found')
  return listed.sort(
    (a, b) =>
      a.catalogGroup.localeCompare(b.catalogGroup) ||
      (a.catalogPosition ?? 0) - (b.catalogPosition ?? 0),
  )
}

// Mistral resells other labs' models. Each one's summary reads "A third-party … model from
// <maker>", or it has no summary and a "third-party" tag (GLM-5.4); those are never Mistral SKUs.
// A third-party record from a maker not listed here, or an id from a listed maker without either
// label, fails the parse so a person decides.
export const THIRD_PARTY_MAKERS = ['Z.ai', 'DeepSeek'] as const
const THIRD_PARTY = /\bthird-party\b.*?\bfrom ([\w.]+)/i
const MAKER_ID = /^(?:zai|deepseek)-/

/** Whether a listed model is one Mistral resells. */
export function isThirdParty(m: MistralModel): boolean {
  const maker = m.shortDescription?.match(THIRD_PARTY)?.[1]
  const id = m.modelIds[0] ?? ''
  if (maker) {
    if (!THIRD_PARTY_MAKERS.some((k) => k.toLowerCase() === maker.toLowerCase())) {
      throw new Error(`${m.name}: labelled third-party from ${maker}, not in THIRD_PARTY_MAKERS`)
    }
    return true
  }
  if (m.tags?.includes('third-party')) {
    if (!MAKER_ID.test(id)) throw new Error(`${m.name}: tagged third-party from an unknown maker`)
    return true
  }
  if (MAKER_ID.test(id)) throw new Error(`${m.name}: a third-party maker's id, but not labelled`)
  return false
}

/** The API name a row is keyed by: the first model id. Null when the page prints none. */
export const apiName = (m: MistralModel): string | null => m.modelIds[0] ?? null

const FAMILIES: Record<string, string> = {
  generalist: 'Generalist models',
  ocr: 'OCR models',
  audio: 'Audio models',
  code: 'Code models',
  embedding: 'Embedding models',
  'moderation-safety': 'Moderation and safety models',
  'time-series': 'Time series models',
}

/** The page's heading for a model's family ("Generalist models"). */
export function familyHeading(m: MistralModel): string {
  const heading = FAMILIES[m.catalogGroup]
  if (!heading) throw new Error(`${m.name}: unrecognized family ${m.catalogGroup}`)
  return heading
}
