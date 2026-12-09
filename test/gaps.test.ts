// The rules behind `bun run gaps:check`: what counts as a gap label written by hand and a
// missing value coerced for display, what does not, and when the baseline fails the gate.
// Pure strings, no filesystem.

import { describe, expect, it } from 'vitest'

import { EMPTY } from '../layers/core/shared/utils/empty-states'
import {
  IGNORE,
  compare,
  countHits,
  findHits,
  scanScript,
  shrink,
  totalOf,
  type Baseline,
  type Rule,
} from '../scripts/lib/gaps'

const LABELS = Object.values(EMPTY)
// Built from EMPTY so this file states no label by hand either.
const label = EMPTY.noneFiled

const rules = (source: string, path = 'layers/x/app/utils/x.ts', display = true): Rule[] =>
  findHits(path, source, display, LABELS).map((hit) => hit.rule)
const sfc = (template: string, script = '') =>
  `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n${template}\n</template>\n`

describe('scanScript', () => {
  it('blanks comments and string contents and keeps every offset', () => {
    const source = "const a = 'x ?? 0' // b ?? 0\nconst c = d"
    const { code, literals } = scanScript(source)
    expect(code).toHaveLength(source.length)
    expect(code).toBe("const a = '      '          \nconst c = d")
    expect(literals).toEqual([{ text: 'x ?? 0', index: 10 }])
  })

  it('keeps the code inside a template literal’s substitution', () => {
    const { code, literals } = scanScript('const a = `${b ?? 0} of ${c}`')
    expect(code).toContain('${b ?? 0}')
    expect(literals.map((l) => l.text)).toEqual(['￼ of ￼'])
  })
})

describe('a missing value coerced for display', () => {
  it('flags a zero, an empty string and a dash standing in for null', () => {
    expect(rules('const n = row.count ?? 0')).toEqual(['zero-from-missing'])
    expect(rules('const n = row.count || 0')).toEqual(['zero-from-missing'])
    expect(rules("const s = row.note ?? ''")).toEqual(['blank-from-missing'])
    expect(rules("const s = row.note || ''")).toEqual(['blank-from-missing'])
    expect(rules("const s = row.tier ?? '—'")).toEqual(['dash-for-missing'])
    expect(rules("const s = v === null ? '—' : money(v)")).toEqual(['dash-for-missing'])
    expect(rules("const s = v === null ? 'n/a' : money(v)")).toEqual(['dash-for-missing'])
  })

  it('reads inside a template literal', () => {
    expect(rules('const s = `${g.providers[i] ?? 0} providers`')).toEqual(['zero-from-missing'])
  })

  it('leaves a real default, a comment and a longer string alone', () => {
    expect(rules('const n = row.count ?? 0.5')).toEqual([])
    expect(rules('const n = row.count ?? 10')).toEqual([])
    expect(rules('total ||= 0')).toEqual([])
    expect(rules('// was: row.count ?? 0')).toEqual([])
    expect(rules("const s = 'write x ?? 0 and it fails'")).toEqual([])
    expect(rules('const s = `${low}–${high}`')).toEqual([])
    expect(rules("const s = parts.join(' — ')")).toEqual([])
    expect(rules("const s = id.split('-')")).toEqual([])
  })

  it('lets a route param default to an empty string', () => {
    expect(rules("const id = String(route.params.id ?? '')")).toEqual([])
    expect(rules("const t = String(useRoute().query.t ?? '')")).toEqual([])
  })

  it('reads a Vue template’s expressions and its lone dashes, not its comments', () => {
    expect(rules(sfc("<td>{{ row.open ?? '—' }}</td>"), 'a.vue')).toEqual(['dash-for-missing'])
    expect(rules(sfc('<td>—</td>'), 'a.vue')).toEqual(['dash-for-missing'])
    expect(rules(sfc('<b :title="row.note ?? \'\'" />'), 'a.vue')).toEqual(['blank-from-missing'])
    expect(rules(sfc('<i :n="count ?? 0" />'), 'a.vue')).toEqual(['zero-from-missing'])
    expect(rules(sfc('<!-- never count ?? 0 -->\n<p>Read — then stop</p>'), 'a.vue')).toEqual([])
  })

  it('reports the line in the file, script or template', () => {
    const hits = findHits(
      'a.vue',
      sfc('<p>ok</p>\n<i :n="count ?? 0" />', 'const a = 1\nconst b = c ?? 0'),
      true,
      LABELS,
    )
    expect(hits.map((h) => [h.rule, h.line])).toEqual([
      ['zero-from-missing', 3],
      ['zero-from-missing', 8],
    ])
  })

  it('binds only on a display path', () => {
    expect(rules('const n = row.count ?? 0', 'layers/x/server/utils/x.ts', false)).toEqual([])
  })

  it('skips a line marked as an exception, on it or above it', () => {
    expect(rules(`// ${IGNORE}: a sort key\nconst k = row.filed ?? ''`)).toEqual([])
    expect(rules(`const k = row.filed ?? '' // ${IGNORE}: a sort key`)).toEqual([])
    expect(rules(`// ${IGNORE}: a sort key\n\nconst k = row.filed ?? ''`)).toEqual([
      'blank-from-missing',
    ])
  })
})

describe('a gap label written by hand', () => {
  it('flags the label in a string, a template literal and a template', () => {
    expect(rules(`const t = '${label}'`)).toEqual(['label-literal'])
    expect(rules(`const t = \`\${name}: ${label}\``)).toEqual(['label-literal'])
    expect(rules(sfc(`<p>shows “${label}” instead</p>`), 'a.vue')).toEqual(['label-literal'])
    expect(rules(sfc(`<TerminalGap inline title="${label}" />`), 'a.vue')).toEqual([
      'label-literal',
    ])
  })

  it('binds off the display path too', () => {
    expect(rules(`const t = '${label}'`, 'layers/x/server/utils/x.ts', false)).toEqual([
      'label-literal',
    ])
  })

  it('leaves a comment and a reference to EMPTY alone', () => {
    expect(rules(`// ${label} when no SEC filing reports it`)).toEqual([])
    expect(rules(sfc(`<!-- ${label} -->\n<p>{{ EMPTY.noneFiled }}</p>`), 'a.vue')).toEqual([])
    expect(rules('const t = EMPTY.noneFiled')).toEqual([])
  })

  it('knows every label, and only whole ones', () => {
    for (const each of LABELS) expect(rules(`const t = '${each}'`)).toEqual(['label-literal'])
    expect(rules(`const t = '${label.toLowerCase()}'`)).toEqual([])
  })
})

describe('the baseline', () => {
  const hit = (rule: Rule) => ({ rule, line: 1, excerpt: '' })
  const now: Baseline = countHits(
    new Map([
      ['a.vue', [hit('zero-from-missing'), hit('zero-from-missing')]],
      ['b.ts', [hit('dash-for-missing')]],
    ]),
  )

  it('counts per file and rule', () => {
    expect(now).toEqual({ 'a.vue': { 'zero-from-missing': 2 }, 'b.ts': { 'dash-for-missing': 1 } })
    expect(totalOf(now)).toBe(3)
    expect(totalOf(now, 'dash-for-missing')).toBe(1)
  })

  it('passes when today is exactly the baseline', () => {
    expect(compare(now, now)).toEqual({ added: [], stale: [] })
  })

  it('fails on a new violation, in a known file or a new one', () => {
    const { added } = compare(now, { 'a.vue': { 'zero-from-missing': 1 } })
    expect(added.map((d) => [d.file, d.rule, d.now, d.allowed])).toEqual([
      ['a.vue', 'zero-from-missing', 2, 1],
      ['b.ts', 'dash-for-missing', 1, 0],
    ])
  })

  it('fails on an entry higher than today, so a fix has to lower it', () => {
    const { stale } = compare(now, { ...now, 'gone.ts': { 'blank-from-missing': 1 } })
    expect(stale.map((d) => [d.file, d.rule])).toEqual([['gone.ts', 'blank-from-missing']])
  })

  it('fails every violation against the empty baseline the repo ships', () => {
    const { added, stale } = compare(now, {})
    expect(added.map((d) => [d.file, d.rule, d.allowed])).toEqual([
      ['a.vue', 'zero-from-missing', 0],
      ['b.ts', 'dash-for-missing', 0],
    ])
    expect(stale).toEqual([])
    expect(compare({}, {})).toEqual({ added: [], stale: [] })
    // --shrink cannot admit one: it only lowers a count the baseline already holds.
    expect(shrink(now, {})).toEqual({})
  })

  it('shrinks to today’s counts and never raises one', () => {
    const baseline: Baseline = {
      'a.vue': { 'zero-from-missing': 5 },
      'gone.ts': { 'blank-from-missing': 1 },
    }
    expect(shrink(now, baseline)).toEqual({ 'a.vue': { 'zero-from-missing': 2 } })
  })
})
