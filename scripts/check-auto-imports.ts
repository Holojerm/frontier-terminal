// Auto-import gate: `bun run autoimports:check`, in `bun run ci`.
//
// Fails when a file that a plain-bun or Playwright entry point loads reads a Nuxt
// auto-import without importing it. Those runtimes inject nothing, so the read is a
// ReferenceError there, while the Worker, vitest and typecheck all pass: #890's bare
// `utcDay` got through `bun run ci` and failed the merge queue's browser suites in the
// fixture fill (test/server/fill.ts).
//
// Entry points: scripts/*.ts, test/server/, the Playwright suites (test/a11y, test/csp)
// and playwright.config.ts. From each, every runtime import (relative or #server,
// #shared, #layers, ~~, ~) is followed; type-only imports erase and are not. Names come
// from .nuxt/types/server-imports.d.ts, ours only: framework names (h3's request helpers,
// `useRuntimeConfig`) sit in request and task code that a bun entry imports for a helper
// beside it but never calls, and Nitro 3 serves some from compat shims with no stable path
// to import. Scoping rules are in lib/bare-auto-imports.ts.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { generatedImports } from './lib/auto-imports'
import { bareUses, parse, runSelfTest, runtimeSpecifiers } from './lib/bare-auto-imports'
import { walk } from './lib/walk'

const ROOT = resolve(import.meta.dir, '..')

const selfTest = runSelfTest()
if (selfTest.length) {
  console.error('\nautoimports:check failed its self-test, so its scan cannot be trusted:\n')
  for (const failure of selfTest) console.error(`  ${failure}`)
  console.error('\nFix scripts/lib/bare-auto-imports.ts until SELF_TEST passes.\n')
  process.exit(1)
}

const ALIASES: readonly [string, string][] = [
  ['#server/', join(ROOT, 'server')],
  ['#shared/', join(ROOT, 'shared')],
  ['#layers/', join(ROOT, 'layers')],
  ['~~/', ROOT],
  ['~/', ROOT],
]

function resolveSpecifier(from: string, specifier: string): string | null {
  let base: string | null = null
  if (specifier.startsWith('.')) base = join(dirname(from), specifier)
  for (const [prefix, dir] of ALIASES) {
    if (specifier.startsWith(prefix)) base = join(dir, specifier.slice(prefix.length))
  }
  if (!base) return null
  return (
    [base, `${base}.ts`, join(base, 'index.ts')].find((p) => p.endsWith('.ts') && existsSync(p)) ??
    null
  )
}

const sources = new Map<string, string>()
for (const i of generatedImports(ROOT, 'server')) {
  if (i.from.startsWith(ROOT) && !i.from.includes('/node_modules/')) {
    sources.set(i.as, relative(ROOT, i.from))
  }
}
const names = new Set(sources.keys())

const isSource = (file: string) => file.endsWith('.ts') && !file.endsWith('.d.ts')
const entries = [
  ...readdirSync(join(ROOT, 'scripts')).map((name) => join(ROOT, 'scripts', name)),
  ...['test/server', 'test/a11y', 'test/csp'].flatMap((dir) =>
    existsSync(join(ROOT, dir)) ? walk(join(ROOT, dir), { extensions: ['.ts'] }) : [],
  ),
  join(ROOT, 'playwright.config.ts'),
].filter((file) => isSource(file) && existsSync(file))

/** Each reached file and the entry point that first reached it. */
const reachedFrom = new Map<string, string>(entries.map((file) => [file, file]))
const queue = [...entries]
const problems: string[] = []

while (queue.length) {
  const file = queue.shift()!
  const source = parse(file, readFileSync(file, 'utf8'))
  for (const specifier of runtimeSpecifiers(source)) {
    const target = resolveSpecifier(file, specifier)
    if (target && isSource(target) && !reachedFrom.has(target)) {
      reachedFrom.set(target, reachedFrom.get(file)!)
      queue.push(target)
    }
  }
  for (const use of bareUses(source, names)) {
    problems.push(
      `${relative(ROOT, file)}:${use.line}:${use.column}  ${use.name} (from ${sources.get(use.name)})` +
        `, reached from ${relative(ROOT, reachedFrom.get(file)!)}`,
    )
  }
}

if (problems.length === 0) {
  console.info(
    `autoimports:check — ${reachedFrom.size} file(s) reached from ${entries.length} bun/Playwright ` +
      'entry point(s), none reads an auto-import bare',
  )
  process.exit(0)
}

console.error(`\nautoimports:check failed — ${problems.length} bare auto-import read(s)\n`)
for (const problem of problems) console.error(`  ${problem}`)
console.error(
  '\nThese files run under plain bun or Playwright, which inject no auto-imports, so each read\n' +
    'is a ReferenceError there. Import the name explicitly from the file shown.\n',
)
process.exit(1)
