// What `bun run gaps:check` looks for (scripts/check-gaps.ts), kept apart from the file
// walk so test/gaps.test.ts can hold each detector to an example. Pure strings: vitest
// runs in workerd, which cannot load the TypeScript compiler.
//
// DESIGN.md › Empty states and gaps: a figure is a value or one of four stated gaps. Two
// things break that without failing a type: a gap label typed out again somewhere (a second
// wording waiting to drift), and a missing value turned into something printable on its way
// to the page (`?? 0`, `|| ''`, a lone dash). A script is scanned with its comments and
// string contents blanked, so neither can match an operator rule, and its strings are read
// apart for the label and dash rules. A template is read as text with its comments blanked:
// its expressions hold no comments of their own.

import { endOfString, findClosing } from './brace-match'
import { REGEX_AFTER, SLOT, endOfRegex } from './copy'

export const RULES = {
  'label-literal':
    'write the label as EMPTY.<kind> (layers/core/shared/utils/empty-states.ts), so it is worded in one place',
  'zero-from-missing':
    'a missing value is not 0: keep the null and state the gap (Measured, TerminalMeasured)',
  'blank-from-missing':
    'a missing value is not an empty string: keep the null and state the gap, or leave the line out',
  'dash-for-missing':
    'a dash is not a reading: state which gap applies (absent(kind, reason)), or leave the cell out',
} as const

export type Rule = keyof typeof RULES

/** The rules that only bind where a value is on its way to a page. */
export const DISPLAY_RULES: readonly Rule[] = [
  'zero-from-missing',
  'blank-from-missing',
  'dash-for-missing',
]

export interface Hit {
  rule: Rule
  line: number
  excerpt: string
}

/** A match on this line, or the one above it, is a stated exception. Say why beside it. */
export const IGNORE = 'gap-check-ignore'

/** The gap labels as one pattern. They are passed in (EMPTY's values), never spelled here. */
export const labelPattern = (labels: readonly string[]) =>
  new RegExp(`\\b(?:${labels.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`)
/** What a missing value gets printed as: an em or en dash, or "n/a", alone. A hyphen is punctuation, and so is a dash with spaces around it (a separator). */
const DASH_RE = /^(?:—|–|n\/a)$/i
/** A route's param or query is a string the URL may omit, not a figure. */
const ROUTE_RE = /\b(?:route|useRoute\(\))\.(?:params|query)\b/

const clip = (text: string) => {
  const one = text.trim().replace(/\s+/g, ' ')
  return one.length > 100 ? `${one.slice(0, 99)}…` : one
}

const blank = (text: string) => text.replace(/[^\n]/g, ' ')

const lineCounter = (source: string) => {
  const starts = [0]
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1)
  return (index: number) => {
    let line = 0
    while (line + 1 < starts.length && (starts[line + 1] ?? 0) <= index) line++
    return line
  }
}

export interface Scanned {
  /** The source at the same offsets, comments and string contents blanked. A `${…}` is code and stays. */
  code: string
  /** Each string literal's text (a `${…}` in it reads as SLOT) and where its quote opens. */
  literals: { text: string; index: number }[]
}

/** A piece of TypeScript split into its code and its strings. Unclosed quotes are left as code. */
export function scanScript(source: string): Scanned {
  const literals: Scanned['literals'] = []
  const walk = (from: number, to: number): string => {
    let out = ''
    for (let i = from; i < to; i++) {
      const char = source[i]!
      const next = source[i + 1]
      if (char === '/' && (next === '/' || next === '*')) {
        const found = next === '/' ? source.indexOf('\n', i) : source.indexOf('*/', i + 2)
        const end = found === -1 ? to : Math.min(to, next === '/' ? found : found + 2)
        out += blank(source.slice(i, end))
        i = end - 1
      } else if (char === '/' && REGEX_AFTER.test(source.slice(Math.max(from, i - 12), i))) {
        const end = endOfRegex(source, i)
        if (end === -1 || end >= to) out += char
        else {
          out += `/${blank(source.slice(i + 1, end))}/`
          i = end
        }
      } else if (char === "'" || char === '"' || char === '`') {
        const end = endOfString(source, i)
        if (end === -1 || end >= to) {
          out += char
          continue
        }
        let text = ''
        out += char
        for (let j = i + 1; j < end; j++) {
          const close =
            char === '`' && source[j] === '$' && source[j + 1] === '{'
              ? findClosing(source, j + 1)
              : -1
          if (close !== -1 && close < end) {
            out += `\${${walk(j + 2, close)}}`
            text += SLOT
            j = close
          } else if (source[j] === '\\') {
            text += source[j + 1] ?? ''
            out += blank(source.slice(j, j + 2))
            j++
          } else {
            text += source[j]
            out += blank(source[j]!)
          }
        }
        out += char
        literals.push({ text, index: i })
        i = end
      } else out += char
    }
    return out
  }
  return { code: walk(0, source.length), literals }
}

const SCRIPT_PATTERNS: readonly { rule: Rule; pattern: RegExp }[] = [
  { rule: 'zero-from-missing', pattern: /(?:\?\?|\|\|)\s*0(?![\w.])/g },
  // Any other string is blanked to spaces between its quotes, so only an empty one matches.
  { rule: 'blank-from-missing', pattern: /(?:\?\?|\|\|)\s*(?:''|""|``)/g },
]

/** Hits in a script: `source` is TypeScript, `firstLine` the line it starts on in its file. */
export function scriptHits(source: string, labels: RegExp, firstLine = 1): Hit[] {
  const { code, literals } = scanScript(source)
  const lineOf = lineCounter(source)
  const lines = source.split('\n')
  const hits: Hit[] = []
  const add = (rule: Rule, index: number) => {
    const line = lineOf(index)
    hits.push({ rule, line: line + firstLine, excerpt: clip(lines[line] ?? '') })
  }
  for (const { rule, pattern } of SCRIPT_PATTERNS) {
    for (const match of code.matchAll(pattern)) {
      const line = lines[lineOf(match.index)] ?? ''
      if (rule === 'blank-from-missing' && ROUTE_RE.test(line)) continue
      add(rule, match.index)
    }
  }
  for (const literal of literals) {
    if (labels.test(literal.text)) add('label-literal', literal.index)
    if (DASH_RE.test(literal.text)) add('dash-for-missing', literal.index)
  }
  return hits
}

const TEMPLATE_PATTERNS: readonly { rule: Rule; pattern: RegExp }[] = [
  { rule: 'zero-from-missing', pattern: /(?:\?\?|\|\|)\s*0(?![\w.])/g },
  { rule: 'blank-from-missing', pattern: /(?:\?\?|\|\|)\s*(?:''|``)/g },
  // A quoted dash in an expression, or a dash alone between two tags.
  { rule: 'dash-for-missing', pattern: /(['`])(?:—|–|n\/a)\1|>\s*(?:—|–)\s*</gi },
]

/** Hits in a Vue template: `source` is its content, `firstLine` the line it starts on. */
export function templateHits(source: string, labels: RegExp, firstLine = 1): Hit[] {
  // Blanked, not cut, so every offset still maps to its line.
  const text = source.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '))
  const lines = source.split('\n')
  const hits: Hit[] = []
  const patterns = [
    { rule: 'label-literal' as const, pattern: new RegExp(labels.source, 'g') },
    ...TEMPLATE_PATTERNS,
  ]
  for (const { rule, pattern } of patterns) {
    for (const match of text.matchAll(pattern)) {
      const line = text.slice(0, match.index).split('\n').length - 1
      if (rule === 'blank-from-missing' && ROUTE_RE.test(lines[line] ?? '')) continue
      hits.push({ rule, line: line + firstLine, excerpt: clip(lines[line] ?? '') })
    }
  }
  return hits
}

/**
 * Every hit in one file, minus the ignored ones. `display` is whether the file is on a
 * display path (check-gaps.ts › DISPLAY_DIRS): off it only the label rule binds. `labels`
 * is EMPTY's values.
 */
export function findHits(
  path: string,
  source: string,
  display: boolean,
  labels: readonly string[],
): Hit[] {
  const label = labelPattern(labels)
  let hits: Hit[]
  if (path.endsWith('.vue')) {
    const lineOf = lineCounter(source)
    hits = []
    // The outermost template: a nested `<template #slot>` closes before the last tag does.
    const open = /^<template\b[^>]*>/m.exec(source)
    const close = source.lastIndexOf('</template>')
    let outside = source
    if (open && close > open.index) {
      const start = open.index + open[0].length
      hits.push(...templateHits(source.slice(start, close), label, lineOf(start) + 1))
      // Blanked, not cut, so a script after the template keeps its offsets.
      outside = source.slice(0, start) + blank(source.slice(start, close)) + source.slice(close)
    }
    for (const script of outside.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
      const start = script.index + script[0].indexOf('>') + 1
      hits.push(...scriptHits(script[1] ?? '', label, lineOf(start) + 1))
    }
  } else {
    hits = scriptHits(source, label)
  }
  const lines = source.split('\n')
  const ignored = (line: number) =>
    (lines[line - 1] ?? '').includes(IGNORE) || (lines[line - 2] ?? '').includes(IGNORE)
  return hits
    .filter((h) => (display || !DISPLAY_RULES.includes(h.rule)) && !ignored(h.line))
    .sort((a, b) => a.line - b.line)
}

// ── The baseline: today's violations per file and rule. It may only shrink. ──────────────

export type Baseline = Record<string, Partial<Record<Rule, number>>>

const RULE_NAMES = Object.keys(RULES) as Rule[]

export function countHits(hitsByFile: ReadonlyMap<string, readonly Hit[]>): Baseline {
  const counts: Baseline = {}
  for (const file of [...hitsByFile.keys()].sort()) {
    const byRule: Partial<Record<Rule, number>> = {}
    for (const rule of RULE_NAMES) {
      const n = (hitsByFile.get(file) ?? []).filter((hit) => hit.rule === rule).length
      if (n) byRule[rule] = n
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
    for (const rule of RULE_NAMES) {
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
    for (const rule of RULE_NAMES) {
      const n = Math.min(now[file]?.[rule] ?? 0, baseline[file]?.[rule] ?? 0)
      if (n) byRule[rule] = n
    }
    if (Object.keys(byRule).length) out[file] = byRule
  }
  return out
}

export const totalOf = (baseline: Baseline, rule?: Rule): number =>
  Object.values(baseline).reduce(
    (sum, byRule) =>
      sum + RULE_NAMES.reduce((n, r) => n + (rule && r !== rule ? 0 : (byRule[r] ?? 0)), 0),
    0,
  )
