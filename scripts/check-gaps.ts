// Gap gate: `bun run gaps:check`, in `bun run ci` and `ci:fast`.
//
// DESIGN.md › Empty states and gaps: a figure is a value or one of four stated gaps, and why
// it is absent is decided once, by the layer that owns the dataset. This fails on the two
// ways a page gets around that (scripts/lib/gaps.ts): a gap label written as a string
// outside layers/core/shared/utils/empty-states.ts, and a missing value coerced to 0, an
// empty string or a dash on a display path.
//
// gaps.baseline.json is empty: every page was converted (2026-12-09), so any violation
// fails the build outright. The file and its two flags stay for the day a detector in
// scripts/lib/gaps.ts learns a new pattern and finds old code: the baseline then holds what
// it found, a count per file per rule, and may only shrink. A count above the baseline
// fails, and so does one below it, so the baseline is always exactly today's violations.
//
//   bun run gaps:check            # the gate
//   bun run gaps:check --list     # every violation today
//   bun run gaps:check --shrink   # lower the baseline to today's counts; it never raises one
//   bun run gaps:check --reset    # rewrite the baseline from scratch: only when a detector
//                                 # in scripts/lib/gaps.ts changes, never to admit new code
//
// What is read. The label rule: every `.vue` and `.ts` under app/, shared/ and server/, here
// and in each layer authored in this repo. The coercion rules: the display path only, which
// is app/ (components, pages, composables, app/utils) and shared/utils (the formatters and
// view builders both sides auto-import), here and in each of those layers. Server code is
// left out of those on purpose: a sum or a default there is arithmetic, and a wrong number
// it produces is the daily invariants' to catch (each layer's server/invariants.ts). The
// invariant checks themselves (shared/utils/*-checks.ts) are left out for the same reason.
//
// A line that is a real exception carries `gap-check-ignore` and why, on it or above it.
// What this cannot see: a coercion spelled another way (`x === null ? 0 : x`, `Number(x)`),
// and a gap titled from a variable. The type covers those where a figure is a `Measured`.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import { EMPTY } from '../layers/core/shared/utils/empty-states'
import {
  RULES,
  compare,
  countHits,
  findHits,
  shrink,
  totalOf,
  type Baseline,
  type Hit,
  type Rule,
} from './lib/gaps'
import { ownLayerDirs } from './lib/layers'
import { walk } from './lib/walk'

const ROOT = resolve(import.meta.dir, '..')
const BASELINE_FILE = join(ROOT, 'gaps.baseline.json')
const LABELS_FILE = 'layers/core/shared/utils/empty-states.ts'

const LABELS = Object.values(EMPTY)

const DISPLAY_DIRS = [
  join(ROOT, 'app'),
  join(ROOT, 'shared/utils'),
  ...ownLayerDirs('app'),
  ...ownLayerDirs('shared/utils'),
]
const LABEL_DIRS = [
  join(ROOT, 'shared'),
  join(ROOT, 'server'),
  ...ownLayerDirs('shared'),
  ...ownLayerDirs('server'),
]
// The labels' own file; a page generated from DESIGN.md and the dev-only token page; the
// compiled email templates (gitignored).
const EXEMPT_FILES = new Set([
  LABELS_FILE,
  'app/app.config.ts',
  'app/pages/design-system.vue',
  'server/emails/generated.ts',
])
const skip = (name: string) =>
  name === 'test' || name.endsWith('.test.ts') || name.endsWith('.d.ts') || name === 'fixtures'

const filesIn = (dirs: readonly string[]) =>
  dirs.flatMap((dir) => walk(dir, { extensions: ['.vue', '.ts'], missingOk: true, skip }))

const display = new Set(filesIn(DISPLAY_DIRS).filter((f) => !f.endsWith('-checks.ts')))
const files = [...new Set([...filesIn(DISPLAY_DIRS), ...filesIn(LABEL_DIRS)])].sort()
if (display.size === 0 || files.length === 0) {
  console.error('gaps:check found no files to read. Fix DISPLAY_DIRS in scripts/check-gaps.ts.')
  process.exit(1)
}

const hitsByFile = new Map<string, Hit[]>()
for (const file of files) {
  const path = relative(ROOT, file).split(sep).join('/')
  if (EXEMPT_FILES.has(path)) continue
  const hits = findHits(path, readFileSync(file, 'utf8'), display.has(file), LABELS)
  if (hits.length) hitsByFile.set(path, hits)
}

const now = countHits(hitsByFile)
const write = (baseline: Baseline) =>
  writeFileSync(BASELINE_FILE, `${JSON.stringify(baseline, null, 2)}\n`)
const byRule = (baseline: Baseline) =>
  (Object.keys(RULES) as Rule[]).map((rule) => `${rule} ${totalOf(baseline, rule)}`).join(', ')

if (process.argv.includes('--reset')) {
  write(now)
  console.info(`gaps:check — baseline rewritten: ${totalOf(now)} violation(s). ${byRule(now)}`)
  process.exit(0)
}

let baseline: Baseline = existsSync(BASELINE_FILE)
  ? (JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline)
  : {}

if (process.argv.includes('--shrink')) {
  const next = shrink(now, baseline)
  write(next)
  console.info(`gaps:check — baseline lowered from ${totalOf(baseline)} to ${totalOf(next)}`)
  baseline = next
}

if (process.argv.includes('--list')) {
  for (const [file, hits] of hitsByFile) {
    for (const hit of hits) console.info(`${file}:${hit.line}  ${hit.rule}  ${hit.excerpt}`)
  }
  console.info(`\n${totalOf(now)} violation(s) in ${files.length} files. ${byRule(now)}\n`)
}

const { added, stale } = compare(now, baseline)

if (added.length === 0 && stale.length === 0) {
  const found = totalOf(now)
  console.info(
    `gaps:check — ${files.length} files, ${display.size} on a display path; ` +
      (found === 0
        ? 'no violation, and none in the baseline: a new one fails the build'
        : `${found} violation(s), each in the baseline`),
  )
  process.exit(0)
}

console.error(`\ngaps:check failed — ${added.length + stale.length} problem(s)\n`)
for (const { file, rule, now: count, allowed } of added) {
  console.error(`  ${file}  ${rule}: ${count} now, ${allowed} allowed.`)
  console.error(`    → ${RULES[rule]}`)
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
    '\nDESIGN.md › Empty states and gaps is the contract: a missing figure is a `Measured`\n' +
      'with its gap from the owning layer’s resolver, never 0, an empty string or a dash.\n' +
      (totalOf(baseline) === 0
        ? 'The baseline is empty, so every line listed above is new: fix each one.\n'
        : 'The gate cannot tell which line is new, so it lists every one the rule finds in\n' +
          'the file: fix the one you added. If you moved or renamed a file, move its key in\n' +
          'gaps.baseline.json.\n') +
      'A line that is not a figure (a sort key, a tally’s start, a chart’s floor) takes a\n' +
      '`gap-check-ignore` comment saying why.',
  )
}
if (stale.length) {
  console.error(
    '\nThe baseline is higher than today’s count. Lower it: bun run gaps:check --shrink',
  )
}
console.error('')
process.exit(1)
