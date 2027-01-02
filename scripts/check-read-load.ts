// The D1 read gate: `bun run load:check`, in `bun run ci` after the build.
//
// Runs the built Worker in several isolates on one local store filled from the fixtures,
// counts every D1 statement (test/server/counting-worker.ts), and fails when a public read
// reaches D1. Pages, the API, the feeds and MCP answer from files the publisher wrote to R2
// (layers/core/server/utils/published.ts), so their allowance is none:
//
//   1. With nothing published, a page says it is missing a panel, or the HTML cache keeps the gap.
//   2. POST /api/publish, as a deploy sends it, builds everything in STATEMENTS_A_PUBLISH.
//   3. Every public GET route and every MCP tool, one at a time: no statement. The ones that take
//      `as_of` again with one, once a tick has kept versions of the days before.
//   4. Every lab page, tear sheet and main page in three seconds, over the isolates: no
//      statement, and no page loses a panel. Again after a poll and its publish.
//
// Exports still read tables, through the compute gate:
//
//   5. With the gate refusing everything, an /export route reads no more than a stamp.
//   6. A crawl of the /export files, all asked for at once: D1 reads EXPORT_SLOTS of them at
//      a time, and each file arrives whole.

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

/** About 540 in 2027-01. A payload that starts looping over ids shows here first. */
const STATEMENTS_A_PUBLISH = 700
/** compute-gate.ts › EXPORT_SLOTS, which a script cannot import. */
const EXPORTS_AT_ONCE = 2
/** Under the 30 a minute one address gets, so the limiter is not what holds them. */
const EXPORTS_ASKED = 25
/** published-read.ts › MANIFEST_KEEP_MS, and a little. */
const MANIFEST_KEEP_MS = 5_500

/** GET handlers that may read D1, and why. */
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
 * What an export may send D1 without the gate: a stamp read (the newest write, the count or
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
    headers: { accept: 'text/html,application/json', ...init.headers, 'x-isolate': isolate },
  })

interface Stats {
  statements: Statement[]
}
async function stats(from: readonly string[]): Promise<Stats> {
  const all = await Promise.all(
    from.map(async (i) => (await (await ask('/__stats', i)).json()) as Stats),
  )
  return { statements: all.flatMap((s) => s.statements) }
}

// ---- 1 to 3. public reads ----------------------------------------------------

async function unpublished() {
  const page = await ask('/compute', 'app-0')
  await page.arrayBuffer()
  if (page.headers.get('x-render-degraded') !== '1') {
    fail('/compute rendered with nothing published, and did not say so (x-render-degraded)')
  }
}

async function publish(name: string) {
  await stats(isolates)
  const response = await ask('/__publish', 'app-0', { method: 'POST' })
  const answer = await response.text()
  const { statements } = await stats(isolates)
  console.info(`${name}: ${statements.length} D1 statements, answered ${answer}`)
  if (!response.ok || !answer.includes('published')) fail(`${name}: ${response.status} ${answer}`)
  if (statements.length > STATEMENTS_A_PUBLISH) {
    fail(`${name}: ${statements.length} D1 statements, over the ${STATEMENTS_A_PUBLISH} allowed`)
  }
  // Every isolate has to look past the manifest it holds.
  await Bun.sleep(MANIFEST_KEEP_MS)
}

/** Fails `what` for any statement sent since the last look. */
async function noD1(what: string) {
  const { statements } = await stats(isolates)
  if (statements.length === 0) return
  fail(
    `${what} read D1 (${statements.length} statements), e.g.\n      ${statements[0]!.sql.slice(0, 200)}\n    Answer it from the published set: serveTerminal() or publishedSet().`,
  )
}

const EXPORT = /^\/export\//
function pathOf(route: string): string | null {
  const path = route.includes('[') ? PARAMS[route] : route
  if (!path) fail(`${route}: give it a value in PARAMS, or a reason in EXEMPT`)
  return path ?? null
}

async function publicReads() {
  const routes = getRoutes()
  for (const path of Object.keys(EXEMPT)) {
    if (!routes.includes(path)) fail(`EXEMPT names ${path}, which is not a GET route any more`)
  }
  let asked = 0
  for (const route of routes) {
    const path = route in EXEMPT || EXPORT.test(route) ? null : pathOf(route)
    if (!path) continue
    const response = await ask(path, 'app-1')
    await response.arrayBuffer()
    if (response.status >= 500) fail(`${route} answered ${response.status}`)
    asked++
    await noD1(route)
  }
  console.info(`${asked} routes asked`)
}

/** The day the store is told it began, so that days before today have versions to keep. */
const BEGAN = new Date(Date.now() - 3 * 86_400_000).toISOString()
const AS_OF = `as_of=${new Date(Date.now() - 86_400_000).toISOString()}`

/** One tick of the cron builds every version; the day's copy has nothing to copy yet. */
async function keepVersions() {
  const sql = `update source_stats set first_fetched_at = '${BEGAN}'`
  await ask('/__sql', 'app-0', { method: 'POST', body: sql })
  const answer = await (await ask('/__cron', 'app-0', { signal: undefined })).text()
  const { payloads = {} } = JSON.parse(answer) as {
    payloads?: Record<string, { kept?: { at: string[] } }>
  }
  const sizes = Object.entries(payloads).map(([name, p]) => `${name} ${p.kept?.at.length ?? 0}`)
  console.info(`versions kept: ${sizes.join(', ')}`)
  if (sizes.length === 0) fail(`the tick kept no versions: ${answer.slice(0, 200)}`)
}

/** The route files that take `as_of`, each asked for a past day. */
async function pastReads() {
  const index = { '/api/prices/[key]': '/api/prices/model:xai:grok-4.5:standard' }
  let asked = 0
  for (const route of getRoutes()) {
    const file = [
      ...new Bun.Glob(`layers/*/server${route}.get.ts`.replace(/[[\]]/g, '\\$&')).scanSync({
        cwd: ROOT,
        dot: true,
      }),
    ][0]
    if (!file || !readFileSync(resolve(ROOT, file), 'utf8').includes('asOf: true')) continue
    const path = index[route as keyof typeof index] ?? route
    await stats(isolates)
    const response = await ask(`${path}?${AS_OF}`, 'app-1')
    const body = await response.text()
    // The fixtures were fetched just now, so no SKU was known then.
    const unknown = route === '/api/prices/[key]' && response.status === 404
    if (!unknown && (response.status !== 200 || !body.includes('"point_in_time"'))) {
      fail(`${route} with as_of answered ${response.status}: ${body.slice(0, 200)}`)
    }
    asked++
    await noD1(`${route} with as_of`)
  }
  if (asked === 0) fail('no route was asked with as_of')
  console.info(`${asked} routes asked with as_of`)
}

const MCP_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  'mcp-protocol-version': '2025-06-18',
}
/** A tool that needs an argument, and get_status, which reports migrations as they are now. */
const MCP_ARGS: Record<string, object> = {
  get_alert: { id: '0'.repeat(64) },
  get_price_history: { key: 'model:xai:grok-4.5:standard' },
}
const MCP_EXEMPT = new Set(['get_status'])

async function mcpTools() {
  const rpc = async (method: string, params: object) => {
    const response = await ask('/mcp', 'app-1', {
      method: 'POST',
      headers: MCP_HEADERS,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    return (await response.json()) as { result?: { tools?: { name: string }[] }; error?: unknown }
  }
  const tools = (await rpc('tools/list', {})).result?.tools ?? []
  if (tools.length === 0) fail('/mcp listed no tools')
  await noD1('/mcp tools/list')
  for (const { name } of tools.filter((t) => !MCP_EXEMPT.has(t.name))) {
    const { error } = await rpc('tools/call', { name, arguments: MCP_ARGS[name] ?? {} })
    if (error) fail(`/mcp ${name} answered ${JSON.stringify(error)}`)
    await noD1(`/mcp ${name}`)
  }
  console.info(`${tools.length} MCP tools asked`)
}

// ---- 5. exports around the gate ----------------------------------------------

async function aroundTheGate() {
  for (const route of getRoutes().filter((r) => EXPORT.test(r) && !(r in EXEMPT))) {
    const path = pathOf(route)
    if (!path) continue
    await stats(['closed'])
    await (await ask(path, 'closed')).arrayBuffer()
    const { statements } = await stats(['closed'])
    const loose = statements.filter(({ sql }) => !isStamp(sql) && !isLimiter(sql))
    if (loose.length > 0) {
      fail(
        `${route} read D1 around the compute gate (${loose.length} statements), e.g.\n      ${loose[0]!.sql.slice(0, 200)}`,
      )
    }
  }
  // An export has no published file to fall back on, so it has to say when to come back.
  const refused = await ask('/export/alerts.json', 'closed')
  const answer = await refused.text()
  if (refused.status !== 429 || !refused.headers.get('retry-after')) {
    fail(
      `/export/alerts.json answered ${refused.status}, not a 429 with a Retry-After: ${answer.slice(0, 200)}`,
    )
  }
}

// ---- 6. a crawl of the exports ----------------------------------------------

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

// ---- 4. bursts --------------------------------------------------------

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
    // Twice over, so different isolates want the same files in the same second.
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
  // What a render does behind its answer counts too.
  await Bun.sleep(1_000)
  console.info(`${name}: ${PAGES.length * 2} pages`)
  await noD1(name)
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
  await unpublished()
  await publish('first publish')
  await publicReads()
  await mcpTools()
  step('public reads asked')
  await keepVersions()
  step('versions kept')
  await pastReads()
  await burst('burst')
  const moved = await ask('/__sql', 'app-0', { method: 'POST', body: MOVE_STAMP })
  if (!moved.ok) throw new Error(`could not move the stamp: ${await moved.text()}`)
  await publish('publish after a poll')
  await burst('burst after a poll')
  await aroundTheGate()
  await crawlExports()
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
  console.error('\nSee .claude/docs/gotchas.md › the read path.\n')
  process.exit(1)
}
