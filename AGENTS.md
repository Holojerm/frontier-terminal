# Project Standards & AI Development Guide

The coding, design and product standards for this project. This file is the **index**: it loads
into every session, so anything not needed on every task lives in [`.claude/docs/`](.claude/docs/)
and is read on demand.

Frontier Terminal is a free, public, read-only terminal of fundamentals on the frontier AI
labs (OpenAI, Anthropic, Google, xAI, Meta, Mistral, DeepSeek, Alibaba (Qwen), Moonshot AI (Kimi)).
Per lab: API price lists, hiring, SEC filings and disclosed revenue, status-page incidents and
latency probes, misalignment disclosures, and OpenRouter demand share. Around the labs, on one
spine (labs → compute → hardware → power): the public companies tied to them (exposure,
dependencies, suppliers, listed companies and their hiring), compute (GPU prices), hardware
(Taiwan monthly revenue, Korea chip exports), power (data-center sites, grid load), and ground
truth (press reports and earnings-call guidance scored against later filings). Every series
registers in a signal registry, and /signals grades it against the stocks it should lead.
The data is the product; theses are a retail-facing layer on top. No accounts, no sign-in, no
payments. Every datum carries its source URL and fetch timestamp.

---

## Where things are documented

Read the row that matches what you are about to touch. Do not load them all.

| Doc | Covers | Load it when |
| --- | --- | --- |
| [`.claude/docs/gotchas.md`](.claude/docs/gotchas.md) | Silent failure modes: wrong-file databases, migrations that never run, empty sitemaps, no-op rate limiters | Something "works" but produces no output; or you touch D1, migrations, deploy config, cron, `definePageMeta`, or a worktree |
| [`.claude/docs/local-data.md`](.claude/docs/local-data.md) | Filling the empty local store: fixtures offline, a live poll, production's alerts | Before judging anything visual locally, or touching the browser suites' setup |
| [`.claude/docs/voice.md`](.claude/docs/voice.md) | How copy sounds, the AI patterns to cut, the quote/number rules | Writing anything a visitor reads: page text, panel notes, SEO strings, `llms.txt`, gap strings, README |
| [`.claude/docs/patterns.md`](.claude/docs/patterns.md) | Worked examples: components, API routes, Drizzle queries, error handling | Writing a new component, route, or query |
| [`.claude/docs/seo.md`](.claude/docs/seo.md) | `useSeo()`, `publicPage` meta, structured data, the crawler files | Adding or editing a page |
| [`.claude/docs/brand.md`](.claude/docs/brand.md) | How every icon is generated from one `Logo.vue` | Redesigning the mark or fixing `brand:check` |
| [`.claude/docs/email.md`](.claude/docs/email.md) | The Maizzle/Mustache pipeline behind the weekly thesis digest | Touching `emails/`, the thesis digest, or adding an email |
| [`.claude/docs/agent-setup.md`](.claude/docs/agent-setup.md) | MCP servers, skills, slash commands, cloud routines | Configuring tooling |
| [`docs/template-divergence.md`](docs/template-divergence.md) | Why each template-owned file differs from `nuxt-cf-template`, or is absent | Syncing the template, or touching a file listed in `fleet.json` › `template.customized` |
| [`.claude/docs/fleet.md`](.claude/docs/fleet.md) | `fleet.json`, `/api/status`, `/api/fleet`, the `ops_events` spool and its fleet alerts | Touching the manifest, the status/fleet endpoints, or ops alerting |
| [`.claude/docs/surfaces.md`](.claude/docs/surfaces.md) | Every place a dataset has to reach (pages, lab page, tear sheet, MCP, export, alerts), `bun run surfaces:check` and its waivers | Adding a dataset, route, table or page |
| [`DESIGN.md`](DESIGN.md) | The visual design system (source of truth) | Writing any UI |

**Three gotchas fail with no error at all:** local D1 lives in two places and only
`.data/db/sqlite.db` is real; **production D1 is migrated only by the Workers Builds deploy
command `bun run deploy:ci`** (migrate, then deploy; a manual `bun run deploy` skips it, so run
`bun run db:migrate:remote` after one); and `bun dev` caches its DB connection, so an external
write needs a restart. The rest are in [`.claude/docs/gotchas.md`](.claude/docs/gotchas.md).

---

## Stack

Nuxt 4, NuxtUI v4 and Tailwind v4 on Cloudflare Workers through NuxtHub and Nitro. D1 through
Drizzle (`db` and `schema` auto-imported), KV for the cache, R2 for raw fetched payloads so every
derived number has its source bytes. Zod on all input and API I/O; oxlint and oxfmt. Workers
Builds runs `bun run ci` and deploys on push to `main` (README › Deploy).

---

## Directory Structure

The product is fork-owned Nuxt layers in `layers/`, each with `app/`, `server/`, `shared/` and
`test/`; README › Layout says what each holds. Direction: `core` ← the domains (`pricing`,
`talent`, `reliability`, `adoption`, `models`, `companies`, `compute`, `press`) ← `alerts`,
`theses`, `signals` ← `terminal`, the shell (`domains.config.ts`; `bun run domains:check`).
`social` is vendored from the template. The app root keeps template code (`app/`, `server/`,
`shared/`), `server/db/migrations/`, and `server/registries/`: the composition roots for every
list that names each domain (lanes, scopes, MCP tools, export tables, recipes, judge reviews,
parsers, the dictionary, crawler pages). Beside them: `sources.yaml` (the source registry),
`fixtures/` (captured bytes, so parsers test offline), `docs/source-audit.md`, `scripts/` (CI
gates), and `test/a11y` + `test/csp` (the browser suites).

**A domain layer** owns its pages, components, API routes, queries, recipes, tables
(`server/db/schema.ts`, re-exported from the app's), curated JSON, tasks, MCP tools, export tables
and tests. It imports only `core`, plus another domain's public files where `domains.config.ts`
allows it (reliability reads pricing's class map). It registers through the app: one line each in
`server/registries/` and `server/db/schema.ts`, and a row in `domains.config.ts` whose `uses` lists
only layers it imports and whose `public` list names only files another layer reads
(`bun run domains:check` fails on a stale entry of either kind).
- **Imports:** relative inside a layer; `#layers/<name>/…` across layers, except in `shared/` and
  schema files, which use relative paths because bun scripts and drizzle-kit load them outside Nuxt.
- **Placement:** code that reads several domains goes in `terminal`, the shell. Mechanism every
  domain shares goes in `core`, with the domain parts as registry entries.
- **Core and the app root never import the shell.** They reach it, like any layer above core,
  through `server/registries/` (the dictionary, the crawler pages, the judge's alert screen).
- **Tick inputs and scopes:** a value every parse of a tick reads from a domain (the class map) is
  a tick input in `server/registries/lane-context.ts`, not a parameter of the refresh. Which
  sources ride which poll tick is a domain's `ScopeEntry` in `server/registries/scopes.ts`; the
  tick policy is core's.

---

## Coding Standards

- **TypeScript everywhere.** No `.js` files except config files that require it. Strict mode stays on.
- **No `any` types.** Use `unknown` and narrow, or define proper types.
- **Nuxt auto-imports.** Never import what Nuxt auto-imports: Vue and Nuxt composables, NuxtHub's `db`/`schema`/`kv`/`blob`, and each layer's `server/utils`, `shared/{utils,types}` and `app/{utils,composables}`. Those top-level folders are a layer's published API; nested folders are internals, imported by relative path.
  Schema files, `scripts/`, config files and what they import run outside Nitro and Vite, so they keep explicit imports.
  Never instantiate Drizzle manually in server code.
- **Validate all inputs with Zod**: `getValidatedQuery` / `readValidatedBody` on the server.
- **No `console.log` in committed code.** Use `console.warn`/`console.error` for real issues only.
- **Ask before adding a dependency.** Prefer what's already installed.
- **Worked examples** (a `<script setup>` component, a Zod-validated API route, Drizzle queries,
  error handling) are in [`.claude/docs/patterns.md`](.claude/docs/patterns.md). Copy those shapes.

---

## Design Standards

**[DESIGN.md](DESIGN.md) is the source of truth for the visual design** (color, type, space,
motion, component behavior). Read it before writing any UI. `app/assets/css/main.css` and
`app/app.config.ts` are *compiled from it* by `/design-sync`, so hand edits don't survive.
`bun run design:check` (part of `bun run ci`) fails on anything that bypasses the token layer.
The dev-only `/design-system` route renders every token and component state in both color modes;
use it to verify a design change landed.

**The brand mark** is drawn once, in [`app/components/Brand/Logo.vue`](app/components/Brand/Logo.vue).
`bun run brand:generate` cuts every other file from it and `bun run brand:check` fails when they
drift. Never hand-edit generated files in `public/`. Details: [`.claude/docs/brand.md`](.claude/docs/brand.md).

### Component Usage

- **Use NuxtUI components first** (`<UButton>`, `<UModal>`, `<UTable>`, …) before building one.
- **Product code goes in a fork-owned layer** (`layers/core/` for what every domain shares,
  `layers/<domain>/` for one domain's, `layers/terminal/` for what reads several), mirroring the
  app's folders. The app keeps template code and the registries.
- **Server routes go in the owning layer's `server/api/`**, pages in its `app/pages/`. Anything a
  domain adds to a list of every domain (a lane, an MCP tool file, an export table file, a recipe)
  also gets its line in `server/registries/`.
- **Components are grouped by feature** (`components/[Feature]/`) and named in PascalCase
  (`PricingTable.vue`, `FilingList.vue`).

### Styling Rules

Tailwind utilities only, mobile-first, on the standard spacing scale; no inline `style` except
for animated values. Colors are NuxtUI's semantic utilities, never a numbered scale or a hex
(DESIGN.md › Surface and text rules lists them; shadcn names like `text-foreground` resolve to
nothing). [DESIGN.md › Accessibility](DESIGN.md) is the accessibility contract.
`bun run design:check` enforces the machine-checkable half; `bun run test:a11y` (axe over every
public route in both color modes, plus the CSP spec in `test/csp/`) is the whole browser gate.

---

## Product Standards

One-line versions; each links to its full contract.

- **Provenance**: every datum carries a source URL and a fetch timestamp. Trustworthiness is the
  depth axis of this project; never trade it for a feature.
- **Errors**: `<UAlert>` on the client, `createError({ statusCode })` on the server, never a raw
  error message to a user. → [`patterns.md`](.claude/docs/patterns.md)
- **Public API**: every `/api/*` route is public and read-only, except four bearer-gated ones:
  - `/api/fleet`: the portfolio dashboard;
  - `/api/ops/events`: the ops-triage routine's read of the ops spool (`NUXT_OPS_TOKEN`);
  - `/api/gdelt/*`: the Mac mini job that reads GDELT's 15-minute GKG files and posts back the
    rows naming a tracked lab, filer or model family, a writer (`NUXT_GDELT_TOKEN`);
  - `/api/relay/*`: the mini's relay job (same token), which fetches the hosts that refuse
    Workers' egress and posts the bytes back (`layers/core/server/pipeline/relay.ts`).

  No session. A route that takes input validates it with Zod and calls `rateLimit()`
  (`rateLimitTerminal()` on the public product routes). Licensees may send an owner-issued API
  key (`Authorization: Bearer ftk_…`, `bun run keys:issue`). No page, llms.txt line or API
  message advertises keys. A key only raises the rate limit, lists the full-history bulk files,
  labels older rows with the paid license, and opens `/export/payloads/*` (systematic,
  `rights: ours` sources). It never changes the data, and a bad key is a 401, never anonymous.
  → `layers/core/server/utils/api-access.ts`
- **SEO & AEO**: every page calls `useSeo()` exactly once and declares `publicPage`;
  `bun run seo:check` fails otherwise. → [`seo.md`](.claude/docs/seo.md)
- **Performance**: server-side `useFetch` for initial loads, `defineAsyncComponent` for heavy
  components, raw payloads to R2 via `blob`. → [`patterns.md`](.claude/docs/patterns.md)
- **Fleet contract**: `fleet.json` describes this app, `GET /api/status` reports build,
  migrations and crons, `GET /api/fleet` reports counters behind a token, and every 5xx spools
  an `ops_events` row that the fleet dashboard reads (`ops.kinds`) and mails.
  → [`fleet.md`](.claude/docs/fleet.md)

---

## Git Workflow

- **`main`** is production and auto-deploys via Cloudflare Workers Builds.
- **Branches** `feat/pricing-parser`, `fix/sitemap-lastmod`, `chore/update-deps`; **commits**
  `feat: add pricing parser`.
- **PRs require** lint + typecheck + tests, enforced by the Workers Builds check.

---

## Common Commands

```bash
bun dev               # https://<portless-name>.localhost (a linked worktree prefixes <worktree-dir>.);
                      # bun dev:app bypasses portless on :3000
bun run dev:poll      # Fill the local store via the running dev server: live sources, or --fixtures offline
bun run dev:seed      # Copy production's last 90 days of alerts + changes into the local DB (dev server stopped)
bun run ci            # Every gate concurrently (scripts/ci.ts); Workers Builds runs it. No browser
                      # suites (that image can't launch Chromium). CI_SERIAL=1 runs them one at a time
bun run ci:fast       # While iterating: cheap gates + typecheck + tests touched since origin/main, no build
bun run test:a11y     # Playwright: axe over every public route (light + dark), DESIGN.md's link and length
                      # rules against page-rules.baseline.json (bun run rules:baseline rewrites it), the CSP spec
bun run autoimports:check # Files a bun script or the browser suites' fill load must import auto-imports
                      # explicitly: bun injects none, and vitest + typecheck can't see the ReferenceError
bun run surfaces:check -- --matrix # Which surfaces each product route and table reaches
bun run copy:check -- --list # Wording rules (voice.md › Limits) against copy.baseline.json, which only shrinks (--shrink)
bun run gaps:check -- --list # A gap label written outside empty-states.ts, or a missing value shown as 0, '' or a dash
                      # (app/ and shared/utils). gaps.baseline.json is empty, so a new one fails the build outright
bun run perf          # Page-load harness: --bust skips the HTML cache, --out/--compare for before/after
bun run db:migrate:remote # Production D1 (Workers Builds runs it via deploy:ci; a manual deploy doesn't)
bun run keys:issue -- --client "<name>" --tier research|systematic --months 12 [--remote]
                      # Licensee API key: prints the key once, stores its SHA-256 (keys:list, keys:revoke)
```

Everything else is in `package.json`; each `*:check` script's header says what it fails on.

`bun run ci` is the merge gate, and Workers Builds runs it on the pushed branch. Do not run it
locally (owner's rule, 2026-12-09): many sessions share the mini, and a full gate from each
overloads it. Push the draft PR and read the `Workers Builds` check, which runs every gate even
after one fails. Fix a failure with another push; never work around it. While iterating, run only
the check you are fixing (one `vitest` file, `typecheck`, a single `*:check`), or
`bun run ci:fast`. `ci:fast` runs the formatter in write mode, so commit what it rewrote; in CI
(`CI` set) the gate runs `format:check`, so an unformatted commit fails the Workers Builds check.
Edits made through Claude Code are formatted by a PostToolUse hook (`scripts/format-edited.ts`).

---

## Agent tooling

MCP servers, skills, slash commands and the cloud routines:
[`.claude/docs/agent-setup.md`](.claude/docs/agent-setup.md).

**Skills: load the named one (Skill tool) at its moment**, before writing. `DESIGN.md` is the
brief and wins over every design skill, `.claude/docs/voice.md` wins over every copy skill, and
this file wins over all of them.

| Moment | Load |
| --- | --- |
| Building or changing a page or component | `nuxt-ui`; plus `frontend-design` for a new page or a redesign |
| A multi-step flow or a component with many interacting states | `state-machine` |
| A view that fetches, submits or saves | `loading-states`, `error-handling-ux`, `feedback-patterns` |
| Interface copy (labels, errors, empty states) | `ux-writing` |
| Landing or about-page copy | `copywriting` |
| A new public page, or an SEO fix | `seo-audit` |
| Writing or reviewing `server/` code or `wrangler.toml` | `workers-best-practices` |
| A bug or failing test, before proposing a fix | `systematic-debugging` |
| Before calling UI work done | `design-qa-checklist`, then `web-design-guidelines` on the changed files |
| Designing an A/B test | `a-b-test-design` |
| Writing or fixing a browser test | no skill: follow `test/a11y/accessibility.spec.ts` and run `bun run test:a11y` |

Parallel agent worktrees under `.claude/worktrees/<name>` are supported, and every gate in
`bun run ci` is scoped to its own checkout. The rules that keep it that way, and the three
things that have broken it, are in [`.claude/docs/gotchas.md`](.claude/docs/gotchas.md).
