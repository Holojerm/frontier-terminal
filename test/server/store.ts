// A local store as the built Worker reads it: the real migrations, applied by wrangler,
// and rows from the committed fixtures (fill.ts, in its own process so its memory is gone
// before the server boots). For the browser suites (start.ts) and `bun run load:check`.

import { rmSync } from 'node:fs'

/** Runs a step to completion, showing its log only if it fails. */
async function quietly(cmd: string[], cwd?: string) {
  const child = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  const [code, out, err] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  if (code === 0) return
  console.error(`${out}${err}`.slice(-4000))
  throw new Error(`${cmd.join(' ')} exited ${code}`)
}

/** Replaces `store` (an absolute path) with a fresh one. Needs `.output`. */
export async function freshStore(store: string): Promise<void> {
  rmSync(store, { recursive: true, force: true })
  // From .output, as `deploy:ci` runs wrangler, so it reads the build's own wrangler.json.
  await quietly(
    ['bunx', 'wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', store],
    '.output',
  )
  await quietly([
    'bun',
    '--tsconfig-override=.nuxt/tsconfig.server.json',
    'run',
    'test/server/fill.ts',
    store,
  ])
}
