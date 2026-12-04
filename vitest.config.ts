// Vitest config: @cloudflare/vitest-plugin runs tests inside the same `workerd`
// runtime as production, with real D1, KV and R2 bindings via the
// `cloudflare:test` import, emptied before each test file by test/setup.ts.
//
// Tests live in `test/`; co-located *.test.ts inside `server/` is also picked up.
//
// Docs: https://developers.cloudflare.com/workers/testing/vitest-integration/

import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import Unimport from 'unimport/unplugin'
import { defineConfig } from 'vitest/config'

import { generatedImports } from './scripts/lib/auto-imports'

// Tests and the code under them get the auto-imports Nitro and the app get, read from the
// lists Nuxt generates. Nitro's own runtime helpers (useRuntimeConfig, defineTask,
// useStorage…) are left out: they import virtual modules that exist only in a Nitro build.
// So is Nuxt's h3 v1 compatibility module, for the same reason; its helpers (getQuery,
// createError…) come from h3 v2 under the same names instead.
const ROOT = fileURLToPath(new URL('./', import.meta.url))
const APP_FILE = new RegExp(`^${ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(layers/[^/]+/)?app/`)
const H3_COMPAT = /\/node_modules\/@nuxt\/nitro-v3-server\/dist\/runtime\/compat\/h3-v1$/
const NITRO_RUNTIME = /^(#|nitro(\/|$)|nuxt\/server$)|\/node_modules\/@nuxt\/nitro-v3-server\//
const serverImports = generatedImports(ROOT, 'server').flatMap((i) => {
  if (H3_COMPAT.test(i.from)) return [{ ...i, from: 'nitro/h3' }]
  return NITRO_RUNTIME.test(i.from) ? [] : [i]
})
const appImports = generatedImports(ROOT, 'app').filter(
  (i) => i.from === 'vue' || (i.from.startsWith(ROOT) && !i.from.includes('/node_modules/')),
)

// Every committed fixture (plus sources.yaml) keyed by repo-relative path, served to the
// tests by a Node-side service binding, so only the files that import
// layers/core/test/pipeline/fixtures.ts pay for them. `?raw` imports made each test file
// evaluate ~10 MB of strings in workerd (about 2 s per file), and a plain JSON binding
// was copied into every file's worker at spawn, used or not (~0.45 s per file).
function readFixtures(): Record<string, string> {
  const out: Record<string, string> = { 'sources.yaml': readFileSync('sources.yaml', 'utf8') }
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${e.name}`
      if (e.isDirectory()) walk(path)
      else if (e.name !== 'README.md') out[path] = readFileSync(path, 'utf8')
    }
  }
  walk('fixtures')
  return out
}

const migrationsPath = fileURLToPath(new URL('./server/db/migrations', import.meta.url))

let fixturesJson: string | undefined
const serveFixtures = () =>
  new Response((fixturesJson ??= JSON.stringify(readFixtures())), {
    headers: { 'content-type': 'application/json' },
  })

export default defineConfig({
  plugins: [
    Unimport.vite({
      imports: serverImports,
      dts: false,
      include: [/\.ts$/],
      exclude: [/[\\/]node_modules[\\/]/, APP_FILE],
    }),
    Unimport.vite({
      imports: appImports,
      dts: false,
      include: [APP_FILE],
      exclude: [/[\\/]node_modules[\\/]/, /\.vue/, /\?raw$/],
    }),
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        // The real migrations, handed to test/setup.ts, which applies them to
        // each test file's isolated D1, so tests use the real tables rather than
        // a hand-written copy that drifts.
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(migrationsPath),
        },
        serviceBindings: { FIXTURES: serveFixtures },
      },
    })),
  ],
  resolve: {
    alias: {
      // Match the `~` alias Nuxt sets up in app/server code, so test imports
      // like `import { ... } from '~/server/db/schema'` resolve correctly.
      '~': fileURLToPath(new URL('./', import.meta.url)),
      '~~': fileURLToPath(new URL('./', import.meta.url)),
      // Nuxt 4's shared/ alias, for the files that keep explicit imports.
      '#shared': fileURLToPath(new URL('./shared', import.meta.url)),
      // Nuxt's alias for the app's server/ dir. Layer code reaches core utils
      // through it, so it resolves against whichever app the layer is in.
      '#server': fileURLToPath(new URL('./server', import.meta.url)),
      // Nuxt's `#layers/<name>` aliases, for the few core files that import a
      // fork-owned layer (fleet-status, the ops alert task, the sitemap route).
      '#layers': fileURLToPath(new URL('./layers', import.meta.url)),
    },
  },
  test: {
    include: ['test/**/*.test.ts', 'server/**/*.test.ts', 'layers/*/test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
    // One module graph and one set of bindings per worker, not per file: a fresh isolate
    // per file re-evaluated zod, drizzle and the fixtures for each of 215 files (about
    // three quarters of the suite's time). test/setup.ts empties the storage between files.
    isolate: false,
  },
})
