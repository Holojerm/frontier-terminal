// The D1 load gate: `bun run load:check`, in `bun run ci` after the build.
//
// Runs the built Worker in several isolates on one local store filled from the fixtures,
// counts every D1 statement (test/server/counting-worker.ts), and fails when a burst of
// page loads can again put more on D1 than the read path allows (#744):
//
//   1. Around the gate. With the compute gate refusing everything and nothing cached, every
//      public GET route is asked once. Whatever then reads more than a stamp from D1 did
//      not go through serveTerminal or terminalPayload.
//   2. A crawl of the /export files, all asked for at once: D1 reads EXPORT_SLOTS of them at
//      a time, and each file arrives whole.
//   3. A cold burst. Every lab page, tear sheet and main page in three seconds, spread over
//      the isolates: each payload is computed once for all of them, statements per page and
//      statements at once stay under a budget, and no page loses a panel.
//   4. The same burst just after a poll moves the stamp.
//
// The budgets are about three times what the run measured when they were set, and a third
// or less of what the path did before it was bounded.

import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'

import type { Statement } from '../test/server/counting-worker'
import { freshStore } from '../test/server/store'

const ROOT = resolve(import.meta.dir, '..')
const SERVER = resolve(ROOT, '.output/server')
const STORE = resolve(ROOT, '.data/load-check')
const ISOLATES = 3
const BURST_MS = 3_000
/** No single answer takes this long, and the whole run is well under RUN_MS on CI. */
const ANSWER_MS = 45_000
const RUN_MS = 5 * 60_000

const STATEMENTS_PER_PAGE = 45
const STATEMENTS_AT_ONCE = 500
/** compute-gate.ts › EXPORT_SLOTS, which a script cannot import. */
const EXPORTS_AT_ONCE = 2
/** Under the 30 a minute one address gets, so the limiter is not what holds them. */
const EXPORTS_ASKED = 25

/** GET handlers that may read D1 themselves, and why. Everything else is asked with the gate closed. */
const EXEMPT: Record<string, string> = {
  '/api/fleet': 'bearer-gated: the portfolio dashboard, a few reads a minute',
  '/api/ops/events': 'bearer-gated: the ops-triage routine',
  '/api/health': 'asks D1 whether it answers, with a select 1',
  '/api/status': 'reports migrations and crons as they are now; its reads are single rows',
  '/api/gdelt/work': 'bearer-gated: the mini’s GDELT job',
  '/api/relay/work': 'bearer-gated: the mini’s relay job',
  '/export/payloads/[id]': 'needs a systematic API key; one row and one R2 object',
}

/** A real value for each route parameter, so a new dynamic route has to name one to be checked. */
const PARAMS: Record<string, string> = {
  '/api/alerts/[id]': '/api/alerts/not-an-alert',
  '/api/prices/[key]': '/api/prices/not-a-sku',
  '/export/[file]': '/export/alerts.json',
  '/export/sample/[file]': '/export/sample/alerts.json',
  '/export/bulk/[variant]/[file]': '/export/bulk/sample/alerts.csv',
}

const LABS = [
  'openai',
  'anthropic',
  'google',
  'xai',
  'meta',
  'mistral',
  'deepseek',
  'alibaba',
  'moonshot',
]
const PAGES = [
  ...LABS.flatMap((lab) => [`/labs/${lab}`, `/labs/${lab}/tear-sheet`]),
  ...['/', '/prices', '/hiring', '/revenue', '/exposure', '/dependencies', '/compute', '/data'],
  ...['/hardware', '/power', '/credit', '/ground-truth', '/theses', '/signals', '/rankings'],
  ...['/incidents', '/disclosures', '/releases', '/alerts', '/compare/openai-vs-anthropic'],
]

/**
 * What a route may send D1 without the gate: a stamp read (the newest write, the count or
 * the newest run of a table), which an isolate sends at most every STAMP_KEEP_MS
 * (terminal-cache.ts), and an ops event for a failure that is not D1's.
 */
const UNGATED = [
  /^\s*select\s+\(?\s*(?:select\s+)?\(?\s*(?:select\s+)?(?:max|min|count)\s*\(/i,
  /^\s*select\s+\(\s*select "row_counts"/i,
  /^\s*select "rolled_through" from "rollup_state"/i,
  /^\s*select [^;]* from "signal_runs" order by "signal_runs"\."started_at" desc limit \?/i,
  /^\s*insert into "ops_events"/i,
]
const isStamp = (sql: string) => UNGATED.some((shape) => shape.test(sql))
const isLimiter = (sql: string) => sql.includes('"rate_limits"')

/** Every GET handler's URL path, from the route files. */
function getRoutes(): string[] {
  const files = [
    ...new Bun.Glob('layers/*/server/{api,routes}/**/*.ts').scanSync({ cwd: ROOT, dot: true }),
    ...new Bun.Glob('server/{api,routes}/**/*.ts').scanSync({ cwd: ROOT, dot: true }),
  ]
  return files
    .filter((f) => f.endsWith('.get.ts'))
    .map((f) => {
      const path = f.replace(/^(?:layers\/[^/]+\/)?server\//, '').replace(/\.get\.ts$/, '')
      return `/${path.replace(/^routes\//, '')}`.replace(/\/index$/, '')
    })
    .toSorted()
}

const failures: string[] = []
const fail = (line: string) => void failures.push(line)

// ---- the Worker -------------------------------------------------------------

const written: string[] = []
function write(name: string, body: string): string {
  const file = resolve(SERVER, name)
  writeFileSync(file, body)
  written.push(file)
  return file
}

interface BuiltConfig {
  durable_objects: { bindings: { name: string; class_name: string }[] }
  [key: string]: unknown
}

async function configs(): Promise<string[]> {
  const source = await Bun.file(resolve(ROOT, 'test/server/counting-worker.ts')).text()
  write('load-check.mjs', new Bun.Transpiler({ loader: 'ts' }).transformSync(source))
  const built = (await Bun.file(resolve(SERVER, 'wrangler.json')).json()) as BuiltConfig
  const app = (name: string, owner: string, vars: Record<string, string> = {}) =>
    write(
      `load-check-${name}.json`,
      JSON.stringify({
        ...built,
        name,
        main: 'load-check.mjs',
        vars: { ...(built.vars as object), NUXT_RESEND_API_KEY: 'load-check-not-a-key', ...vars },
        // One isolate owns the objects, as in production, and the crons and the queue stay off.
        durable_objects: {
          bindings: built.durable_objects.bindings.map((b) =>
            name === owner ? b : { ...b, script_name: owner },
          ),
        },
        migrations: name === owner ? built.migrations : undefined,
        triggers: undefined,
        queues: undefined,
        routes: undefined,
        assets: undefined,
      }),
    )
  const names = Array.from({ length: ISOLATES }, (_, i) => `app-${i}`)
  const router = write(
    'load-check-router.json',
    JSON.stringify({
      name: 'load-check-router',
      main: 'load-check-router.mjs',
      compatibility_date: built.compatibility_date,
      services: [...names, 'closed'].map((service) => ({ binding: service, service })),
    }),
  )
  write(
    'load-check-router.mjs',
    `export default { fetch: (r, env) => env[r.headers.get('x-isolate') ?? 'app-0'].fetch(r) }`,
  )
  return [
    router,
    ...names.map((name) => app(name, 'app-0')),
    app('closed', 'closed', { GATE_CLOSED: '1' }),
  ]
}

const port = 4100 + (Bun.hash.crc32(ROOT) % 800)
const isolates = Array.from({ length: ISOLATES }, (_, i) => `app-${i}`)

const ask = (path: string, isolate: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(ANSWER_MS),
    ...init,
    headers: { accept: 'text/html,application/json', 'x-isolate': isolate },
  })

interface Stats {
  statements: Statement[]
  puts: string[]
}
async function stats(from: readonly string[]): Promise<Stats> {
  const all = await Promise.all(
    from.map(async (i) => (await (await ask('/__stats', i)).json()) as Stats),
  )
  return { statements: all.flatMap((s) => s.statements), puts: all.flatMap((s) => s.puts) }
}

// ---- 1. around the gate -----------------------------------------------------

async function aroundTheGate() {
  const routes = getRoutes()
  for (const path of Object.keys(EXEMPT)) {
    if (!routes.includes(path)) fail(`EXEMPT names ${path}, which is not a GET route any more`)
  }
  let asked = 0
  for (const route of routes) {
    if (route in EXEMPT) continue
    const path = route.includes('[') ? PARAMS[route] : route
    if (!path) {
      fail(`${route}: give it a value in PARAMS, or a reason in EXEMPT`)
      continue
    }
    await stats(['closed'])
    await (await ask(path, 'closed')).arrayBuffer()
    asked++
    const { statements } = await stats(['closed'])
    const loose = statements.filter(({ sql }) => !isStamp(sql) && !isLimiter(sql))
    if (loose.length > 0) {
      fail(
        `${route} read D1 around the compute gate (${loose.length} statements), e.g.\n      ${loose[0]!.sql.slice(0, 200)}\n    Serve it through serveTerminal() or terminalPayload().`,
      )
    }
  }
  // A panel whose route was refused has to mark its page, or the HTML cache keeps the gap.
  const page = await ask('/compute', 'closed')
  await page.arrayBuffer()
  if (page.headers.get('x-render-degraded') !== '1') {
    fail('/compute rendered with its routes refused, and did not say so (x-render-degraded)')
  }
  // An export has no last good payload to fall back on, so it has to say when to come back.
  const refused = await ask('/export/alerts.json', 'closed')
  const answer = await refused.text()
  if (refused.status !== 429 || !refused.headers.get('retry-after')) {
    fail(
      `/export/alerts.json answered ${refused.status}, not a 429 with a Retry-After: ${answer.slice(0, 200)}`,
    )
  }
  console.info(`${asked} routes asked with the gate closed`)
}

// ---- 2. a crawl of the exports ----------------------------------------------

async function crawlExports() {
  const tables = (await (await ask('/export/dictionary.json', 'app-0')).json()) as {
    tables: { name: string }[]
  }
  const names = tables.tables.map((t) => t.name).slice(0, EXPORTS_ASKED)
  await stats(isolates)
  const statuses = await Promise.all(
    names.map(async (name, i) => {
      const response = await ask(`/export/${name}.json`, isolates[i % ISOLATES]!)
      const body = await response.text()
      try {
        JSON.parse(body)
      } catch {
        fail(`export crawl: /export/${name}.json (${response.status}) was cut off`)
      }
      return response.status
    }),
  )
  const reads = (await stats(isolates)).statements.filter(({ sql }) => !isLimiter(sql))
  const most = atOnce(reads)
  console.info(
    `export crawl: ${names.length} files, ${reads.length} D1 reads, ${most} at once, ${statuses.filter((s) => s === 200).length} served`,
  )
  if (reads.length === 0) fail('export crawl: nothing was read, so it proved nothing')
  if (statuses.some((s) => s !== 200)) fail(`export crawl: answered ${statuses.join(' ')}`)
  if (most > EXPORTS_AT_ONCE) {
    fail(`export crawl: ${most} D1 reads at once, over the ${EXPORTS_AT_ONCE} allowed`)
  }
}

// ---- 3 and 4. bursts --------------------------------------------------------

function atOnce(statements: readonly Statement[]): number {
  const edges = statements
    .flatMap((s) => [
      { at: s.from, step: 1 },
      { at: s.to, step: -1 },
    ])
    .toSorted((a, b) => a.at - b.at || a.step - b.step)
  let now = 0
  let most = 0
  for (const { step } of edges) most = Math.max(most, (now += step))
  return most
}

async function burst(name: string) {
  await stats(isolates)
  await Promise.all(
    // Twice over, so different isolates want the same payloads in the same second.
    [...PAGES, ...PAGES].map(async (path, i) => {
      await Bun.sleep((i / (PAGES.length * 2)) * BURST_MS)
      const response = await ask(path, isolates[(i + (i >= PAGES.length ? 1 : 0)) % ISOLATES]!)
      await response.arrayBuffer()
      if (response.status !== 200) fail(`${name}: ${path} answered ${response.status}`)
      if (response.headers.get('x-render-degraded') === '1') {
        fail(`${name}: ${path} rendered with a panel missing`)
      }
    }),
  )
  await Bun.sleep(2_000)
  const { statements, puts } = await stats(isolates)
  const pages = PAGES.length * 2
  const perPage = Math.round(statements.length / pages)
  const most = atOnce(statements)
  // The failing sources are read inside another payload's compute, which holds the slot.
  const twice = puts
    .filter((key) => !key.startsWith('terminal:failing-sources@'))
    .filter((key, i, keys) => keys.indexOf(key) !== i)
  console.info(
    `${name}: ${pages} pages, ${statements.length} D1 statements (${perPage} a page), ${most} at once, ${puts.length} payloads computed`,
  )
  if (perPage > STATEMENTS_PER_PAGE) {
    fail(`${name}: ${perPage} D1 statements a page, over the ${STATEMENTS_PER_PAGE} allowed`)
  }
  if (most > STATEMENTS_AT_ONCE) {
    fail(`${name}: ${most} D1 statements at once, over the ${STATEMENTS_AT_ONCE} allowed`)
  }
  if (twice.length > 0) {
    fail(`${name}: ${twice.length} payloads were computed more than once, e.g. ${twice[0]}`)
  }
  if (puts.length === 0) fail(`${name}: nothing was computed, so the burst proved nothing`)
}

const MOVE_STAMP = `insert into source_runs
  (id, scope, source_id, started_at, status, detail, snapshot_id, added, removed, modified, source_url, parse_basis)
  select 'load-check-' || id, scope, source_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), status,
    detail, snapshot_id, added, removed, modified, source_url, parse_basis
  from source_runs order by started_at desc limit 1`

// ---- run --------------------------------------------------------------------

const step = (name: string) =>
  console.info(`${((performance.now() - started) / 1000).toFixed(0)}s ${name}`)
const started = performance.now()

// To a file, not a pipe: wrangler's children inherit it, and a pipe one of them still holds
// never ends, so reading it would hang the build. Outside .output/server, which wrangler
// watches: a log in there reloads the Workers on every line it writes.
const LOG = resolve(ROOT, '.data/load-check.log')
let server: ReturnType<typeof Bun.spawn> | undefined

/** Stops wrangler and everything it started: signalling bunx alone can leave workerd running. */
function stop() {
  if (server) {
    try {
      process.kill(-server.pid, 'SIGKILL')
    } catch {
      // Already gone.
    }
  }
  for (const file of written) rmSync(file, { force: true })
}

function showLog() {
  try {
    console.error(`\nwrangler dev said:\n${readFileSync(LOG, 'utf8').slice(-4000)}`)
  } catch {
    // It never started.
  }
}

const watchdog = setTimeout(() => {
  console.error(`load:check did not finish in ${RUN_MS / 60_000} minutes`)
  showLog()
  stop()
  process.exit(1)
}, RUN_MS)

// The server is in its own process group, so a Ctrl-C or a timeout has to be passed on.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    stop()
    process.exit(1)
  })
}

try {
  await freshStore(STORE)
  step('store filled')
  const files = await configs()
  written.push(LOG)
  const out = openSync(LOG, 'w')
  server = Bun.spawn(
    [
      'bunx',
      'wrangler',
      'dev',
      ...files.flatMap((f) => ['-c', relative(ROOT, f)]),
      ...['--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0'],
      ...['--persist-to', STORE, '--show-interactive-dev-session=false'],
    ],
    { cwd: ROOT, stdin: 'ignore', stdout: out, stderr: out, detached: true },
  )
  closeSync(out)
  const deadline = Date.now() + 90_000
  const ready = () =>
    fetch(`http://127.0.0.1:${port}/__stats`, { signal: AbortSignal.timeout(5_000) }).then(
      (r) => r.ok,
      () => false,
    )
  while (!(await ready())) {
    if (Date.now() > deadline || server.exitCode !== null) {
      throw new Error('the built Worker did not start')
    }
    await Bun.sleep(250)
  }
  step('Worker started')
  await aroundTheGate()
  // Before the bursts, whose recomputes go on behind their answers and would be counted here.
  await crawlExports()
  await burst('cold burst')
  const moved = await ask('/__sql', 'app-0', { method: 'POST', body: MOVE_STAMP })
  if (!moved.ok) throw new Error(`could not move the stamp: ${await moved.text()}`)
  await Bun.sleep(5_500)
  await burst('burst after a poll')
  step('done')
} catch (error) {
  fail(`stopped early: ${error instanceof Error ? error.message : String(error)}`)
  showLog()
} finally {
  clearTimeout(watchdog)
  stop()
}

if (failures.length > 0) {
  console.error('\nload:check failed:\n')
  for (const line of failures) console.error(`  ${line}`)
  console.error('\nSee .claude/docs/gotchas.md › the D1 read path.\n')
  process.exit(1)
}
