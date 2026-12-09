// Every public route the browser sweep visits: test/a11y/accessibility.spec.ts loads each
// once, and scripts/page-rules.ts measures the same list against a live site.

import { TEAR_SHEET_PAGES } from '../../layers/terminal/shared/utils/terminal-lab-summary'

// /design-system is deliberately excluded: it is a token gallery, so it renders
// `text-dimmed` swatches on their own. Dimmed is the placeholder/disabled token
// and is legitimately below 4.5:1 — scanning that page would report the design
// system documenting itself as a violation.
//
// This list is hardcoded because Playwright generates its tests synchronously
// at module load, before any server is reachable. That makes it exactly the
// kind of second list `definePageMeta({ publicPage })` exists to abolish — so
// the `sitemap coverage` test in the sweep fails the build if the two ever
// disagree. Add a public page, forget this list, and CI tells you.
export const ROUTES = [
  '/',
  '/labs/openai',
  '/labs/anthropic',
  '/labs/google',
  '/labs/xai',
  '/labs/meta',
  '/labs/mistral',
  '/labs/deepseek',
  '/labs/alibaba',
  '/labs/moonshot',
  // Every lab's printable sheet, read from the same list the sitemap uses, so a
  // newly tracked lab's sheet is scanned with no edit here.
  ...TEAR_SHEET_PAGES.map((page) => page.path),
  // Three of the thirty-six pairs: one with every axis populated, two mostly gaps.
  '/compare/openai-vs-anthropic',
  '/compare/meta-vs-mistral',
  '/compare/alibaba-vs-moonshot',
  '/prices',
  '/revenue',
  '/exposure',
  '/exposure?tab=labs',
  '/ground-truth',
  '/signals',
  '/hiring',
  '/releases',
  '/rankings',
  '/rankings?tab=developers',
  '/compute',
  '/compute?tab=utilization',
  '/hardware',
  '/power',
  // A tab is its own length: the sweep holds each one to the page rules, not only the first.
  '/power?tab=suppliers',
  '/power?tab=debt',
  '/power?tab=grid',
  '/credit',
  '/dependencies',
  '/dependencies?tab=graph',
  '/dependencies?tab=suppliers',
  '/alerts',
  // Filtered: the selects show a value and the "Clear filters" link and filtered gap render.
  '/alerts?lab=anthropic&topic=pricing&tier=critical',
  '/alerts?tab=track-record',
  '/theses',
  '/theses/anthropic',
  '/theses/cloudflare',
  '/theses/compute',
  '/incidents',
  '/disclosures',
  '/data',
  '/about',
  '/license',
  '/contact',
]

// One template, N URLs — pages the sweep cannot enumerate ahead of a server:
// the filing pages the sitemap reads from the store (server/routes/
// sitemap.xml.get.ts). They are scanned through the static routes' shared
// components; the patterns are what the coverage test recognises. The compare
// pages are one template over thirty-six pairs; the three in ROUTES stand for
// the rest.
export const DYNAMIC = [/^\/filings\/\d{10}-\d{2}-\d{6}$/, /^\/compare\/[a-z]+-vs-[a-z]+$/]
