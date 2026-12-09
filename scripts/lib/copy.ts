// How `bun run copy:check` (scripts/check-copy.ts) finds copy in source and what it flags.
// Pure strings, no filesystem, so test/copy.test.ts drives every rule with ordinary cases.
//
// ── What counts as copy ─────────────────────────────────────────────────────
// Three things, each read by a scanner that knows where a tag, a string and a comment end
// and nothing else about Vue or TypeScript:
//
//   1. Template text. A run of text is one paragraph. It flows through inline tags (a,
//      NuxtLink, strong, span…) and stops at any other tag, and at an inline tag with a
//      v-if, v-else or v-for, since only one branch renders.
//   2. A static attribute that reads as a sentence (`lede="…"`, `note="…"`).
//   3. A string literal that reads as a sentence, in a script, a `:bound` attribute or a
//      `{{ }}`: the titles, notes, method entries and `useSeo()` strings.
//
// "Reads as a sentence" is `readsAsCopy`: it starts with a capital, a digit or an opening
// quote and has at least three words. That is what tells a note from a class list, a key
// or an enum value without knowing which prop or field a string is bound to.
//
// ── Why a scanner and not a parser ──────────────────────────────────────────
// Which string reaches a page is not decidable from one file: it takes the component
// graph, the auto-imports and the runtime data. A parser would know more about syntax and
// no more about that. So the gate reads less than a visitor does, on purpose. It misses a
// label under three words, a sentence that starts lowercase, a sentence split across a
// component or a `${}`, and anything the API sends. It never invents text that is not in
// the file. A false failure on someone's PR costs more than a missed long sentence.
//
// ── What is never flagged ───────────────────────────────────────────────────
// A quoted sentence (“…” or "…", `<blockquote>`, `<q>`) is a vendor's or a filing's, and
// `<code>` is a field name or a URL: each counts as one word and is not searched. So does
// a `{{ }}` or `${}`. A string a licence requires word for word is read from `license`,
// `citation` and `terms` in sources.yaml (`verbatimStrings`) and treated the same way. A
// line marked `copy-check-ignore` (on it or the line above) is skipped: for wording we do
// not own, not for a rule that is inconvenient.

import { endOfString, findClosing } from './brace-match'

/** Stands in for a binding, a quote or a code span: one word, never searched. */
export const SLOT = '￼'

export const RULES = {
  'em-dash': 'an em dash: use a period, a comma or parentheses',
  'avoid-word': 'a word from voice.md › Words to avoid: delete it or say the plain thing',
  'codebase-word': 'codebase vocabulary: say what the reader sees',
  semicolon: 'a semicolon: two sentences, or cut one',
  'not-reframe': '“X, not Y” more than once in this file: say what it is',
  'long-paragraph': 'a paragraph over 50 words',
  'long-sentence': 'a sentence over 30 words',
  'repeated-sentence': 'the same sentence written three or more times in this file',
} as const
export type Rule = keyof typeof RULES

export const MAX_PARAGRAPH_WORDS = 50
export const MAX_SENTENCE_WORDS = 30
/** A sentence shorter than this is a label, and labels repeat. */
const MIN_REPEAT_WORDS = 4
const MIN_COPY_WORDS = 3

// voice.md › Words to avoid. The entries that depend on the part of speech (signal as a
// vague noun, surface and land as verbs, exactly as emphasis) are left to a reader: the
// site has a Signals page and prints "exactly" in licence terms.
const AVOID = [
  'load-bearing',
  'honest',
  'honestly',
  'genuine',
  'genuinely',
  'deliberate',
  'deliberately',
  'precisely',
  'quietly',
  'simply',
  'crucially',
  'notably',
  'robust',
  'seamless',
  'first-class',
  'tripwire',
  'lens',
  'seam',
  'worth noting',
  'by design',
  'on purpose',
  'rather than',
]

// voice.md › What makes copy sound like AI › Codebase vocabulary.
const CODEBASE = [
  'ticks?',
  'payloads?',
  'snapshotted',
  'diffed',
  'change rows?',
  'whitelisted CIKs?',
  'tagged filers?',
  'axis',
  'axes',
]

const wordList = (words: string[]) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}-])(?:${words.join('|').replace(/ /g, '\\s+')})(?![\\p{L}\\p{N}-])`,
    'giu',
  )
const AVOID_RE = wordList(AVOID)
const CODEBASE_RE = wordList(CODEBASE)
const NOT_REFRAME_RE = /,\s+not\s/gi

export interface CopyUnit {
  /** One paragraph, whitespace collapsed. A blank line inside a string splits it. */
  text: string
  /** 1-based line the paragraph starts on. */
  line: number
}

export interface Hit {
  rule: Rule
  line: number
  excerpt: string
}

// ── Words and sentences ─────────────────────────────────────────────────────

const WORD = /[\p{L}\p{N}￼]/u

export function wordCount(text: string): number {
  return text.split(/\s+/).filter((token) => WORD.test(token)).length
}

/**
 * Splits after `.`, `!` or `?` (and any closing quote or bracket) when the next word
 * starts a sentence. An abbreviation ("U.S. Steel") splits early, which only makes a
 * sentence shorter.
 */
export function sentences(text: string): string[] {
  const out: string[] = []
  let start = 0
  for (const match of text.matchAll(/[.!?]+[”"’')\]]*\s+(?=[“"‘(\[]?[\p{Lu}\p{N}￼])/gu)) {
    const end = match.index + match[0].length
    out.push(text.slice(start, end).trim())
    start = end
  }
  const rest = text.slice(start).trim()
  if (rest) out.push(rest)
  return out
}

export function readsAsCopy(text: string): boolean {
  const trimmed = text.trim()
  return /^[“‘("']?[\p{Lu}\p{N}$]/u.test(trimmed) && wordCount(trimmed) >= MIN_COPY_WORDS
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim()

// ── Wording we do not own ───────────────────────────────────────────────────

/**
 * The strings a licence makes us print word for word, from sources.yaml: each `citation`
 * (cut at its `{placeholders}`) and each double-quoted span inside a `license`, `citation`
 * or `terms` value. Read by line, since the three keys are scalars or folded blocks.
 */
export function verbatimStrings(yaml: string): string[] {
  const lines = yaml.split('\n')
  const found = new Set<string>()
  const keep = (text: string) => {
    const clean = collapse(text)
    if (wordCount(clean) >= MIN_COPY_WORDS) found.add(clean)
  }
  for (let i = 0; i < lines.length; i++) {
    const field = /^(\s+)(license|citation|terms):\s*(.*)$/.exec(lines[i] ?? '')
    if (!field) continue
    const [, indent = '', key, inline = ''] = field
    let value = inline
    if (/^[>|][+-]?$/.test(inline.trim())) {
      const block: string[] = []
      for (let j = i + 1; j < lines.length; j++) {
        const line = lines[j] ?? ''
        if (line.trim() && line.length - line.trimStart().length <= indent.length) break
        block.push(line.trim())
      }
      value = block.join(' ')
    } else {
      const quoted = /^(['"])([\s\S]*)\1$/.exec(inline.trim())
      if (quoted) value = (quoted[2] ?? '').replace(/\\"/g, '"')
    }
    if (key === 'citation') {
      for (const part of value.split(/\{[^}]*\}/)) keep(part.replace(/^[\s.,;:]+/, ''))
    }
    for (const span of value.matchAll(/"([^"]+)"/g)) keep(span[1] ?? '')
  }
  return [...found].sort((a, b) => b.length - a.length)
}

/** Quotes and licence strings become one SLOT each, so they are counted as a word and never searched. */
export function mask(text: string, verbatim: readonly string[] = []): string {
  let out = text
  for (const phrase of verbatim) out = out.split(phrase).join(SLOT)
  return out.replace(/“[^”]*”/g, SLOT).replace(/"[^"]*"/g, SLOT)
}

// ── String literals ─────────────────────────────────────────────────────────

export interface Literal {
  text: string
  line: number
}

const lineCounter = (source: string) => {
  const starts = [0]
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1)
  return (index: number) => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if ((starts[mid] ?? 0) <= index) low = mid
      else high = mid - 1
    }
    return low + 1
  }
}

const ESCAPES: Record<string, string> = { n: '\n', t: ' ', r: '', '\n': '' }
const unescape = (raw: string) =>
  raw
    .replace(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})/g, (_, a: string, b: string) =>
      String.fromCodePoint(Number.parseInt(a ?? b, 16)),
    )
    .replace(/\\([\s\S])/g, (_, char: string) => ESCAPES[char] ?? char)

/** A `/` here starts a regular expression when the code before it cannot end a value. */
export const REGEX_AFTER = /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\breturn|\btypeof|\bcase)\s*$/

export function endOfRegex(source: string, start: number): number {
  let inClass = false
  for (let i = start + 1; i < source.length; i++) {
    const char = source[i]
    if (char === '\n') return -1
    if (char === '\\') i++
    else if (char === '[') inClass = true
    else if (char === ']') inClass = false
    else if (char === '/' && !inClass) return i
  }
  return -1
}

// A string that is logged, thrown or imported is not shown to a visitor.
const NOT_SHOWN = /(?:\bconsole\.\w+\(|\b\w*Error\(|\bimport\s*\(?|\bfrom|\brequire\()\s*$/

/**
 * Every string literal in a piece of TypeScript, comments skipped. A `${…}` becomes a SLOT
 * and the strings inside it are read too. `'a ' + 'b'` is one string. Source it cannot
 * read (an unclosed quote) is skipped, never guessed at.
 */
export function stringLiterals(source: string, firstLine = 1): Literal[] {
  const lineOf = lineCounter(source)
  const found: { text: string; line: number; start: number; end: number }[] = []
  const nested: Literal[] = []

  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    const next = source[i + 1]
    if (char === '/' && next === '/') {
      const newline = source.indexOf('\n', i)
      if (newline === -1) break
      i = newline
    } else if (char === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2)
      if (end === -1) break
      i = end + 1
    } else if (char === '/' && REGEX_AFTER.test(source.slice(Math.max(0, i - 12), i))) {
      const end = endOfRegex(source, i)
      if (end !== -1) i = end
    } else if (char === "'" || char === '"' || char === '`') {
      const end = endOfString(source, i)
      if (end === -1) continue
      let raw = source.slice(i + 1, end)
      if (char === '`') {
        let text = ''
        for (let j = 0; j < raw.length; j++) {
          if (raw[j] === '\\') text += raw[j] + (raw[++j] ?? '')
          else if (raw[j] === '$' && raw[j + 1] === '{') {
            const close = findClosing(raw, j + 1)
            if (close === -1) break
            nested.push(
              ...stringLiterals(raw.slice(j + 2, close), firstLine + lineOf(i + 1 + j) - 1),
            )
            text += SLOT
            j = close
          } else text += raw[j]
        }
        raw = text
      }
      if (!NOT_SHOWN.test(source.slice(Math.max(0, i - 24), i))) {
        found.push({ text: unescape(raw), line: firstLine + lineOf(i) - 1, start: i, end })
      }
      i = end
    }
  }

  const joined: Literal[] = []
  let lastEnd = -1
  for (const literal of found) {
    const previous = joined.at(-1)
    if (previous && /^\s*\+\s*$/.test(source.slice(lastEnd + 1, literal.start))) {
      previous.text += literal.text
    } else joined.push({ text: literal.text, line: literal.line })
    lastEnd = literal.end
  }
  return [...joined, ...nested]
}

/** The literals that read as copy, one unit per paragraph. */
export function scriptCopy(source: string, firstLine = 1): CopyUnit[] {
  return stringLiterals(source, firstLine)
    .flatMap(({ text, line }) =>
      text.split(/\n\s*\n/).map((part) => ({ text: collapse(part), line })),
    )
    .filter((unit) => readsAsCopy(unit.text))
}

// ── Vue templates ───────────────────────────────────────────────────────────

/** Text flows through these. Any other tag ends the paragraph. */
const INLINE = new Set([
  'a',
  'abbr',
  'b',
  'cite',
  'em',
  'i',
  'mark',
  'nuxtlink',
  'nuxt-link',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'ulink',
])
/** Not our words (a quote) or not words (code): one SLOT, contents skipped. */
const OPAQUE_INLINE = new Set(['code', 'kbd', 'q', 'samp', 'var'])
const OPAQUE_BLOCK = new Set(['blockquote', 'pre', 'script', 'style'])
/** Static attributes that hold markup, not words. */
const NOT_WORDS = new Set(['class', 'style', 'd', 'points', 'viewbox', 'transform'])
const BRANCHES = /^(?:v-if|v-else-if|v-else|v-for)$/

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  hellip: '…',
}
// An entity we do not know becomes a letter, so its `;` is never read as a semicolon.
const decodeEntities = (text: string) =>
  text.replace(/&(#?\w+);/g, (_, name: string) => ENTITIES[name] ?? 'x')

interface Attribute {
  name: string
  value: string | null
  /** Index of the value's first character in the template. */
  at: number
}

interface Tag {
  name: string
  closing: boolean
  selfClosing: boolean
  attributes: Attribute[]
  end: number
}

/** The tag starting at `start` (a `<`), or null when it never closes. */
function readTag(template: string, start: number): Tag | null {
  const head = /^<(\/?)([A-Za-z][\w.:-]*)/.exec(template.slice(start, start + 80))
  if (!head) return null
  const attributes: Attribute[] = []
  let i = start + head[0].length
  while (i < template.length) {
    const char = template[i] ?? ''
    if (/\s/.test(char)) i++
    else if (char === '>') {
      return {
        name: head[2] ?? '',
        closing: head[1] === '/',
        selfClosing: false,
        attributes,
        end: i,
      }
    } else if (char === '/' && template[i + 1] === '>') {
      return { name: head[2] ?? '', closing: false, selfClosing: true, attributes, end: i + 1 }
    } else {
      const name = /^[^\s=>]+/.exec(template.slice(i, i + 200))?.[0] ?? char
      i += name.length
      let value: string | null = null
      let at = i
      const assign = /^\s*=\s*/.exec(template.slice(i, i + 40))
      if (assign) {
        i += assign[0].length
        const quote = template[i]
        if (quote === '"' || quote === "'") {
          const close = template.indexOf(quote, i + 1)
          if (close === -1) return null
          at = i + 1
          value = template.slice(at, close)
          i = close + 1
        } else {
          at = i
          value = /^[^\s>]*/.exec(template.slice(i))?.[0] ?? ''
          i += value.length
        }
      }
      attributes.push({ name, value, at })
    }
  }
  return null
}

/**
 * The copy in a Vue template: text paragraphs, static attributes that read as copy, and
 * the copy-shaped strings inside `:bound` attributes and `{{ }}`.
 */
export function templateCopy(template: string, firstLine = 1): CopyUnit[] {
  const lineOf = lineCounter(template)
  const at = (index: number) => firstLine + lineOf(index) - 1
  const units: CopyUnit[] = []
  let flow = ''
  let flowStart = -1
  let opaque: string | null = null

  const flush = () => {
    const text = collapse(decodeEntities(flow))
    if (/\p{L}/u.test(text)) units.push({ text, line: at(flowStart) })
    flow = ''
    flowStart = -1
  }
  const strings = (expression: string, index: number) => {
    units.push(...scriptCopy(decodeEntities(expression), at(index)))
  }

  for (let i = 0; i < template.length; i++) {
    const char = template[i] ?? ''
    if (template.startsWith('<!--', i)) {
      const end = template.indexOf('-->', i + 4)
      if (end === -1) break
      i = end + 2
      continue
    }
    if (char === '<' && /[A-Za-z/]/.test(template[i + 1] ?? '')) {
      const tag = readTag(template, i)
      if (!tag) break
      const name = tag.name.toLowerCase()
      i = tag.end
      if (opaque) {
        if (tag.closing && name === opaque) opaque = null
        continue
      }
      const branches = tag.attributes.some((a) => BRANCHES.test(a.name))
      if (OPAQUE_INLINE.has(name) && !tag.closing && !branches) {
        if (flowStart === -1) flowStart = i
        flow += SLOT
        if (!tag.selfClosing) opaque = name
        continue
      }
      if (!INLINE.has(name) || branches) flush()
      if (OPAQUE_BLOCK.has(name) && !tag.closing && !tag.selfClosing) opaque = name
      for (const { name: attribute, value, at: valueAt } of tag.attributes) {
        if (value === null) continue
        if (attribute.startsWith(':') || attribute.startsWith('v-bind')) strings(value, valueAt)
        else if (/^[@#]|^v-/.test(attribute) || NOT_WORDS.has(attribute.toLowerCase())) continue
        else {
          const text = collapse(decodeEntities(value))
          if (readsAsCopy(text)) units.push({ text, line: at(valueAt) })
        }
      }
      continue
    }
    if (opaque) continue
    if (char === '{' && template[i + 1] === '{') {
      const end = template.indexOf('}}', i + 2)
      if (end === -1) break
      strings(template.slice(i + 2, end), i + 2)
      if (flowStart === -1) flowStart = i
      flow += SLOT
      i = end + 1
      continue
    }
    if (flowStart === -1 && !/\s/.test(char)) flowStart = i
    flow += char
  }
  flush()
  return units
}

/** The copy in a `.vue` file: its template and every script block. */
export function vueCopy(source: string): CopyUnit[] {
  const lineOf = lineCounter(source)
  const units: CopyUnit[] = []
  const open = /^<template\b[^>]*>/m.exec(source)
  const close = source.lastIndexOf('</template>')
  let outside = source
  if (open && close > open.index) {
    const start = open.index + open[0].length
    units.push(...templateCopy(source.slice(start, close), lineOf(start)))
    // Blanked, not cut, so a script after the template keeps its line numbers.
    outside =
      source.slice(0, start) +
      source.slice(start, close).replace(/[^\n]/g, ' ') +
      source.slice(close)
  }
  for (const script of outside.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    const start = script.index + script[0].indexOf('>') + 1
    units.push(...scriptCopy(script[1] ?? '', lineOf(start)))
  }
  return units
}

/** The copy in one source file, minus the lines marked `copy-check-ignore`. */
export function copyUnits(file: string, source: string): CopyUnit[] {
  const lines = source.split('\n')
  const ignored = (line: number) =>
    (lines[line - 1] ?? '').includes('copy-check-ignore') ||
    (lines[line - 2] ?? '').includes('copy-check-ignore')
  const units = file.endsWith('.vue') ? vueCopy(source) : scriptCopy(source)
  return units.filter((unit) => !ignored(unit.line)).sort((a, b) => a.line - b.line)
}

// ── The rules ───────────────────────────────────────────────────────────────

const clip = (text: string, max = 110) => (text.length > max ? `${text.slice(0, max)}…` : text)
const around = (text: string, index: number, length: number) => {
  const start = Math.max(0, index - 40)
  const end = Math.min(text.length, index + length + 40)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

/**
 * Every violation in one file's copy. `not-reframe` and `repeated-sentence` count across
 * the file. `skip` names the rules that do not apply to it.
 */
export function findHits(
  units: readonly CopyUnit[],
  verbatim: readonly string[] = [],
  skip: readonly Rule[] = [],
): Hit[] {
  const hits: Hit[] = []
  const reframes: Hit[] = []
  const seen = new Map<string, { lines: number[]; text: string }>()

  for (const { text, line } of units) {
    const masked = mask(text, verbatim)
    const pattern = (rule: Rule, regex: RegExp, into = hits) => {
      for (const match of masked.matchAll(regex)) {
        into.push({ rule, line, excerpt: around(masked, match.index, match[0].length) })
      }
    }
    pattern('em-dash', /—/g)
    pattern('avoid-word', AVOID_RE)
    pattern('codebase-word', CODEBASE_RE)
    pattern('semicolon', /;(?=\s)/g)
    pattern('not-reframe', NOT_REFRAME_RE, reframes)

    const words = wordCount(masked)
    if (words > MAX_PARAGRAPH_WORDS) {
      hits.push({ rule: 'long-paragraph', line, excerpt: `${words} words: ${clip(masked)}` })
    }
    for (const sentence of sentences(masked)) {
      const count = wordCount(sentence)
      if (count > MAX_SENTENCE_WORDS) {
        hits.push({ rule: 'long-sentence', line, excerpt: `${count} words: ${clip(sentence)}` })
      }
      if (count < MIN_REPEAT_WORDS) continue
      const key = sentence.toLowerCase().replace(/[.!?]+$/, '')
      const entry = seen.get(key) ?? { lines: [], text: sentence }
      entry.lines.push(line)
      seen.set(key, entry)
    }
  }

  // The first reframe is the one the page is allowed.
  hits.push(...reframes.slice(1))
  for (const { lines, text } of seen.values()) {
    if (lines.length < 3) continue
    hits.push({
      rule: 'repeated-sentence',
      line: lines[2] ?? 0,
      excerpt: `${lines.length} times (lines ${lines.join(', ')}): ${clip(text, 80)}`,
    })
  }
  return hits
    .filter((hit) => !skip.includes(hit.rule))
    .map((hit) => ({ ...hit, excerpt: hit.excerpt.replaceAll(SLOT, '{…}') }))
    .sort((a, b) => a.line - b.line)
}

// ── The baseline ────────────────────────────────────────────────────────────

/** file → rule → how many violations it is allowed. */
export type Baseline = Record<string, Partial<Record<Rule, number>>>

export function countHits(hitsByFile: ReadonlyMap<string, readonly Hit[]>): Baseline {
  const counts: Baseline = {}
  for (const file of [...hitsByFile.keys()].sort()) {
    const byRule: Partial<Record<Rule, number>> = {}
    for (const rule of Object.keys(RULES) as Rule[]) {
      const count = (hitsByFile.get(file) ?? []).filter((hit) => hit.rule === rule).length
      if (count) byRule[rule] = count
    }
    if (Object.keys(byRule).length) counts[file] = byRule
  }
  return counts
}

export interface Drift {
  file: string
  rule: Rule
  now: number
  allowed: number
}

/** `added`: more violations than the baseline allows. `stale`: fewer, so the baseline must shrink. */
export function compare(now: Baseline, baseline: Baseline): { added: Drift[]; stale: Drift[] } {
  const added: Drift[] = []
  const stale: Drift[] = []
  for (const file of [...new Set([...Object.keys(now), ...Object.keys(baseline)])].sort()) {
    for (const rule of Object.keys(RULES) as Rule[]) {
      const drift = {
        file,
        rule,
        now: now[file]?.[rule] ?? 0,
        allowed: baseline[file]?.[rule] ?? 0,
      }
      if (drift.now > drift.allowed) added.push(drift)
      else if (drift.now < drift.allowed) stale.push(drift)
    }
  }
  return { added, stale }
}

/** The baseline lowered to today's counts wherever today's is lower. It never rises. */
export function shrink(now: Baseline, baseline: Baseline): Baseline {
  const out: Baseline = {}
  for (const file of Object.keys(baseline).sort()) {
    const byRule: Partial<Record<Rule, number>> = {}
    for (const rule of Object.keys(RULES) as Rule[]) {
      const count = Math.min(now[file]?.[rule] ?? 0, baseline[file]?.[rule] ?? 0)
      if (count) byRule[rule] = count
    }
    if (Object.keys(byRule).length) out[file] = byRule
  }
  return out
}
