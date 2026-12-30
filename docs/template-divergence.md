# Template divergence

Template-owned files (`app|server|shared|scripts`, minus migrations and the template's `app-owned.json`) are either byte-identical to `Holojerm/nuxt-cf-template` or declared in `fleet.json` › `template.customized`. This file gives each declared entry its reason; fleet reports any difference not listed there as `core_undeclared`.

An entry ending in `/` is a directory prefix: it also declares template files this app removed on purpose. Read `AGENTS.md` for what the product is: a public, read-only data site with no accounts, billing, blog or customer email.

## Removed: accounts and sign-in

- `app/components/Auth/` — sign-in UI; no accounts (fleet.json features.auth is false)
- `app/middleware/` — route middleware that gates signed-in and subscribed pages; there are none
- `app/pages/account.vue` — account page; no accounts (fleet.json features.auth is false)
- `app/pages/login.vue` — sign-in page; no accounts (fleet.json features.auth is false)
- `app/pages/auth/` — magic-link verification page; no accounts (fleet.json features.auth is false)
- `app/pages/dashboard.vue` — signed-in dashboard; no accounts (fleet.json features.auth is false)
- `app/types/auth.d.ts` — session type augmentation; no accounts (fleet.json features.auth is false)
- `app/utils/` — helpers for the removed account, admin, checkout, pricing and changelog pages; `analytics-privacy.ts` is kept as the template has it
- `server/api/account/` — account endpoints (export, notifications, sessions); no accounts (fleet.json features.auth is false)
- `server/api/auth/` — sign-in endpoints (OAuth, magic link, logout); no accounts (fleet.json features.auth is false)
- `server/utils/account-email.ts` — account emails; no accounts (fleet.json features.auth is false)
- `server/utils/account.ts` — account deletion and export; no accounts (fleet.json features.auth is false)
- `server/utils/auth-email-templates.ts` — sign-in email bodies; no accounts (fleet.json features.auth is false)
- `server/utils/auth-providers.ts` — OAuth provider config; no accounts (fleet.json features.auth is false)
- `server/utils/auth.ts` — session and sign-in helpers; no accounts (fleet.json features.auth is false)
- `server/utils/magic-link.ts` — magic-link tokens; no accounts (fleet.json features.auth is false)
- `server/utils/session-guard.ts` — session revocation check; no accounts (fleet.json features.auth is false)
- `server/utils/turnstile.ts` — bot check on sign-in forms; no accounts (fleet.json features.auth is false)
- `server/utils/users.ts` — users table helpers; no accounts (fleet.json features.auth is false)
- `server/utils/public-routes.ts` — public-API registry read only by server/middleware/auth.ts, which this app does not have; every /api route is public or bearer-gated in its own handler
- `server/middleware/auth.ts` — session guard; no accounts (fleet.json features.auth is false)
- `shared/utils/account.ts` — account shapes; no accounts (fleet.json features.auth is false)
- `server/tasks/purge-expired-tokens.ts` — the template's example scheduled task: purges magic-link and connect-code tokens; no accounts (fleet.json features.auth is false)
- `app/components/Account/` — the signed-in account page's components (linked sign-in methods); no accounts (fleet.json features.auth is false)
- `server/utils/identity-link.ts`, `server/utils/oauth-callback.ts`, `server/utils/oauth-sign-in.ts`, `server/utils/user-identities.ts` — OAuth sign-in and the `user_identities` table that links a second sign-in method to an account; no accounts (fleet.json features.auth is false)
- `server/utils/link-grant.ts`, `server/utils/link-proof.ts` — the fresh proof an account gives before linking another OAuth provider (template #479); no accounts and no linking route here (fleet.json features.auth is false)
- `server/utils/cross-origin.ts` — the cross-origin write check that `server/middleware/auth.ts` applies to signed-in requests; this app has no sessions and no auth middleware
- `server/utils/signed-in-limit.ts` — the per-account cap on gated calls that `server/middleware/auth.ts` applies to a signed-in session (template #482); this app has no sessions and no auth middleware
- `app/composables/useSignOut.ts`, `app/composables/useAsyncAction.ts` — sign-out and the toasting button runner the sign-in and account pages use; no accounts, and nothing here calls the runner
- `shared/types/auth.d.ts`, `shared/utils/redirect.ts`, `server/utils/request-event.ts`, `server/utils/review-login.ts` — the session user type, the post-sign-in redirect guard, nuxt-auth-utils' callback event cast and the directory reviewer's sign-in; no accounts (fleet.json features.auth is false)

## Removed: admin console

- `app/pages/admin/` — admin console; no accounts to administer
- `server/api/admin/` — admin endpoints; no accounts to administer
- `server/utils/admin.ts` — admin gate; no accounts
- `server/utils/audit.ts` — append-only audit trail of privileged actions; no accounts

## Removed: billing and entitlements

- `server/utils/sql.ts` — SQL fragments shared by the entitlement code; no billing (fleet.json features.billing is false)
- `server/utils/access-gate.ts` — the seam billing registers its paid-access check through; no billing (fleet.json features.billing is false) and no gated pages
- `server/utils/billing-outcome.ts` — the seam billing's webhook calls after an event; no billing (fleet.json features.billing is false)
- `server/utils/earned-access.ts` — the seam referral rewards grant access through; no billing or referrals
- `server/utils/entitlement-view-fields.ts` — the seam features add fields to the billing view through; no billing (fleet.json features.billing is false)

## Removed: onboarding, referrals and lifecycle email

- `app/components/Onboarding/` — onboarding checklist; nothing to onboard
- `server/api/onboarding.get.ts` — onboarding state; no accounts (fleet.json features.auth is false)
- `server/api/onboarding/` — onboarding activation; no accounts (fleet.json features.auth is false)
- `server/utils/onboarding.ts` — onboarding signals; no accounts (fleet.json features.auth is false)
- `server/utils/lifecycle-emails.ts` — lifecycle email bodies; no customers to email
- `server/utils/lifecycle-steps.ts` — lifecycle email schedule; no customers to email
- `server/utils/lifecycle.ts` — lifecycle email sender; no customers to email
- `server/tasks/lifecycle-email.ts` — lifecycle email cron; no customers to email
- `shared/utils/onboarding-steps.ts` — onboarding step list; no accounts (fleet.json features.auth is false)
- `shared/utils/onboarding.ts` — onboarding rules; no accounts (fleet.json features.auth is false)
- `shared/utils/referral-code.ts` — referral code alphabet and shape, read by attribution.ts; no accounts (fleet.json features.auth is false)
- `server/utils/signup-contributors.ts` — the seam features add columns and welcome grants to a new account through; no accounts (fleet.json features.auth is false)
- `server/utils/lifecycle-definitions.ts`, `server/utils/lifecycle-runtime.ts`, `server/plugins/lifecycle.ts` — lifecycle email steps as data, and the runtime that sends them; no customers to email

## Removed: customer email and notifications

- `app/pages/unsubscribe.vue` — unsubscribe page; no mailing list (the ops digest goes to the owner)
- `server/api/email/` — unsubscribe endpoints; no mailing list
- `server/plugins/email-queue-consumer.ts` — transactional email queue consumer; the ops digest uses the send_email binding directly
- `server/utils/email-queue.ts` — transactional email queue; the ops digest uses the send_email binding directly
- `server/utils/email-templates.ts` — transactional email bodies; none are sent
- `server/utils/email.ts` — transactional email sender; none are sent
- `server/utils/notifications.ts` — per-user notification preferences; no accounts (fleet.json features.auth is false)
- `server/utils/unsubscribe.ts` — unsubscribe tokens; no mailing list
- `shared/utils/notifications.ts` — notification preference shapes; no accounts (fleet.json features.auth is false)
- `app/components/Updates/`, `app/pages/updates/`, `server/plugins/subscribers.ts`, `server/utils/subscriber-requests.ts`, `server/utils/subscriber-tokens.ts`, `server/utils/subscribers.ts` — the template's visitor email capture (double opt-in list, `email_subscribers`); the alerts layer runs this app's own digest subscribers (`layers/alerts/server/utils/subscribers.ts`), so a second list would split them, and the template's `subscribers.ts` would collide with that auto-imported name
- `scripts/announcement-source.ts`, `shared/utils/announcements.ts`, `server/utils/announcements.ts`, `server/utils/announcement-audience.ts`, `server/utils/announcement-delivery.ts`, `server/utils/email-notes.ts` — announcements mailed to users and subscribers from `content/announcements/`; no customer list to announce to
- `scripts/email-build.ts`, `scripts/lib/email-compile.ts` — the template's versions also compile `content/announcements/` into `server/emails/announcements.generated.ts`; this app has no announcements, so it keeps the templates-only build

## Removed: analytics and attribution

- `app/plugins/attribution.client.ts` — signup attribution capture; no signups
- `server/utils/posthog.ts` — PostHog server client; every event this app records comes from the browser
- `app/composables/useFlag.ts` — PostHog feature flags; this app has none
- `app/composables/useFragmentParams.ts` — reads credentials from the URL fragment of sign-in and unsubscribe links; no accounts (fleet.json features.auth is false)
- `shared/utils/attribution.ts` — signup attribution shapes; no signups
- `server/utils/fleet-funnel.ts` — signup-to-paid funnel counters for /api/fleet; no signups or payments
- `server/utils/fleet-cohorts.ts`, `server/utils/fleet-email.ts`, `shared/utils/landing-path.ts` — weekly signup cohorts, landing-page and campaign counts, and lifecycle email sends for /api/fleet; no signups or customer email
- `scripts/flags.ts`, `scripts/lib/flags.ts` — creates and rolls out `growth-*` PostHog flags; this app has none

## Removed: blog, changelog and legal pages

- `app/pages/blog/` — blog; the site publishes data, not posts (no content/ collection)
- `server/api/blog/` — blog endpoints; no content/ collection
- `server/utils/blog.ts` — blog queries; no content/ collection
- `shared/utils/blog.ts` — blog visibility rule; no content/ collection
- `server/plugins/blog-routes.ts`, `server/utils/blog-routes.ts` — register the blog's public routes with `public-routes.ts`; no blog, and no auth middleware to read them
- `server/plugins/content-assets.ts` — hands @nuxt/content's SQL dump request the Worker's bindings; this app does not use @nuxt/content
- `app/pages/changelog.vue` — changelog; the alerts feed is the changelog
- `app/pages/privacy.vue` — template privacy policy names accounts and a payment processor; this site has neither (the terminal layer ships its own about, data and licence pages)
- `app/pages/terms.vue` — template terms describe a subscription; this site has none (the terminal layer ships its own licence page)

## Removed: other template pieces

- `test/warmup/global-setup.ts` — warmed `nuxt dev`'s first-visit compile; the suites here run against a build, which has none
- `server/api/mcp/` — mints OAuth connect codes for a signed-in user to the template MCP worker; this app has no mcp/ worker (the terminal layer serves /mcp itself, with no auth)
- `scripts/x-post.ts` — posts to X directly with OAuth 1.0a credentials; this app posts through layers/social (Buffer)
- `scripts/lib/oauth1.ts` — OAuth 1.0a signing for x-post.ts
- `server/utils/purge.ts` — retention for the single-use credential tables (magic-link tokens, MCP connect codes); this app has neither (ops events are pruned by pruneOpsEvents)
- `scripts/check-forkless.ts` (and the `forkless:check` / `ci:forkless` steps) — the template's proof that a fork can drop billing, referral and lifecycle email; it builds those forks in temp copies, so it is the template's gate, not a fork's
- `scripts/check-mcp.ts` (and the `mcp:check` step), `scripts/mcp-pack.ts`, `scripts/mcp-publish.ts`, `scripts/lib/mcp-context.ts`, `scripts/lib/mcp-listing.ts`, `scripts/lib/mcp-tools.ts` — the template's tooling for a separate MCP worker in `mcp/` and its directory listings; this app has no `mcp/` worker (the core layer serves /mcp itself) and is listed in no MCP directory
- `scripts/mcp-build-setup.ts`, `scripts/lib/mcp-build.ts`, `server/utils/mcp-connect.ts` — the Workers Build and the sign-in code for the template's separate MCP worker; this app has no `mcp/` worker and its /mcp needs no sign-in
- `scripts/x-replies.ts`, `scripts/lib/x-replies.ts` — the `x-replies` routine's reader and replier on X; this app runs no such routine and posts through layers/social
- `app/components/Media/`, `scripts/check-media.ts`, `scripts/media-generate.ts`, `scripts/lib/media-check.ts`, `scripts/lib/media-files.ts`, `scripts/lib/media-generate.ts`, `scripts/lib/media-table.ts`, `shared/utils/media-manifest.ts`, `server/utils/video-ranges.ts` — the template's media manifest (`media.json`), its gate, generator and range-served video; not adopted: this app has no `media.json` and no product imagery beyond the brand files `brand:generate` cuts
- `server/types/extension-types.ts`, `test/lib/layers.ts` — what the template's full extensions registry and its billing-aware browser specs import; this app's trimmed `extensions.ts` and its own a11y/CSP route lists use neither
- `app/components/Collection/`, `app/composables/useCollectionPage.ts`, `app/pages/glossary/`, `server/api/collection-pages/`, `server/plugins/page-collections.ts`, `server/utils/page-collections.ts`, `shared/page-collections/`, `shared/utils/page-collections.ts`, `shared/utils/page-guards.ts`, `scripts/lib/page-collections-check.ts` — page collections (one generated page per row, with the template's glossary as the example); not adopted. This app's pages are its data pages, and a generated collection would be a product decision, not a sync
- `scripts/check-routine-models.ts`, `scripts/routine-models.ts`, `scripts/lib/routine-models.ts` (and the `routines:check` step) — the template's routine model tiers (`.claude/routines/models.json`); this app's routines still name the model in their own frontmatter, so the tier table and its weekly check are not adopted yet
- `server/plugins/script-nonce.ts`, `shared/script-nonce.ts` — the template's per-page script nonce in place of `'unsafe-inline'`. It is built on `shared/security-headers.ts`, which this app does not have (its CSP is in `nuxt.config.ts`), and the core layer's HTML cache serves a stored body before any render hook runs, so a nonce would need its own design here. Not ported yet; see `nuxt.config.ts` › `script-src`
- `shared/security-headers.ts` — the template's CSP and header builder that the nonce plugin reads; this app's headers are in `nuxt.config.ts` (see the script-nonce entry above)
- `scripts/check-forkless.ts` — see the forkless entry above; listed here so fleet reads its absence as declared

## Customized: kept on purpose

- `nuxt.config.ts` — module list, runtimeConfig, security headers, cron map and the product routeRules are this app's; `typescript.typeCheck` (dev-only) and Nitro 3 came from here and are now the template's too (d986a06), in this file's own wording; no @nuxt/content, so none of the template's content settings (`content`, the shiki `vite.optimizeDeps`, the content `typescript.tsConfig`); `nitro.minify` is off for the browser suites' build (`BROWSER_SUITE_BUILD`); server source maps are off, since nothing uploads them; the `nitro:config` hook deletes NuxtHub's `compatibility_flags` outright (the template filters out `nodejs_compat` only), which Nitro 3 appends to wrangler.toml's and workerd then refuses as a duplicate; `ui.experimental.componentDetection` and a `fonts.defaults` of one style and three subsets cut the inlined stylesheet from 265 KB to 155 KB on every page (upstream candidate: the template ships the same unused component and font CSS, as a linked file); `nitro.preset` is `cloudflare-module`, which on Nitro 3 also exports the Durable Object the latency probes run in, so they leave from one place (`layers/reliability/server/pipeline/probes/placement.ts`)
- `.github/workflows/browser-suites.yml` — two Playwright projects, not three (no e2e), and no `ci` or `forkless` job (Workers Builds runs `bun run ci`); the suite runs on the mini, and both skip on any PR that is not a merge-queue draft, as the template's jobs do
- `playwright.config.ts` — the suites run against the production build under `wrangler dev` (`test/server/start.ts`), on a `.data-browser` store filled from fixtures, with no warm-up pass; the dev server was SIGKILLed on the 5 GB merge-queue VM (upstream candidate: the built server)
- `wrangler.toml` — `[observability.traces] head_sampling_rate` is 0.1, not the template's 1: the crons run about 160K D1 queries a day, each one a span, and from 2026-12-01 stored traces count against the account's shared Observability allowance; logs stay at 1 (not in `fleet.json`: fleet does not compare this file); `[limits] cpu_ms` is 120000, not the platform's 30 s default, because the survey tick uses about 30 s of CPU and was killed at that limit (#804); the `PROBES` Durable Object binding and its `[[migrations]]` are the latency probes' placement (not in `fleet.json`, whose manifest has no field for Durable Objects)
- `test/a11y/accessibility.spec.ts` — the product's route list, and a duplicate-id assertion after axe, which only flags ids that ARIA references (upstream candidate: the assertion)
- `app/plugins/posthog.client.ts` — imports the SDK after hydration instead of in the entry chunk (upstream candidate); pageviews come from `defaults`' history-change capture rather than a router hook, still scrubbed by `before_send`; no heatmaps or web vitals, which /about says; no identify, since there are no accounts; reports Vue errors through the `vue:error` hook rather than replacing Nuxt's `config.errorHandler` (upstream candidate)
- `server/routes/ingest/` — the optional limiter keys by address, like every limiter here, instead of `clientIpHash()` (see `server/utils/hash.ts` below); it stays off, so nothing is counted
- `app/composables/useSeo.ts` — adds dateModified and about inputs and a repoUrl in the site context in place of supportEmail and legalEntity (upstream candidate: dateModified/about)
- `scripts/check-design-tokens.ts` — the app's own palette ramp in the allowed-color list is `iris`, not `clay`; adds the gap-label rules and the rule that a link to an own file or raw route goes through `TerminalFileLink` (both product-specific)
- `scripts/check-mirrors.ts` — reference pass only; the template's mirror pass compares server/utils/users.ts with mcp/src/server.ts, neither of which exists here (upstream candidate: skip a mirror whose files are absent)
- `scripts/check-seo.ts` — no content/blog pass; adds a rule that every publicPage value is a literal, because Nuxt drops the whole key otherwise (upstream candidate)
- `scripts/ci.ts` — the gate list matches this app's checks: no `forkless:check` and no `mcp:check` (see the MCP-worker tooling above) (not a template fork shape with optional billing/referral layers to strip), and no `routines:check` (see the routine model tiers above); adds `globals:check`, the module-load gate for Workers' deploy error 10021 (upstream candidate), `surfaces:check`, which reads this product's routes, MCP tools and export tables (product-specific), `domains:check`, which holds the fork-owned layers to domains.config.ts (product-specific), and `load:check`, which runs after the build and counts what a burst of page loads puts on D1 (product-specific)
- `scripts/generate-brand-assets.ts` — display face at weight 500 and waits for the font stylesheets before shooting the OG image (upstream candidate: the stylesheet wait)
- `shared/types/runtime-config.d.ts` — adds `payloadEpoch`, the fingerprint of the files a payload query can read (set in `nuxt.config.ts`, read by the core layer's payload cache key); the template has no payload cache
- `scripts/brand-inputs.ts` — `GENERATOR_VERSION` stays at '5'. The template's '6' marks its og.png starting to wait for webfonts, which this app's `generate-brand-assets.ts` already did, so the bump would force a regenerate that changes nothing
- `server/api/status.get.ts` — public, with per-source freshness: the status payload is built by collectStatus() in fleet-status.ts, which the MCP get_status tool shares
- `server/plugins/error-logger.ts` — no PostHog $exception capture or session lookup; logs errorDetail() from the core layer so the cause of a D1 fault reaches the digest; spools an error D1 caused to KV, one per path and minute, since an insert would be refused too (upstream candidate); reads the path and method off `event.req`, as Nitro 3's error hook passes no h3 v1 event
- `server/routes/llms.txt.get.ts` — no blog; a static map (no D1) that adds the data tables, the MCP endpoint and the licence block, shared with the MCP describe tool via crawler-pages.ts
- `server/routes/sitemap.xml.get.ts` — no blog; dates each data page from its newest change row (dataLastmods, read through the payload cache) and lists the layer's static lab, compare and thesis pages
- `server/tasks/seo/indexnow.ts` — ends in `export default withHeartbeat(task)` so the freshness checks see it run, like every task here (upstream candidate, with the registry)
- `server/utils/extensions.ts` — trimmed to the fleet extra-counter registry; account, admin, onboarding and purge contributors, and the deletion guard and resolver, view-as, funnel-stage, lifecycle-step, access-gate, billing-outcome, earned-access, entitlement-view and signup registries, belong to the removed subsystems
- `server/utils/fleet-status.ts` — no users, entitlements or funnel counters; adds collectStatus() and latestFetchBySource() for the public status payload
- `server/utils/hash.ts` — no `clientIpHash()`: it salts with the template's session secret, which this app does not have; nothing here hashes an IP, and `clientIp()` is kept for rate limiting
- `scripts/check-method-bodies.ts` — the comment says why the rule outlives Nitro 2's body stripping (upstream with the Nitro 3 move)
- `server/utils/seo.ts` — adds per-page lastmods, the data-tables and licence blocks of llms.txt; no blog, support or legal-entity lines
- `shared/utils/schema.ts` — Dataset, DataCatalog and lab Organization nodes in place of Offer, SoftwareApplication and BlogPosting
- `shared/utils/site.ts` — adds canonicalRedirect() (www to the bare domain) and strips characters XML 1.0 cannot carry in escapeXml (upstream candidate: the XML stripping)

## Layers

Vendored: `social` (pinned in `layers.lock.json`). Fork-owned, never in the lock: `core`, the domain layers (`compute` so far) and `terminal` (`domains.config.ts` says which may import which; `bun run domains:check` holds it).

Left out on purpose, so the absence is a decision and not a gap:

- `billing`, `referral`: no payments or accounts. Their core seams are not carried either (see the billing and onboarding sections above).
- `feedback`: there are no accounts to attribute a message to. `/contact`, shipped by the `terminal` layer, is the channel.
- `files`: the site takes no uploads.
