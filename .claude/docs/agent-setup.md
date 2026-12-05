# Agent tooling: MCP servers, skills, commands, routines

What ships in `.mcp.json.example` and `.claude/`.

> **Load this when:** configuring Claude Code for this repo, wiring a new MCP server, or adding a cloud routine.
> Canonical index: [AGENTS.md](../../AGENTS.md).

---

## MCP Servers (`.mcp.json.example`)

`.mcp.json` is untracked (`.gitignore`). Copy the example once:

```bash
cp .mcp.json.example .mcp.json
```

It stays out of the repo because it is machine-local (it names servers and hostnames one
machine can reach), and `nuxt-mcp` rewrites it with that machine's dev URL on every `bun dev`.
Tracked, it would put one developer's hostnames in a public repo and leave a diff after every
dev session.

| Server | Type | Purpose |
| --- | --- | --- |
| `cloudflare-docs` | Remote HTTP | Workers, D1, KV, R2, Pages documentation (no credentials) |
| `cloudflare` | Remote HTTP | The whole Cloudflare API through `search` + `execute` (OAuth sign-in on first use) |
| `nuxt-ui` | Remote HTTP | NuxtUI v4 component API docs, composables, templates, migration guide (no credentials) |
| `github` | Remote HTTP | GitHub repo/PR/issue context; needs `GITHUB_TOKEN` (a PAT with repo read scope) |
| `nuxt` | Local SSE | Live project introspection (pages, components, auto-imports, config); needs `bun dev` |
| `drizzle` | Local stdio | Schema introspection against `server/db/schema.ts`, via `bunx` |

For live Nuxt introspection, start `bun dev` before opening Claude Code. The `nuxt` server URL
is `https://<portless-name>.localhost/__mcp/sse` and must match `portless.name` in
`package.json`. A linked worktree gets a different host ([gotchas.md](gotchas.md) › `bun dev`
gets a per-worktree hostname); `bun dev` prints it, and `nuxt-mcp` repoints `.mcp.json` at it
on boot.

## Skills (`.claude/skills/`)

Every skill here is listed in every session, and `AGENTS.md` › Agent tooling names the moment
each one is loaded. A skill nobody is told to load never runs, so a new one comes with its row
there. The pack comes from the template: each skill is a plain copy pinned in
`skills-lock.json` (source, commit, hash), and a template sync carries it. Licences and
copyright lines are in `.claude/skills/THIRD_PARTY_NOTICES.md`; each skill's `SKILL.md` frontmatter says what it
does.

## Slash Commands (`.claude/commands/`)

One file per command, whose heading and Usage section say what it does and how to call it.
`/routines` manages the cloud routines below.

## Cloud Routines (`.claude/routines/`)

Repo-shipped definitions for scheduled cloud agents. All ship inactive: `/routines sync`
registers them (disabled) in your claude.ai account, and each is enabled explicitly. The
`enabled:` flag mirrors the account state instead of setting it, so after enabling one, flip
its frontmatter to match: a run whose file says `enabled: false` hard-stops (`_shared.md`
rule 8). Routines coordinate through an `ops-journal` branch, never merged to `main`, so
journal commits don't trigger deploys. Before enabling one, fill in
`.claude/routines/routines.config.md`, connect the connectors it needs at
claude.ai/customize/connectors, then `/routines sync`. Full docs:
[.claude/routines/README.md](../routines/README.md).
