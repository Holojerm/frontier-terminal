import { apiName, mistralModels, type MistralModel } from '../parsers/pricing/mistral-catalog'

// The descriptions a class-map page prints on each model's own card, for providers whose
// stored model rows do not carry them. Anthropic's, OpenAI's, xAI's and Moonshot's models pages
// parse into catalog rows whose notes ARE the description, so the gate in class-map.ts reads
// those. Mistral's rows carry the model's name and status, not its description. Google's and
// Alibaba's models pages are polled only for class-map sentences
// (lanes.ts), and their catalog rows come from pricing pages whose notes are tier text: without
// this, a re-mapping onto a Google or Alibaba card sentence could never pass, though the seed
// rests on such sentences.
//
// A description belongs to a card only when the card says which model it is: Google's by its
// `*Model code*` line or its `/docs/models/<slug>` link (in either rendering, Markdoc card tags or
// Markdown card lines), Alibaba's by its `/detail/<slug>` link
// or a doc link matching its title. A card that names no model adds nothing. The text is
// returned as printed, so the gate keeps the verbatim rule basisOnPage applies.
//
// The map also works the other way: a card's description is about that card's model, whatever
// else it mentions. Argon's card compares itself to Carbon ("…lower token spend per turn
// compared to Gemini 4 Carbon…"), which the naming rule read as naming Carbon, so the gate
// accepted it for Carbon's flagship cell (cardOwners). The drift check (recommendations.ts)
// reads cards the same way: a sentence that moved to another model's card has left the mapped
// model's.

/** Typographic single and double quotes → their ASCII forms. */
export function foldQuotes(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
}

/**
 * slug -> the descriptions printed on that model's cards. `lines` holds, per slug, the whole
 * `Name — description` line of a Markdown card, links flattened: a basis may quote the card
 * name with its description, and once the name stopped naming the slug ("Gemini Carbon" for
 * gemini-4-carbon, 2026-12-19) that line could only pass as the card's own (issue #1123).
 */
export class CardDescriptions extends Map<string, Set<string>> {
  readonly lines = new Map<string, Set<string>>()
}

type CardReader = (text: string) => CardDescriptions

function put(out: Map<string, Set<string>>, slug: string, text: string): void {
  const trimmed = text.trim()
  if (!slug || !trimmed) return
  const set = out.get(slug) ?? new Set<string>()
  set.add(trimmed)
  out.set(slug, set)
}

function add(out: CardDescriptions, slug: string, description: string, line?: string): void {
  if (!description.trim()) return
  put(out, slug, description)
  if (line) put(out.lines, slug, line)
}

/** A Markdoc tag's `name="value"` attributes, `\"` escapes undone. */
function markdocAttributes(tag: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const [, name, value] of tag.matchAll(/([A-Za-z][\w-]*)="((?:[^"\\]|\\.)*)"/g)) {
    out.set(name!, value!.replace(/\\(.)/g, '$1'))
  }
  return out
}

const MD_SLUG = /\/docs\/models\/([A-Za-z0-9._-]+)/
// The slug bold (`**gemini-4-carbon**`, to 2026-12-18) or code-formatted (`` `gemini-4-carbon` ``,
// from 2026-12-19), never bare text.
const MODEL_CODE = /\*Model code\*\s*(?:\*\*`?([A-Za-z0-9._-]+)`?\*\*|`([A-Za-z0-9._-]+)`)/
const modelCode = (body: string) => {
  const match = body.match(MODEL_CODE)
  return match ? (match[1] ?? match[2]!) : undefined
}

/**
 * Google's models.md as Markdoc (2026-11-03 to 2026-12-15): a `{% card description="…" %}`
 * tag per model. A self-closing card names its model by `href`; a block card (the
 * generation's headline model) by the `*Model code* **slug**` line or the models link in its
 * body.
 */
function googleMarkdocCards(text: string, out: CardDescriptions): void {
  const tag = /\{%\s*card\s((?:"(?:[^"\\]|\\.)*"|[^"%])*?)(\/)?%\}/g
  for (const match of text.matchAll(tag)) {
    const attrs = markdocAttributes(match[1]!)
    const description = attrs.get('description')
    if (!description) continue
    let slug = attrs.get('href')?.match(MD_SLUG)?.[1]
    if (!slug && !match[2]) {
      const start = match.index! + match[0].length
      const end = text.indexOf('{% /card %}', start)
      const body = text.slice(start, end === -1 ? undefined : end)
      slug = modelCode(body) ?? body.match(MD_SLUG)?.[1]
    }
    if (slug) add(out, slug, description)
  }
}

// `[Gemini 3.5 Flash-Lite](/docs/models/gemini-3.5-flash-lite) — Stable — Our fastest, …`:
// the link names the model; the status between the dashes is not the description.
const LINK_CARD = /^\[[^\]\n]+\]\(([^)\s]+)\) — (?:[A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*)* — )?(.+)$/
// `Gemini 4 Carbon — Our strongest reasoning model, …`, a paragraph of its own, then the
// card's bullets. The name is plain text, so the card is named by its body.
const BLOCK_CARD = /^([A-Z][^—[\]\n]{0,79}) — (.+)$/
const HEADING = /^#{1,6} /
const MD_LINK = /\[([^\]]+)\]\([^)]*\)/g

/**
 * Google's models.md as Markdown (from 2026-12-15): a card is one line, `Name — description`.
 * A linked name is the self-closing card, named by its `/docs/models/<slug>` link; a plain
 * name is a headline card, named only by the `*Model code*` bullet in its body (which
 * runs to the next card or heading). A card line must be a paragraph of one line, so a
 * sentence in running text with a dash in it is not one, and a plain-name line with no Model
 * code under it adds nothing.
 */
function googleMarkdownCards(text: string, out: CardDescriptions): void {
  const lines = text.split('\n')
  const starts: { at: number; slug: string | null; description: string; line: string }[] = []
  lines.forEach((line, i) => {
    const alone = (i === 0 || lines[i - 1]!.trim() === '') && (lines[i + 1] ?? '').trim() === ''
    if (!alone) return
    const linked = line.match(LINK_CARD)
    if (linked) {
      const slug = linked[1]!.match(MD_SLUG)?.[1] ?? null
      starts.push({ at: i, slug, description: linked[2]!, line })
      return
    }
    const block = line.match(BLOCK_CARD)
    if (block) starts.push({ at: i, slug: null, description: block[2]!, line })
  })
  starts.forEach((card, n) => {
    let slug = card.slug
    if (slug === null) {
      const next = starts[n + 1]?.at ?? lines.length
      const heading = lines.findIndex((l, i) => i > card.at && HEADING.test(l))
      const end = heading === -1 ? next : Math.min(next, heading)
      const body = lines.slice(card.at + 1, end).join('\n')
      slug = modelCode(body) ?? null
    }
    if (slug) {
      add(out, slug, card.description.replace(MD_LINK, '$1'), card.line.replace(MD_LINK, '$1'))
    }
  })
}

/** Google's models.md, in either rendering: Markdoc card tags, or Markdown card lines. */
const googleCards: CardReader = (text) => {
  const out = new CardDescriptions()
  if (text.includes('{% card')) googleMarkdocCards(text, out)
  else googleMarkdownCards(text, out)
  return out
}

/**
 * Alibaba's model list: an `<a class="adoc-help-center-card">` per model, linking to its
 * console `/detail/<slug>` page, with the description as the body's one paragraph. A newer card
 * (qwen4-max) links to its doc page, `/help/en/model-studio/<slug>`, instead; that link names
 * the model only when its last segment is the card's own title, since the same path holds docs
 * that are not models.
 */
const alibabaCards: CardReader = (html) => {
  const out = new CardDescriptions()
  const card = /<a\s[^>]*class="adoc-help-center-card"[^>]*>([\s\S]*?)<\/a>/g
  for (const match of html.matchAll(card)) {
    const title = match[1]!.match(/adoc-help-center-card-title"[^>]*>([^<]*)<\/strong>/)?.[1]
    const doc = match[0].match(/href="\/help\/en\/model-studio\/([^"/?#]+)"/)?.[1]
    const slug =
      match[0].match(/href="[^"]*\/detail\/([^"/?#]+)"/)?.[1] ??
      (doc && doc === title?.trim() ? doc : undefined)
    const body = match[1]!.match(/adoc-help-center-card-body"[^>]*>\s*<p>([^<]*)<\/p>/)?.[1]
    if (slug && body) add(out, slug, body)
  }
  return out
}

/**
 * Mistral's models page: each model record carries its card's summary beside its API name. A page
 * with no records has no cards here; the catalog parser is what fails on it.
 */
const mistralCards: CardReader = (html) => {
  const out = new CardDescriptions()
  let models: MistralModel[]
  try {
    models = mistralModels(html)
  } catch {
    return out
  }
  for (const m of models) {
    const slug = apiName(m)
    if (slug && m.shortDescription) add(out, slug, m.shortDescription)
  }
  return out
}

const READERS: Readonly<Record<string, CardReader>> = {
  'google-models-md': googleCards,
  'alibaba-models-html': alibabaCards,
  'mistral-models-md': mistralCards,
}

/** The card descriptions on a class-map page; empty for a source with no reader. */
export function cardDescriptions(sourceId: string, text: string): CardDescriptions {
  return READERS[sourceId]?.(text) ?? new CardDescriptions()
}

/** The models whose own card prints this sentence, alone or as its whole card line, quote
 * typography aside. */
export function cardOwners(cards: CardDescriptions, basis: string): string[] {
  const wanted = foldQuotes(basis.trim())
  const prints = (texts: Set<string> | undefined) =>
    [...(texts ?? [])].some((d) => foldQuotes(d) === wanted)
  return [...cards.keys()].filter(
    (slug) => prints(cards.get(slug)) || prints(cards.lines.get(slug)),
  )
}
