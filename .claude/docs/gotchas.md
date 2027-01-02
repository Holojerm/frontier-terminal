# Gotchas: silent failure modes

Failures this repo has hit that produce **no error**: wrong-file databases, migrations that never run, empty sitemaps, rate limiters that do nothing. If something appears to work but produces no output, the answer is probably here.

> **Load this when:** debugging anything that fails quietly, touching D1/migrations/deploy config, adding a cron task or a custom `definePageMeta` key, or working in a git worktree.
> Canonical index: [AGENTS.md](../../AGENTS.md).

---

## Local D1 lives in two places — only one is real

NuxtHub serves the dev DB from `.data/db/sqlite.db`. Wrangler's own local D1 sandbox lives at
`.wrangler/state/v3/d1/`. Migrations applied with `bun run db:migrate` and writes with
`wrangler d1 execute --local` land in the **wrangler** path, which the dev server does not read.
Anything that writes to the local dev DB from outside the app opens the NuxtHub path directly
with `bun:sqlite`. The two only converge in production.

An empty local DB is normal on a fresh checkout, and it hides bugs. Filling it is in
[`local-data.md`](local-data.md).

## NuxtHub applies dev migrations in directory order — patched to sort

NuxtHub (0.10.8 through 0.10.15, the latest checked) lists `.data/db/migrations/` with no sort,
and on APFS directory order is not name order. A fresh `.data/db/sqlite.db` on a Mac ran `0018`
before `0000`, failed (`no such table: entitlements`), and every data route returned 503
"Database unavailable". `patches/@nuxthub%2Fcore@0.10.15.patch` (bun's `patchedDependencies`)
sorts the list by name, the order drizzle-kit numbers them. Production is unaffected:
`wrangler d1 migrations apply` sorts its own list.

When upgrading NuxtHub, `bun install` does not fail on the stale patch: it prints one
`no longer applies` warning and drops the entry from `bun.lock`, so the bug comes back with CI
green. `bun run patches:check` (part of `bun run ci`) fails when a `patchedDependencies` key
names a version that isn't the one installed. Re-cut it with `bun patch @nuxthub/core` (unless
upstream sorts by then) and check `bun.lock` still has a `patchedDependencies` entry. A DB
already broken this way is easiest rebuilt: move `.data/db/sqlite.db` aside and start `bun dev`.

## NuxtHub splits dev migrations itself — patched to read `CASE … END` in triggers

`bun dev` does not hand SQLite a migration whole: NuxtHub's `splitSqlQueries` cuts it at every
`;` outside a trigger's `BEGIN … END`. Unpatched it counts any `END` as the trigger's own, so a
trigger body with a `CASE … END` (0089's `ranking_days_*`) is cut at its next `;` and a fresh
local DB stops there with `SQLITE_ERROR: incomplete input`. Remote D1 sends the file whole and
never sees it. The same patch file counts `CASE` as an opener. `bun run migrations:check` splits
every migration with NuxtHub's own function and applies them in order to an in-memory database,
so a hand-written trigger the splitter misreads fails CI, not the next worktree.

## Production D1 is migrated only by `deploy:ci`

Locally this is invisible: NuxtHub's dev plugin (`applyMigrationsDuringDev`) applies
`server/db/migrations/` to `.data/db/sqlite.db` on every dev boot. Production has no equivalent.

`wrangler deploy` does not apply D1 migrations, and NuxtHub's `applyMigrationsDuringBuild` step
runs against the **libsql driver's local file on the build machine** (`hub.db` resolves to
`sqlite`/`libsql` here, not the `d1` driver), so it never touches the remote database. The
`.sql` files are copied into `.output/server/db/migrations/` and the generated `wrangler.json`
points `migrations_dir` at them, but nothing runs them. A deploy that adds a table ships a
Worker querying a table that does not exist, and it shows up as a 500 on a route that worked in
dev.

Workers Builds closes the gap with its deploy command, `bun run deploy:ci`: it runs
`deploy:secrets` (holds the deploy while the Worker lacks a secret `fleet.json` › `secrets`
names), `db:migrate:remote`, then `scripts/deploy.ts`, so the schema lands before the
code that needs it. Add a new required secret to `fleet.json` › `secrets` in the same commit that
starts reading it, and put it on the Worker before that commit merges, or the deploy is held.
Three consequences:

- The build token needs **D1 Edit**. The token Workers Builds generates has only Workers
  Scripts, KV, R2 and Routes permissions. Without D1 Edit the migrate step fails and the deploy
  never runs. The app keeps serving the previous build, and `deploy_drift` reports it.
- Migrations must be **expand-only**: add tables and nullable or defaulted columns. The
  previous build serves traffic between the migrate step and the deploy, and serves everything
  if the deploy fails. Drop or rename only in a later release, once no deployed code reads the
  old shape.
- Stay on one `migrations_table`. The script reads the root `wrangler.toml`, which sets none,
  so it tracks state in wrangler's default `d1_migrations`; the generated
  `.output/server/wrangler.json` names `_hub_migrations`. Alternating makes each think nothing
  has been applied.

A manual `bun run deploy` still skips migrations. Run this yourself after one:

```bash
bun run db:migrate:remote
```

`GET /api/status` (public) reports the gap: `migrations.pending` lists every migration in the
repo that the deployed database has not applied. The portfolio dashboard polls it, and it is
the quickest check by hand after a deploy:
`curl https://frontierterm.com/api/status | jq .migrations` (see [fleet.md](fleet.md)).

## An index existing does not mean D1 uses it

D1 keeps no planner statistics, so SQLite picks an index by rule of thumb, and an `ORDER BY`
can win over a more selective seek. The coverage query read 13k rows a call because two "newest
row of this source" subqueries seeked on the instant alone, where a tick starts every source at
once. Nothing fails: the rows are right, the bill and the latency are not.

- Read the plan and the cost on production, not locally (local `ANALYZE` data changes the
  choice): `bunx wrangler d1 execute frontier-terminal-db --remote --json --command
  "explain query plan …"`, then run the statement and read `meta.rows_read`.
- `bunx wrangler d1 insights frontier-terminal-db --sort-by=reads --time-period=1d` ranks what
  production runs by rows read.
- Name the index (`indexed by <name>`) where the choice matters. A partial index is used only by
  a query that repeats its `WHERE` (`READ_RUN_STATUSES`), an expression index only by the same
  expression with the same literal. `layers/core/test/query-plans.test.ts` holds those plans.
- drizzle-kit writes an expression index wrong (it quotes the expression as column names):
  correct that statement in the generated migration by hand.

## NuxtHub rewrites the generated wrangler config

`wrangler.toml` is an input, not the deployed config. `nuxt build` writes
`.output/server/wrangler.json` and wrangler deploys that. Nitro copies `wrangler.toml` into it
verbatim (bindings, `[triggers]` and `[[ratelimits]]` all survive), then `@nuxthub/core`
rewrites the file on Nuxt's `close` hook (`processWranglerConfigFile`), deleting any `env` key.
This repo has a single environment, so nothing is lost. If one is ever added, it is selected at
**build** time (`CLOUDFLARE_ENV=<name>`), not with `wrangler --env`, because the generated file
has no environments by the time wrangler reads it.

## A cron task needs the same string in two files

`nitro.scheduledTasks` (nuxt.config.ts) maps a cron expression to task names; `[triggers] crons`
(wrangler.toml) tells Cloudflare when to fire. The join is an **exact string match** on the
expression, so `"0 4 * * *"` and `"0 04 * * *"` are different keys: Cloudflare wakes the Worker,
`runCronTasks` finds nothing, and the handler returns success with no log line. If a task never
runs, compare those two strings first.

`bun run crons:check` (in `bun run ci`) compares them both ways, and fails when a scheduled task
name has no file under `server/tasks/`. Keep the map declared once as `SCHEDULED_TASKS` at the
top of `nuxt.config.ts`, handed to both `nitro.scheduledTasks` and `runtimeConfig.scheduledTasks`
(what `/api/status` reports).

A correctly wired task can still stop: the cron stops firing, the run is killed at the CPU
limit, or it throws every tick. So every task file ends in `export default withHeartbeat(task)`
(`layers/core/server/utils/task-heartbeat.ts`), which records each run in `task_heartbeats`, and
the freshness checks in `ops:watch` spool `task_silent` when a task has not completed in one
missed run plus half an interval (`layers/core/server/utils/freshness.ts`).
`layers/terminal/test/freshness.test.ts` fails the build on a task file without it. A task that
cannot carry the wrapper (one in a vendored layer) gets a check of its own in
`TASK_CHECK_OVERRIDES`, with the reason.

No custom Worker entry is needed for a background job: the `cloudflare_module` preset already
exports `scheduled()` (which calls `runCronTasks` when `nitro.experimental.tasks` is on) and
`queue()` (which dispatches the `cloudflare:queue` Nitro hook), plus `email`, `tail` and
`trace`. Hook them from `server/plugins/`. Don't hand-write an entry that re-exports `fetch`: it
rots the next time Nitro changes one of them.

Nitro **skips scheduled tasks under vitest** (`isTest` in its task runtime). Put the logic in a
`server/utils/` function that takes `db` (and any binding it needs) as an argument and test
that, as `server/utils/ops.ts` does. A test driving the task wrapper tests the shim.

Anything a sweep filters on needs an **index**. A `LIMIT` bounds rows deleted, not rows
examined, so an unindexed predicate full-scans the table every tick and slows as the table
grows. That is why `ops_events` is pruned by `created_at`, which every read of it filters on.

## A D1 fault no longer shows as a 503 when the route has a last good payload

While D1 refuses reads, a payload route answers 200 with the last payload a compute stored for
it (`layers/core/server/utils/terminal-cache.ts` › `freshOrLastGood`), up to
`TERMINAL_CACHE_TTL_SECONDS` old. The response is `no-store`, carries `x-payload-stale: <as_of>`,
and a page rendered from one is marked `x-render-degraded`, so neither the HTML cache nor the
cache warm keeps it. The page's amber notice is fed by the render's context on the server and
by that header in the browser (`layers/core/app/plugins/stale-payloads.client.ts` wraps
`globalThis.fetch`, since a plugin cannot replace the `$fetch` that `useFetch` calls). There is no 5xx, so the error plugin spools nothing; `terminalPayload` spools
`stale_payload_served` itself, at most one row per isolate per ten minutes with the count since
the last (`layers/core/server/utils/stale-report.ts`). Anything reported while D1 is failing,
this and a D1-caused 5xx, goes to KV first (`ops-spool.ts`) and reaches `ops_events` at the next
half-hourly `ops:watch`, dated when it happened: an insert sent then would be refused too. Every
stale answer is also logged under that name (with
the route) in Workers logs. Its usual cause is a query that scans a table on every request:
`bunx wrangler d1 insights frontier-terminal-db --sort-by=reads --time-period=1d` ranks them, and
a cache stamp over a whole table reads `row_counts` through `countedStamp`, never `count(*)`. A route with no entry left still
answers `503 Database unavailable`. A point-in-time (`as_of`) request never falls back.

The same payload also answers a plain cache miss in the 90 seconds after an isolate first sees a
new stamp (`STAND_IN_WINDOW_MS`), when one stored in the last 20 minutes exists: a poll orphans
every entry at once, and until 2026-12-09 every reader in those seconds was a recompute. The
response is marked the same way (`no-store`, `x-payload-stale`, the page's notice, a render the
HTML cache does not keep) and this stamp's payload is computed behind the response, two at a time
(`BACKGROUND_SLOTS`). It logs `previous_payload_served` and spools
nothing. The cache warm's renders send `x-cache-warm` and always compute. So a page that shows
the notice right after a poll is not a fault; `stale_payload_served` in the spool is.

**Notices all day mean the stamp moves too often**, not that D1 is slow. Count `source_runs` and
`judge_runs` per hour. On 2026-12-28 the judge ran 8 to 9 times an hour for a class-map cell it
could never fill, each run moved the stamp, and the share of loads with old panels doubled. So
the stamp reads `judge_runs.changed_at`, null on a run that changed nothing, and a cell is
offered `MAX_ASKS` times per page text (`class-map.ts`). A new judge review needs its own way to
record "nothing found", or it is offered, and paid for, on every run.

The pointer to a route's last payload is keyed on the payload epoch, a hash of every tracked
file outside `app/`, the tests, the docs and `public/` (`nuxt.config.ts` › `payloadEpoch`), so it
survives a deploy that changed none of them. A server file must never import from an `app/`
directory, or two builds with one epoch could compute different payloads
(`layers/core/test/payload-epoch.test.ts`).

## The D1 read path is bounded, and `load:check` fails what goes around it

D1 runs one query at a time and answers "overloaded" to everyone once a burst has used too much of
it in ten seconds (#744). Seven things keep a burst of requests small, whatever its size:

- **The compute gate** (`compute-gate.ts`): a payload is computed only with a lease from one
  Durable Object (`COMPUTE_GATE`), six at a time for the whole site and one per cache key. A caller
  that waits 8 seconds is refused and serves its last good payload. After an overload the gate
  refuses everything for 5 seconds; nothing is retried.
- **Export slots** (`compute-gate-client.ts` › `gatedExportRead`): `/export` streams tables and caches
  nothing, so each page it reads takes one of two slots the same object keeps for exports. With none
  free in 8 seconds the file is a 429, and during an overload a 503, both with `Retry-After` and
  logged as `export_refused`. The per-minute export caps don't stand in for this: they count in D1,
  so they fail open when it is down, and 35 files in four seconds is under them.
- **Kept stamps** (`terminal-cache.ts` › `STAMP_KEEP_MS`): an isolate reads each cache stamp from
  D1 at most every 5 seconds, so a page can trail a poll by that much. Code that has just written
  and must see it calls `forgetStamps()`, as the cache warm does.
- **Kept source lookups** (`source-lookups.ts`): the gate stops one key being computed twice, not
  a crawl of keys whose computes all ask the same thing. The per-source reads behind every
  `/prices/<key>` are kept in the isolate until `source_stats` counts another snapshot or run
  (#1170). Never key such a copy on the poll stamp: it stops moving at a tick's first source.
- **Kept alert repeats** (`stored-repeats.ts` › `keptRepeatIds`): which alerts repeat another is
  ranked over the whole log, and every alerts payload asks. The isolate keeps the answer until
  another alert is stored. An as-of request still reads its own.
- **In-process calls keep the platform** (`in-process.ts`): Nuxt builds a page's own API requests
  with no `runtime` and no `waitUntil`. Without the plugin the rate limiter silently falls back to
  a D1 write per call, and every `event.waitUntil(…)` in a render is dropped.
- **Failure reports go to KV** (previous section).

A compute is only as quick as its round trips to D1: 60 to 130 ms each from a Worker, whatever the
query costs. Never loop over chunks of ids in a payload's query, which grows with the store: use
`inIds()` (`pipeline-store.ts`) or a join. `/api/reported` made 78 calls in turn, held its key for
15 seconds and had every other page that needed it refused (#1151). `compute_slow` in Workers logs
names a route whose compute passes 4 seconds.

A new route gets all of it from `serveTerminal()`, or from `terminalPayload()` with
`requestOptions(event)`. Never query D1 in a handler outside them. `bun run load:check` (in
`bun run ci`, after the build) runs the built Worker in several isolates, asks every GET route with
the gate shut, and fails on any that still reads D1; then it replays a cold burst and a burst after
a poll against a budget of statements. A route that has to read D1 itself goes in its `EXEMPT`
list with the reason.

If it regresses in production: `stale_payload_served` in the spool, `compute_gate_unreachable` or
`rate_limit_unavailable` in Workers logs, or `insert into "rate_limits"` back at the top of
`bunx wrangler d1 insights frontier-terminal-db --sort-by=count --time-period=1d`.

## The dev server caches its DB connection — external writes need a restart

A `bun:sqlite` write to `.data/db/sqlite.db` lands in the file, but a running dev server keeps
its own libsql connection and keeps returning the old rows. Write before starting the dev
server, or restart it (or touch `nuxt.config.ts`) after writing. Don't debug the query.

## With no `node` on the PATH, `nuxt dev` silently runs under Bun — and SSR breaks

The `nuxt` bin's shebang asks for Node. On a machine with only Bun, `bun run dev:app` and the
Playwright suites' web server run `nuxt dev` on Bun itself, with no warning. CI never does: the
browser-suites workflow runs `actions/setup-node` from `.node-version`.

Under Bun, every page that renders a component importing `zod` (the subscribe form, through
`layers/alerts/shared/utils/subscribe.ts`) returns 500:
`undefined is not an object (evaluating '__vite_ssr_import_N__.z.object')`. Vite externalizes
`zod`; Bun answers `true` to `'__esModule' in ns` for zod's ESM namespace, so vite-node swaps
the module for its default export, the `z` namespace, which lacks `z` itself. The error text is
JavaScriptCore's, not V8's: that is the tell that Node is not what is running.

Fix the environment, not the app: install the Node that `.node-version` names
(`mise use -g node@24`). `which node` should print a path before you trust a local browser run.
`vite.ssr.noExternal: ['zod']` makes the pages render under Bun, but it works around an
environment CI does not have. Don't commit it.

## An auto-import that typechecks can still be missing at runtime

Nuxt writes every auto-imported name to `.nuxt/types/server-imports.d.ts` (server) and
`.nuxt/imports.d.ts` (app), and the typecheck reads those lists. Injection is a separate step:
unimport scans each file it transforms for the names it uses and adds their imports. NuxtHub's
`db`, `kv` and `blob` go through the same `addServerImports` path as our own utils. A
`ReferenceError: x is not defined` with a green typecheck has one of three causes:

- **Stale `.nuxt`.** A util was added, renamed or moved since the last `nuxt prepare`, dev or
  build. Run `bunx nuxt prepare`. vitest and `globals:check` read the same lists
  (`scripts/lib/auto-imports.ts`), so they go stale with it. vitest also keeps each file's
  transformed code on disk, keyed by the file's content, so a file transformed before the
  `nuxt prepare` keeps failing after it. Clear it with `bunx vitest --clearCache`.
- **The file runs outside Nitro and Vite.** bun scripts, drizzle-kit, NuxtHub's schema bundler,
  `nuxt.config` and the Playwright suites inject nothing. Those files, and every file they
  import, keep explicit imports. `autoimports:check` follows the imports from `scripts/*.ts`,
  `test/server/`, the Playwright suites and their config, and fails on a bare read (#890's
  `utcDay` failed the merge queue's fixture fill).
- **unimport's scan missed the name.** It matches with regexes, and Nitro runs it on the
  TypeScript source, before esbuild. A name used only in a cast (`z.enum(LABS as [LabId])`),
  only after a division (`D1_MAX_BOUND_PARAMS / COLUMNS`, read as a regex literal) or only
  inside a template literal's `${}` is not seen, and a module-level destructuring of the same
  name (`const { kv } = …`) hides it for the whole file. vitest scans the JavaScript after
  esbuild, so a cast passes there and fails only in the build. Keep the import where a name is
  used like that.

When an auto-import sits on a path that fails open (such as `kv`/`db` in
`server/utils/rate-limit.ts`), check the running logs, not just the type checker.

## A logged 404 pages the owner

Workers Issues files every `console.error` line as an issue, and the fleet dashboard mails it as
Critical, so a crawler asking for a stale alert id must not log. On Nitro 3 only an `unhandled`
error is printed (h3 `prepareResponse`); a `createError({ statusCode: 404, fatal: true })` is not.
To check after an upgrade, serve a build (`npx wrangler --cwd .output dev`), request
a missing slug, and look for an error line.

## Custom `definePageMeta` keys need two opt-ins, and fail silently without them

`sitemap.xml` and `llms.txt` are built from `definePageMeta({ publicPage: … })`, collected by a
hook in `nuxt.config.ts`. Getting any of these wrong produces an **empty sitemap**, not an error:

1. **`experimental.extraPageMetaExtractionKeys: ['publicPage']`.** Nuxt's build-time
   `definePageMeta` scanner only extracts a fixed allowlist (`name`, `path`, `middleware`, …).
   Without this, a custom key is replaced with a `__nuxt_dynamic_meta_key` marker and the hook
   sees every page as unmarked.
2. **Collect in `pages:resolved`, not `pages:extend`.** Extraction happens between the two
   hooks. In `pages:extend`, `page.meta` is still `null` for every page.
3. **Write to the Nitro instance too.** Nitro is already initialised by `pages:resolved`, so
   `nuxt.options.runtimeConfig` alone is too late; `useNitro().options.runtimeConfig` is what
   ends up in the bundle. `nuxt.config.ts` sets both.

Values must be JSON-serializable literals. An interpolated string or a referenced constant
fails `isSerializable` and is dropped the same way.

## `nuxt typecheck` checks `server/` only when the root tsconfig is solution-style

Nuxt 4 generates four projects (`.nuxt/tsconfig.app.json`, `.server.json`, `.shared.json`,
`.node.json`). `nuxt typecheck`, and the checker inside `nuxt dev` and `nuxt build`, run
`vue-tsc -b` over all four only when the root `tsconfig.json` has `references`, `"files": []`
and no `include`. The legacy `"extends": "./.nuxt/tsconfig.json"` excludes `server/**`, so
nothing under `server/` or `layers/*/server/` is typechecked and the gate stays green.

- Keep the root `tsconfig.json` as it is. Compiler options go in `nuxt.config.ts` ›
  `typescript.tsConfig`; set in the root file they reach no project.
- A removed auto-import is `TS2304` in the gate. That does not cover a name that typechecks but
  is not injected (the gotcha above), and nothing typechecks `test/` or `scripts/`.

## NuxtUI v4 needs an explicit CSS entry

`app/assets/css/main.css` must contain `@import "tailwindcss"; @import "@nuxt/ui";` and be
listed under `css:` in `nuxt.config.ts`. Without it, NuxtUI's generated theme (`.nuxt/ui.css`)
isn't bundled, and pages render in browser default fonts and colors with no Tailwind utilities.
Don't remove either piece.

## Parallel agent worktrees are supported — keep them that way

Agents can work in isolated git worktrees under `.claude/worktrees/<name>` (gitignored), several
at once. Everything in `bun run ci` is scoped to the checkout it runs in, so a sibling worktree
full of half-finished or deleted code cannot contaminate your run. That is easy to break, and
the breakage is confusing, not loud.

How each gate stays scoped (match this when you add a gate):

| Gate | Why a sibling worktree can't reach it |
| --- | --- |
| `lint` | `.oxlintrc.json` › `ignorePatterns` lists `.claude/**` |
| `design:check` / `seo:check` / `brand:check` | Walk `ROOT/app`, each layer's `app/`, and fixed root-relative asset paths |
| `copy:check` | Walks `ROOT/app`, `ROOT/shared` and each layer's `app/`, `shared/` and `server/export-tables/`; reads `sources.yaml` and `copy.baseline.json` at `ROOT` |
| `gaps:check` | Walks `ROOT/app`, `ROOT/shared`, `ROOT/server` and each layer's `app/`, `shared/` and `server/`; reads `gaps.baseline.json` at `ROOT` |
| `globals:check` | Walks `ROOT/server` and `ROOT/layers/*/server` |
| `autoimports:check` | Starts from `scripts/`, `test/server/`, `test/a11y/`, `test/csp/` and `playwright.config.ts` under `ROOT`; resolves imports inside the checkout |
| `test` | `vitest.config.ts` › `include` is `test/**`, `server/**` and `layers/*/test/**`, relative to the checkout |
| `typecheck` | The root `tsconfig.json` has no files of its own, and Nuxt's generated `.nuxt/tsconfig.*` use scoped includes (`../app/**/*`, `../server/**/*`), not a root glob |
| `test:a11y` | Per-checkout port (see below) |
| `build` | Nuxt only reads `app/`, `server/`, `shared/` and `layers/` |

Three rules, each one because something broke it:

1. **A gate takes its scan root from the checkout**: not a walk upward, not a bare `**/*` glob.
2. **A gate that binds a port derives it** via `scripts/worktree-port.ts`. Never hardcode one.
3. **A gate never writes to a tracked file.** `nuxt-mcp` rewrites `.mcp.json` with the live dev
   server URL on every boot. Two guards: the rewrite is off whenever `NUXT_DEVTOOLS=false`
   (`nuxt.config.ts` › `modules`), which is the automated case, and `.mcp.json` is untracked
   (`.mcp.json.example` is the shared copy), so the rewrite has nothing to dirty even when it
   runs.

## `bun dev` gets a per-worktree hostname

`bun dev` runs `scripts/dev.ts`, which hands portless an explicit hostname: the bare configured
name in the main checkout (`my-app.localhost`), and `<worktree-dir>.my-app.localhost` in a
linked worktree. It prints the host on startup.

portless's own worktree prefix comes from the **branch**, and a branch is not a unique key for a
worktree: a worktree on `main` or a detached HEAD gets the main checkout's host, and
`feat/pricing` and `claude/pricing` share one, all silently. The worktree directory is unique (git won't create two worktrees at one path) and doesn't change
when you switch branches, so the URL stays stable.

`scripts/dev.ts` uses the positional `portless <name> <cmd>` form, which takes the name verbatim.
`portless run --name` would stack its branch prefix on top, and the hostname would move every
time the branch did. `bun dev:app` bypasses the proxy entirely.

**An agent session can't start the proxy.** When it isn't running, portless wants `sudo` to
bind 443, and a shell with no TTY can't answer the prompt, so `bun dev` exits with "Proxy is
not running and no TTY is available for sudo". Use `bunx nuxt dev --port <n>` with a port of
your own (`bun dev:app` assumes 3000, which another checkout may hold). For Playwright scripts
against `nuxt dev`, wait on `load` and a selector: with devtools on, the HMR websocket keeps
`networkidle` from ever firing.

## A deploy publishes its files before it takes traffic

Published payloads are kept per payload epoch (`nuxt.config.ts` › `payloadEpoch`), so a build that
changed a query starts with no files. `scripts/deploy.ts` uploads the build as a version, deploys it
at 0%, asks that version by name (`Cloudflare-Workers-Version-Overrides`) to `POST /api/publish`,
and only then gives it the traffic. If publishing fails, the old version keeps serving and the
deploy is red: read its last answer in the build log, and the `published` line in Workers Logs.

- `wrangler deploy` by hand skips this, and puts a new epoch live with nothing published. Use
  `bun run deploy`.
- A Durable Object migration can't be uploaded as a version, so wrangler refuses it. Ship the
  migration alone with `bunx wrangler --cwd .output deploy`, in a build that changes no query.
- Crons, routes and queue consumers are not part of a version; the script's last step,
  `wrangler triggers deploy`, applies them.

## Workers Builds: dashboard Worker name must match `wrangler.toml`

CI/CD runs on Cloudflare Workers Builds (repo connected in the dashboard under Worker → Settings
→ Build). The Worker's name in the dashboard must match `name` in the root `wrangler.toml`, or
every build fails before it starts. Build settings live in the dashboard, not in the repo: build
command `bun run ci`, deploy command `bun run deploy:ci` (migrates production D1, then deploys;
needs D1 Edit on the build token, see above).

**A build that fails to start is not retried.** "Build failed to initialize and was timed out"
means the build environment never came up, and production stays on the previous commit.
`deploy_drift` (`layers/reliability/server/pipeline/deploy-watch.ts`) reports it once main has
been ahead of `/api/status` → `build.sha` for one tick. To retry without an empty commit, start a
build on the `main` trigger with the **full** sha. A short sha fails at clone with "error
occurred while fetching repository":

```bash
cf builds triggers list --external-script-id "$(cf workers scripts search --name frontier-terminal | jq -r '.[0].id')"
cf builds create <main-trigger-uuid> --body "{\"branch\":\"main\",\"commit_hash\":\"$(git rev-parse origin/main)\"}"
cf builds logs get <build-uuid>
```

## Production can break with CI green — four ways it has, and the guard for each

Dev, vitest, typecheck and the build pass each one.

| Failure | Cause | Guard |
| --- | --- | --- |
| A cron invocation runs out of memory | google-careers (~20 MB) joined the six-hourly survey; the tick died `exceededMemory` and lost every source it had not recorded | `layers/terminal/test/pipeline/payload-budget.test.ts`, in `bun run test` |
| The `*/5` cron runs out of memory on the hour | a judge run or a deploy moved the cache key after the :54 warm, so the :00 tick re-rendered every page beside the survey; it surfaced as "Select from … failed" Workers issues, not as a memory error | `layers/core/test/cache-warm.test.ts` (the half-hour ticks leave the warm to their poll) |
| A deploy is refused | `crypto.randomUUID()` called at module load, through a factory's default parameter; Cloudflare rejected the deploy (error 10021) and production stayed on the previous commit | `bun run globals:check`, in `bun run ci` |
| The deploy lands broken, or never lands | nothing on GitHub turns red for a refused deploy | `.github/workflows/post-deploy-smoke.yml` runs `bun run smoke` after every push to main |

**Payload budget.** The test sizes every source each cron invocation fetches (the poll lanes in
`scopes.ts`, the derived families at their production counts, and the survey's recipes) from
`fixtures/manifest.json` › `raw_bytes`, or `raw_bytes:` on a sources.yaml entry with no
fixture. It fails when a source over 16 MiB shares a lane, or a lane totals over 112 MiB; the
test's header gives the evidence for both numbers. The survey sits at ~109 MiB, so its next big
source needs a lane of its own: a scope, a task, and a cron string in both files. Sizes are as
recorded, so recapturing a grown fixture is what lets the gate see upstream growth.

**Module load.** Workers run each module's top level once, in global scope, and refuse random
values, timers and I/O there; the clock reads 1970 there instead. `globals:check` parses
`server/` and `layers/*/server/` and flags `crypto.randomUUID`, `crypto.getRandomValues`,
`Math.random`, `setTimeout`, `setInterval`, `fetch`, `Date.now` and an argument-less
`new Date()` outside a function. It follows module-scope calls into functions it can resolve
(same file, a relative or alias import, or one of our own Nitro auto-imports), up to three calls
deep, including omitted parameters' defaults. It does not follow method calls or re-exports.
Fix by making the value on first use; `// global-scope-ok: <why>` silences a line that is safe.
The gate checks itself on the refused-deploy pattern before every scan, because the TypeScript
parser it uses cannot load in vitest.

**Smoke.** The workflow polls `/api/status` for up to 20 minutes until `build.sha` is the pushed
commit (a deploy that never lands fails here), then requires `status: ok`, no pending
migrations, a cron map equal to `SCHEDULED_TASKS`, and a 200 from `/`, `/alerts`, `/revenue`,
`/exposure`, `/data`, `/api/overview` and `/api/coverage`. A failure is a red check on the main
commit and a GitHub email to whoever merged. It is not in `deploy:ci`: by then the deploy has
happened, and a refused deploy never reaches that step. Run it by hand with
`bun run smoke -- --wait 0`.

## The browser suites run in GitHub Actions, NOT in `bun run ci`

Workers Builds cannot run a browser, so don't move them back into `ci`. The build image ships no
Chromium system libraries (`error while loading shared libraries: libatk-1.0.so.0`), and the
documented fix, `playwright install --with-deps chromium`, needs root, which the image doesn't
give (`su: Authentication failure`). So `.github/workflows/browser-suites.yml` runs
`bun run ci:browser` on the merge queue's drafts, on the Mac mini's runner VM (GitHub's ubuntu
runners as the fallback), where `--with-deps` succeeds. Everything else stays in Workers Builds:
lint, the design/brand/mirror/seo gates, typecheck, the unit tests and the build. Those block a
**deploy**; the browser suites block a **merge**. The build command lives in the Cloudflare
dashboard, not the repo, so the fix is a workflow file, which a fork inherits.

**`test:a11y` is two Playwright projects**, `a11y` and `csp`, so the Content-Security-Policy
gate lives in the Action too. A broken CSP fails silently, which is what that gate exists to
catch. Deleting the workflow deletes the CSP gate, and nothing will tell you.

- **The suites run against the production build, not `nuxt dev`.** `playwright.config.ts` →
  `webServer` runs `test/server/start.ts`: `nuxt build`, the migrations into a fresh
  `.data-browser`, the fixture fill (`test/server/fill.ts`), then `wrangler dev` on `.output`.
  The dev server didn't fit: the merge-queue VM (3 CPUs, 5 GB) SIGKILLed it at `/prices`.
  The built Worker also peaks about 1.3 GB lower and runs faster. Nothing compiles on a first visit, so there is no warm-up pass, and the CSP suite reads the
  headers that ship. `/prices` is the slowest test either way (~8s, most of it axe on 1.7 MB of
  HTML).
- **That build skips the server minify.** `BROWSER_SUITE_BUILD=1` sets `nitro.minify: false`
  (`nuxt.config.ts`): the markup and headers the suites check don't change. V8 caps its heap at
  about a quarter of RAM, ~1.25 GB on the VM, and the build needs ~1.5 GB, so `start.ts` runs it
  with `--max-old-space-size=2048`. If the VM ever kills the build, look there first.
- **`reuseExistingServer: false` is on purpose.** A server already on the suite's port wasn't
  started from this build and this store. A stale one makes the run fail to boot instead of
  reporting on something else: kill it, don't flip the flag.
- **The port is derived from the checkout path** (`scripts/worktree-port.ts`, range 3100–3899).
  Every worktree gets its own, so parallel agents don't collide and a `bun run dev:app` on 3000
  doesn't either. It's deterministic, so you can open it by hand mid-run (`bun run test:a11y`
  prints it). Set `A11Y_PORT` to pin a value. Any future suite that binds a port must use this
  helper.
- **The fill runs beside the Worker, not in it.** `/_nitro/tasks` exists only under `nuxt dev`,
  so `fill.ts` runs `fillFromFixtures` in Bun through wrangler's `getPlatformProxy`, on the D1
  and R2 files `wrangler dev` then serves. `--persist-to` adds a `v3/` that `getPlatformProxy`
  doesn't, which is why the fill opens `<store>/v3`. It needs
  `--tsconfig-override=.nuxt/tsconfig.server.json` for the layer's `#server` imports. Without
  rows the sweep only judges empty states ([`local-data.md`](local-data.md)).
- **One worker on CI.** The axe pass on `/prices` is the peak. If a SIGKILL line appears again,
  sample `free -m` and `ps` in the workflow step before guessing.
- **Traces are recorded on the CI retry only** (`trace: 'on-first-retry'`). Locally, rerun a
  failure with `--trace on`.

## Two test files that `vi.mock` one module differently: the first to load a dependant wins

`vitest.config.ts` sets `isolate: false`, so every test file a worker runs shares one module
graph. `vi.mock` only replaces what is imported after it runs: a module that depends on the
mocked one is bound to whichever mock was live when it was first evaluated, and stays bound to
it for every later file in that worker. So when file A mocks `#server/utils/posthog` as a no-op
and file B mocks it with a recorder and asserts on what it recorded, B passes only if A did not
load the module under test first. Locally that depends on file order and worker split, so a
full run can pass at home and fail in CI. First seen in dearmantel-weddings#35: CI ran another
hosted test first, and hosted-weddings.test.ts saw no capture.

A file that asserts on its own mock of a module that another file also mocks must load the
module under test fresh, after its `vi.mock` calls:

```ts
vi.mock('#server/utils/posthog', () => ({
  captureServerEvent: async (capture: Capture) => void captured.push(capture),
}))

// Another file may have loaded hosted-weddings.ts against its own posthog mock.
vi.resetModules()
const { createHostedWedding } = await import('../server/utils/hosted-weddings')
```

A static `import` will not do: it is hoisted above `vi.resetModules()`. Mocks that only stand
in for a binding (every `@nuxthub/db` mock pointing at `env.DB`) are interchangeable and need
none of this. To flush out order dependence, run `bunx vitest run --sequence.shuffle
--sequence.seed=<n>` with a few seeds.
