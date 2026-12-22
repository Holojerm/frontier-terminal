// Who is behind an /mcp call, and where they got the address: the two labels
// that make mcp-usage.ts's events readable. In the first 11 days (December 2026)
// 344 of 349 tool calls were directory crawlers or our own sessions, and only a
// hand sort showed it. Pure, so the test runs it over user agents we have seen.

/**
 * `ours`: the address carries `?from=ours`. `crawler`: names itself as one.
 * `relayed`: arrives from Anthropic's or OpenAI's servers, so a person may be behind it
 * and we can't tell which. `unknown`: everything else, the group worth reading by hand.
 */
export type McpCallerGroup = 'ours' | 'crawler' | 'relayed' | 'unknown'

/** Where each published copy of the address says it was copied from. Untagged: a directory, the registry, or typed. */
const ADDRESS_TAGS = ['site', 'llms', 'readme', 'ours'] as const
export type McpAddressTag = (typeof ADDRESS_TAGS)[number] | 'other'

/** The `from` tag on the address. An unlisted value is `other`: the text is the caller's, so it isn't kept. */
export function mcpAddressTag(from: unknown): McpAddressTag | null {
  if (from === undefined || from === null || from === '') return null
  return ADDRESS_TAGS.find((tag) => tag === from) ?? 'other'
}

// A link or contact in the user agent is the crawler convention ("(+https://example.com/bot)").
// The words cover the ones that skip it. "inspector" is left out: MCP Inspector is a developer's
// tool.
const CRAWLER =
  /https?:\/\/|\(\+|bot\b|crawl|spider|scrape|scan|prob(?:e|er|ing)\b|check(?:er)?\b|census|survey|sweep|index|catalog|directory|registry|marketplace|audit|verif|validat|monitor|health|liveness|observat|inventory|enrich|discover|toolrator|mcpbeat|factanker/i

/** Claude's hosted connector and ChatGPT's: the request comes from their servers. */
const RELAY = /^(?:Claude-User|openai-mcp)\b/i

export function mcpCallerGroup(caller: {
  tag: McpAddressTag | null
  vendorClient: string | null
  userAgent: string | null
  clientName: string | undefined
}): McpCallerGroup {
  if (caller.tag === 'ours') return 'ours'
  // Before the words: a relay's own name is the evidence, whatever client name it passes on.
  if (caller.vendorClient || RELAY.test(caller.userAgent ?? '')) return 'relayed'
  if (CRAWLER.test(caller.userAgent ?? '') || CRAWLER.test(caller.clientName ?? '')) {
    return 'crawler'
  }
  return 'unknown'
}
