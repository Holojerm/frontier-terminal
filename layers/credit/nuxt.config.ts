// The credit layer: what the market charged the companies behind the AI build for their
// debt, read from their own SEC filings (pricing term sheets and 8-K pricing releases),
// plus the Treasury par curve the 8-K coupons are set against (docs/credit-rerating.md).
// Builds on core and companies (domains.config.ts); registers its tables, MCP tools and
// export tables through server/registries/ and server/db/schema.ts.
export default defineNuxtConfig({
  $meta: { name: 'credit' },
})
