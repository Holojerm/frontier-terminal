// The rules behind `bun run copy:check`: how copy is read out of a Vue file or a script,
// what each rule flags, what is exempt, and when the baseline fails the gate. Pure
// strings, no filesystem.

import { describe, expect, it } from 'vitest'

import {
  SLOT,
  compare,
  copyUnits,
  countHits,
  findHits,
  mask,
  readsAsCopy,
  scriptCopy,
  sentences,
  shrink,
  stringLiterals,
  templateCopy,
  verbatimStrings,
  vueCopy,
  wordCount,
  type CopyUnit,
  type Rule,
} from '../scripts/lib/copy'

const words = (count: number) => Array.from({ length: count }, (_, i) => `w${i}`).join(' ')
const texts = (units: CopyUnit[]) => units.map((unit) => unit.text)
const rulesOf = (text: string, verbatim: string[] = []): Rule[] =>
  findHits([{ text, line: 1 }], verbatim).map((hit) => hit.rule)

describe('words and sentences', () => {
  it('counts a binding as one word and punctuation as none', () => {
    expect(wordCount('$ per million tokens')).toBe(3)
    expect(wordCount(`Read ${SLOT} times · today`)).toBe(4)
  })

  it('splits where the next word starts a sentence', () => {
    expect(sentences('We check EDGAR. You can download it. Then stop')).toEqual([
      'We check EDGAR.',
      'You can download it.',
      'Then stop',
    ])
    expect(sentences('It moved 3.5 points to openrouter.ai today.')).toHaveLength(1)
    expect(sentences('He said “stop.” Then he left.')).toHaveLength(2)
  })

  it('tells a sentence from a key, a class list or an enum value', () => {
    expect(readsAsCopy('Try reloading in a minute.')).toBe(true)
    expect(readsAsCopy('“Not mapped” means no flagship')).toBe(true)
    expect(readsAsCopy('30 days of incidents')).toBe(true)
    expect(readsAsCopy('text-sm text-muted underline')).toBe(false)
    expect(readsAsCopy('axis')).toBe(false)
    expect(readsAsCopy('Tagged filer')).toBe(false)
    expect(readsAsCopy('/api/prices?lab=openai')).toBe(false)
  })
})

describe('string literals', () => {
  it('reads all three quotes and skips comments', () => {
    const source = [
      "const a = 'One plain string here'",
      '// const b = "A commented string here"',
      '/* `Another commented string here` */',
      'const c = "Two plain strings here"',
      'const d = `Three plain strings here`',
    ].join('\n')
    expect(stringLiterals(source)).toEqual([
      { text: 'One plain string here', line: 1 },
      { text: 'Two plain strings here', line: 4 },
      { text: 'Three plain strings here', line: 5 },
    ])
  })

  it('turns an interpolation into one slot and reads the strings inside it', () => {
    const found = stringLiterals("const a = `Read ${n} of ${ok ? 'All of them here' : x} today`")
    expect(found[0]?.text).toBe(`Read ${SLOT} of ${SLOT} today`)
    expect(found[1]?.text).toBe('All of them here')
  })

  it('joins a concatenation and unescapes', () => {
    const found = stringLiterals("const a =\n  'It isn\\'t ' +\n  'two strings\\u2014one'")
    expect(found).toEqual([{ text: 'It isn’t two strings—one'.replace('’', "'"), line: 2 }])
  })

  it('is not fooled by a quote inside a regular expression', () => {
    const found = stringLiterals("const a = x.replace(/'/g, '’')\nconst b = 'Still read after it'")
    expect(found.map((f) => f.text)).toEqual(['’', 'Still read after it'])
  })

  it('leaves out what is logged, thrown or imported', () => {
    const source = [
      "import { x } from 'Some Module Name'",
      "console.warn('The poll failed again')",
      "throw new Error('The poll failed again')",
      "const shown = 'The poll failed again'",
    ].join('\n')
    expect(texts(scriptCopy(source))).toEqual(['The poll failed again'])
    expect(scriptCopy(source)[0]?.line).toBe(4)
  })

  it('splits a string into paragraphs at a blank line', () => {
    expect(
      texts(scriptCopy('const a = `First paragraph of it.\n\nSecond paragraph of it.`')),
    ).toEqual(['First paragraph of it.', 'Second paragraph of it.'])
  })
})

describe('templates', () => {
  it('reads a paragraph through inline tags and stops at any other tag', () => {
    const template = `
      <p class="text-sm">
        The makers are in
        <NuxtLink to="/dependencies" class="underline">Who’s tied to whom</NuxtLink
        >, with <strong>every</strong> other company.
      </p>
      <UBadge>New</UBadge>
      <div>First block<UIcon name="x" />Second block</div>`
    expect(texts(templateCopy(template))).toEqual([
      'The makers are in Who’s tied to whom, with every other company.',
      'New',
      'First block',
      'Second block',
    ])
  })

  it('gives each paragraph the line it starts on', () => {
    const units = templateCopy('<div>\n  <p>\n    Line three starts it\n  </p>\n</div>', 10)
    expect(units).toEqual([{ text: 'Line three starts it', line: 12 }])
  })

  it('keeps the branches of a v-if apart', () => {
    const template = '<p>We read it <span v-if="a">every hour</span><span v-else>daily</span></p>'
    expect(texts(templateCopy(template))).toEqual(['We read it', 'every hour', 'daily'])
  })

  it('counts a binding, a code span and a quote as one slot each', () => {
    const template =
      '<p>Read {{ n > 1 ? many : one }} times from <code>/api/prices; x</code>. <q>A vendor — said</q></p>'
    expect(texts(templateCopy(template))).toEqual([`Read ${SLOT} times from ${SLOT}. ${SLOT}`])
  })

  it('skips comments, blockquotes and markup attributes', () => {
    const template = `
      <!-- A comment — never copy -->
      <blockquote>A filing’s own sentence — kept as filed.</blockquote>
      <svg class="A Class List Here" viewBox="0 0 10 10"><path d="M 0 0 L 10 10" /></svg>`
    expect(templateCopy(template)).toEqual([])
  })

  it('reads a static attribute that is a sentence, and the strings in a bound one', () => {
    const template = `
      <TerminalPanel
        id="prints"
        title="Hardware prints"
        note="Monthly revenue of the foundry, as first printed."
        :more="{ label: 'Where each figure comes from', to: '/data#method' }"
        :class="ok ? 'Text Sm Muted' : ''"
        @click="track('Clicked The Panel')"
        v-if="kind === 'Some Kind Here'"
      />`
    expect(texts(templateCopy(template))).toEqual([
      'Monthly revenue of the foundry, as first printed.',
      'Where each figure comes from',
      'Text Sm Muted',
    ])
  })

  it('reads the strings inside a {{ }} and decodes entities', () => {
    const template =
      "<p>{{ ok ? 'All of them loaded' : 'None of them loaded' }} &mdash; today&nbsp;&amp; now</p>"
    expect(texts(templateCopy(template))).toEqual([
      'All of them loaded',
      'None of them loaded',
      `${SLOT} — today & now`,
    ])
  })
})

describe('a .vue file', () => {
  const source = [
    '<script setup lang="ts">',
    'useSeo({',
    "  title: 'Chips and servers today',",
    '})',
    '</script>',
    '',
    '<template>',
    '  <div>',
    '    <template v-if="ok">',
    '      <p>Shown when it loads</p>',
    '    </template>',
    '    <!-- copy-check-ignore: the licence’s own sentence -->',
    '    <p>Result not verified by anyone at all</p>',
    '  </div>',
    '</template>',
  ].join('\n')

  it('reads the script and the whole outer template, with file line numbers', () => {
    expect(vueCopy(source)).toEqual([
      { text: 'Shown when it loads', line: 10 },
      { text: 'Result not verified by anyone at all', line: 13 },
      { text: 'Chips and servers today', line: 3 },
    ])
  })

  it('drops a line marked copy-check-ignore', () => {
    expect(texts(copyUnits('a.vue', source))).toEqual([
      'Chips and servers today',
      'Shown when it loads',
    ])
  })

  it('reads a .ts file as script', () => {
    expect(texts(copyUnits('a.ts', "export const NOTE = 'One note for it'"))).toEqual([
      'One note for it',
    ])
  })
})

describe('the rules', () => {
  it('flags an em dash, a word to avoid, codebase vocabulary and a semicolon', () => {
    expect(rulesOf('Six labs — on seven pages')).toEqual(['em-dash'])
    expect(rulesOf('The overlap is by design, honestly')).toEqual(['avoid-word', 'avoid-word'])
    expect(rulesOf('Keyed by the newest tick of each axis')).toEqual([
      'codebase-word',
      'codebase-word',
    ])
    expect(rulesOf('Pages show the state; an alert is a claim')).toEqual(['semicolon'])
  })

  it('matches whole words only, and leaves the words that depend on the part of speech', () => {
    expect(rulesOf('Each ticker has honesty, lenses and a diffed-out seamstress')).toEqual([])
    expect(rulesOf('The Signals page lists exactly what we land on the surface')).toEqual([])
    expect(rulesOf('Rather   than wait')).toEqual(['avoid-word'])
  })

  it('allows one “X, not Y” per file', () => {
    const hits = findHits([
      { text: 'OpenRouter share, not market share', line: 3 },
      { text: 'A claim, not data, and a proxy, not a price', line: 9 },
    ])
    expect(hits.map((hit) => [hit.rule, hit.line])).toEqual([
      ['not-reframe', 9],
      ['not-reframe', 9],
    ])
    expect(rulesOf('It is not a forecast')).toEqual([])
  })

  it('flags a paragraph over 50 words and a sentence over 30', () => {
    const short = `${words(30)}. X${words(20)}.`
    expect(rulesOf(short)).toEqual([])
    expect(rulesOf(`${words(31)}. Short one.`)).toEqual(['long-sentence'])
    expect(rulesOf(`${words(25)}. X${words(25)}. One more.`)).toEqual(['long-paragraph'])
  })

  it('counts a quote as one word and never searches it', () => {
    expect(rulesOf(`The filing says “${words(60)} — honestly; a tick”.`)).toEqual([])
    expect(rulesOf(`The filing says "${words(60)}".`)).toEqual([])
    expect(mask('It reads “Not mapped” here')).toBe(`It reads ${SLOT} here`)
  })

  it('flags a sentence written three times, not twice, and not a short label', () => {
    const unit = (text: string, line: number) => ({ text, line })
    const twice = [unit('Try reloading in a minute.', 1), unit('Try reloading in a minute.', 2)]
    expect(findHits(twice)).toEqual([])
    const hits = findHits([...twice, unit('It failed. Try reloading in a minute', 7)])
    expect(hits).toEqual([
      {
        rule: 'repeated-sentence',
        line: 7,
        excerpt: '3 times (lines 1, 2, 7): Try reloading in a minute.',
      },
    ])
    expect(
      findHits([unit('No data yet.', 1), unit('No data yet.', 2), unit('No data yet.', 3)]),
    ).toEqual([])
  })

  it('skips the rules a file is excused from', () => {
    const same = [1, 2, 3].map((line) => ({ text: 'The day the filing was filed; UTC.', line }))
    expect(findHits(same, [], ['repeated-sentence']).map((hit) => hit.rule)).toEqual([
      'semicolon',
      'semicolon',
      'semicolon',
    ])
  })
})

describe('wording a licence requires', () => {
  const yaml = [
    'sources:',
    '  - id: openrouter',
    '    license: CC BY 4.0 (read Sep 8, 2026)',
    '    citation: "Source: OpenRouter (openrouter.ai/rankings), as of {meta.as_of}. Licensed under CC BY 4.0."',
    '  - id: mlperf',
    '    terms: >-',
    '      The guidelines apply to every use: "Result not verified by',
    '      MLCommons Association; all rights reserved." and a "short one".',
    '    caveats: >-',
    '      Our own words, with "a quoted phrase we wrote" inside.',
  ].join('\n')

  it('reads citations and quoted spans from license, citation and terms only', () => {
    expect(verbatimStrings(yaml)).toEqual([
      'Result not verified by MLCommons Association; all rights reserved.',
      'Source: OpenRouter (openrouter.ai/rankings), as of',
      'Licensed under CC BY 4.0.',
    ])
  })

  it('exempts them from every rule', () => {
    const text = `${words(20)}. Result not verified by MLCommons Association; all rights reserved.`
    expect(rulesOf(text)).toEqual(['semicolon'])
    expect(rulesOf(text, verbatimStrings(yaml))).toEqual([])
  })
})

describe('the baseline', () => {
  const hit = (rule: Rule) => ({ rule, line: 1, excerpt: '' })
  const now = countHits(
    new Map([
      ['b.vue', [hit('semicolon'), hit('semicolon'), hit('em-dash')]],
      ['a.vue', [hit('long-sentence')]],
      ['clean.vue', []],
    ]),
  )

  it('counts violations per file and rule, files sorted', () => {
    expect(now).toEqual({
      'a.vue': { 'long-sentence': 1 },
      'b.vue': { 'em-dash': 1, semicolon: 2 },
    })
    expect(Object.keys(now)).toEqual(['a.vue', 'b.vue'])
  })

  it('passes when today matches it', () => {
    expect(compare(now, now)).toEqual({ added: [], stale: [] })
  })

  it('fails on a new violation and on an entry that is no longer needed', () => {
    const baseline = { 'b.vue': { semicolon: 1, 'em-dash': 3 }, 'gone.vue': { 'avoid-word': 2 } }
    expect(compare(now, baseline)).toEqual({
      added: [
        { file: 'a.vue', rule: 'long-sentence', now: 1, allowed: 0 },
        { file: 'b.vue', rule: 'semicolon', now: 2, allowed: 1 },
      ],
      stale: [
        { file: 'b.vue', rule: 'em-dash', now: 1, allowed: 3 },
        { file: 'gone.vue', rule: 'avoid-word', now: 0, allowed: 2 },
      ],
    })
  })

  it('shrinks to today’s counts and never admits a new violation', () => {
    const baseline = { 'b.vue': { semicolon: 1, 'em-dash': 3 }, 'gone.vue': { 'avoid-word': 2 } }
    const next = shrink(now, baseline)
    expect(next).toEqual({ 'b.vue': { 'em-dash': 1, semicolon: 1 } })
    expect(compare(now, next).stale).toEqual([])
    expect(compare(now, next).added).toHaveLength(2)
  })
})
