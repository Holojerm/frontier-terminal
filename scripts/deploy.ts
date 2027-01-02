// Deploys the build in .output so that its published files exist before anyone reads them.
// Run by `bun run deploy:ci` after the migrations, and by `bun run deploy`.
//
// Readers are served files from R2 (layers/core/server/utils/published.ts), kept per payload
// epoch. A build that changed a query has a new epoch and no files, so `wrangler deploy`
// would put it live with nothing to serve. Instead:
//
//   1. upload the build as a version, which takes no traffic;
//   2. deploy it at 0% beside the live one, so a request can name it;
//   3. ask it, by name, to publish its files;
//   4. give it all the traffic, then apply the crons, routes and queue consumers, which a
//      version does not carry.
//
// If 2 or 3 fails, the live version keeps all the traffic and the deploy is red. A Durable
// Object migration cannot be uploaded as a version: wrangler refuses it, and says to run
// `wrangler deploy` by hand.

import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import manifest from '../fleet.json'
import { liveVersion, overrideHeader, publishAnswer, uploadedVersion } from './lib/deploy-versions'

const origin = (manifest.urls?.prod ?? '').replace(/\/$/, '')
const worker = ((await Bun.file('.output/server/wrangler.json').json()) as { name: string }).name

/**
 * The publish runs wherever this request enters Cloudflare, and every trip to D1 is from there:
 * the first deploy to do this took over four minutes (2027-01-02).
 */
const PUBLISH_DEADLINE_MS = 12 * 60_000

function wrangler(args: string[], env: Record<string, string> = {}, quiet = false): string {
  const proc = Bun.spawnSync(['bunx', 'wrangler', '--cwd', '.output', ...args], {
    stdout: 'pipe',
    stderr: 'inherit',
    env: { ...process.env, ...env },
  })
  const out = proc.stdout.toString()
  if (!quiet) console.info(out)
  if (proc.exitCode !== 0) throw new Error(`wrangler ${args.join(' ')} exited ${proc.exitCode}`)
  return out
}

const give = (...shares: [version: string, percentage: number][]) =>
  wrangler(['versions', 'deploy', ...shares.map(([v, p]) => `${v}@${p}%`), '--yes'])

function buildSha(): string {
  const fromCi = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA
  return fromCi ?? Bun.spawnSync(['git', 'rev-parse', 'HEAD']).stdout.toString().trim()
}

async function publishFrom(version: string): Promise<void> {
  const build = buildSha()
  const deadline = Date.now() + PUBLISH_DEADLINE_MS
  let last = ''
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${origin}/api/publish`, {
        method: 'POST',
        headers: { 'user-agent': 'deploy (Workers Builds)', ...overrideHeader(worker, version) },
        signal: AbortSignal.timeout(deadline - Date.now()),
      })
      last = `HTTP ${response.status}: ${(await response.text()).slice(0, 500)}`
      const answer = response.ok
        ? publishAnswer(JSON.parse(last.slice(last.indexOf('{'))), build)
        : 'wait'
      if (answer === 'done') return
    } catch (error) {
      last = String(error)
    }
    await Bun.sleep(5_000)
  }
  throw new Error(`the new version did not publish its files. Its last answer: ${last}`)
}

const live = liveVersion(wrangler(['deployments', 'status', '--json'], {}, true))
if (!live) {
  console.error(
    'deploy failed — no single live version to keep serving while the new one publishes',
  )
  process.exit(1)
}
const output = join(mkdtempSync(join(tmpdir(), 'deploy-')), 'wrangler.jsonl')
wrangler(['versions', 'upload'], { WRANGLER_OUTPUT_FILE_PATH: output })
const next = uploadedVersion(readFileSync(output, 'utf8'))
if (!next) throw new Error('wrangler versions upload named no version')

try {
  give([next, 0], [live, 100])
  const started = Date.now()
  await publishFrom(next)
  console.info(`published in ${Math.round((Date.now() - started) / 1000)}s`)
} catch (error) {
  console.error(`\ndeploy failed — ${error instanceof Error ? error.message : String(error)}`)
  console.error('\n  The previous version keeps all the traffic.\n')
  give([live, 100])
  process.exit(1)
}
give([next, 100])
wrangler(['triggers', 'deploy'])
