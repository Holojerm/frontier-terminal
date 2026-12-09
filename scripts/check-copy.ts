// Wording gate: `bun run copy:check`, in `bun run ci` and `ci:fast`.
//
// .claude/docs/voice.md › Limits turns the voice rules into numbers. This reads the copy a
// visitor sees out of the source and fails on a violation that copy.baseline.json does not
// already allow, and on a baseline entry that is higher than today's count. So the
// baseline is always exactly today's violations, and it only shrinks.
//
//   bun run copy:check            # the gate
//   bun run copy:check --list     # every violation today, baselined or not
//   bun run copy:check --shrink   # lower the baseline to today's counts; it never raises one
//   bun run copy:check --reset    # rewrite the baseline from scratch: only when a detector
//                                 # in scripts/lib/copy.ts changes, never to admit new copy
//
// What is read: `.vue` and `.ts` under app/ and shared/, here and in each layer authored in
// this repo, plus the server files voice.md › Scope names (the export-table descriptions
// and the price-class gap strings). How copy is found in a file, why it is a scanner that
// reads less than a visitor does, and what is exempt: the header of scripts/lib/copy.ts.
//
// What it cannot see, left to the browser sweep: a page is several files, so "X, not Y"
// once per page and "say it once per page" are counted per file here, and a sentence a
// v-for prints under every chart is written once. Text the API sends is not in the source.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import {
  RULES,
  compare,
  copyUnits,
  countHits,
  findHits,
  shrink,
  verbatimStrings,
  type Baseline,
  type Hit,
  type Rule,
} from './lib/copy'
import { ownLayerDirs } from './lib/layers'
import { walk } from './lib/walk'

const ROOT = resolve(import.meta.dir, '..')
const BASELINE_FILE = join(ROOT, 'copy.baseline.json')
const SOURCES_FILE = join(ROOT, 'sources.yaml')

const SCAN_DIRS = [
  join(ROOT, 'app'),
  join(ROOT, 'shared'),
  ...ownLayerDirs('app'),
  ...ownLayerDirs('shared'),
  ...ownLayerDirs('server/export-tables'),
]
const SCAN_FILES = [join(ROOT, 'layers/pricing/server/utils/terminal-classes.ts')]
// Generated from DESIGN.md, the dev-only token page, and the template's list of analytics
// events, which no page prints.
const EXEMPT_FILES = new Set([
  'app/app.config.ts',
  'app/pages/design-system.vue',
  'shared/utils/analytics-events.ts',
])
// A data dictionary says the same thing about the same column in every table that has it.
const skipFor = (path: string): Rule[] =>
  path.includes('/server/export-tables/') ? ['repeated-sentence'] : []

const files = [
  ...SCAN_DIRS.flatMap((dir) =>
    walk(dir, {
      extensions: ['.vue', '.ts'],
      missingOk: true,
      skip: (name) => name === 'test' || name.endsWith('.test.ts') || name.endsWith('.d.ts'),
    }),
  ),
  ...SCAN_FILES.filter((file) => existsSync(file)),
]
if (files.length === 0) {
  console.error('copy:check found no files to read. Fix SCAN_DIRS in scripts/check-copy.ts.')
  process.exit(1)
}

const verbatim = existsSync(SOURCES_FILE) ? verbatimStrings(readFileSync(SOURCES_FILE, 'utf8')) : []

const hitsByFile = new Map<string, Hit[]>()
let unitCount = 0
for (const file of files) {
  const path = relative(ROOT, file).split(sep).join('/')
  if (EXEMPT_FILES.has(path)) continue
  const units = copyUnits(path, readFileSync(file, 'utf8'))
  unitCount += units.length
  const hits = findHits(units, verbatim, skipFor(path))
  if (hits.length) hitsByFile.set(path, hits)
}
if (unitCount === 0) {
  console.error(
    `copy:check read ${files.length} file(s) and found no copy: a scanner no longer matches the ` +
      'code. Fix scripts/lib/copy.ts before trusting a pass.',
  )
  process.exit(1)
}

const now = countHits(hitsByFile)
const write = (baseline: Baseline) =>
  writeFileSync(BASELINE_FILE, `${JSON.stringify(baseline, null, 2)}\n`)
const total = (baseline: Baseline) =>
  Object.values(baseline).reduce(
    (sum, byRule) => sum + Object.values(byRule).reduce((a, b) => a + (b ?? 0), 0),
    0,
  )
const byRule = (baseline: Baseline) =>
  (Object.keys(RULES) as Rule[])
    .map((rule) => {
      const count = Object.values(baseline).reduce((sum, entry) => sum + (entry[rule] ?? 0), 0)
      return `${rule} ${count}`
    })
    .join(', ')

if (process.argv.includes('--reset')) {
  write(now)
  console.info(`copy:check — baseline rewritten: ${total(now)} violation(s). ${byRule(now)}`)
  process.exit(0)
}

const baseline: Baseline = existsSync(BASELINE_FILE)
  ? (JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline)
  : {}

if (process.argv.includes('--shrink')) {
  const next = shrink(now, baseline)
  write(next)
  console.info(`copy:check — baseline lowered from ${total(baseline)} to ${total(next)}`)
}

if (process.argv.includes('--list')) {
  for (const [file, hits] of hitsByFile) {
    for (const hit of hits) console.info(`${file}:${hit.line}  ${hit.rule}  ${hit.excerpt}`)
  }
  console.info(`\n${total(now)} violation(s) in ${unitCount} pieces of copy. ${byRule(now)}\n`)
}

const { added, stale } = compare(
  now,
  process.argv.includes('--shrink') ? shrink(now, baseline) : baseline,
)

if (added.length === 0 && stale.length === 0) {
  console.info(
    `copy:check — ${unitCount} pieces of copy in ${files.length} files; ${total(now)} violation(s), each in the baseline`,
  )
  process.exit(0)
}

console.error(`\ncopy:check failed — ${added.length + stale.length} problem(s)\n`)
for (const { file, rule, now: count, allowed } of added) {
  console.error(`  ${file}  ${rule}: ${count} now, ${allowed} allowed. ${RULES[rule]}`)
  for (const hit of (hitsByFile.get(file) ?? []).filter((h) => h.rule === rule)) {
    console.error(`    ${file}:${hit.line}  ${hit.excerpt}`)
  }
  console.error('')
}
for (const { file, rule, now: count, allowed } of stale) {
  console.error(`  ${file}  ${rule}: ${count} now, the baseline allows ${allowed}`)
}
if (added.length) {
  console.error(
    '\nNew copy follows .claude/docs/voice.md › Limits. The gate cannot tell which line is new,\n' +
      'so it lists every one the rule finds in the file: fix the one you added. If you moved or\n' +
      'renamed a file, move its key in copy.baseline.json. Wording a licence or a vendor wrote\n' +
      'goes in quotes, or under a `copy-check-ignore` comment.',
  )
}
if (stale.length) {
  console.error(
    '\nThe baseline is higher than today’s count. Lower it: bun run copy:check --shrink',
  )
}
console.error('')
process.exit(1)
