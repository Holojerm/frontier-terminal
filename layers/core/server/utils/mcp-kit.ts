// What every tool module shares: the result shapes, the argument schemas,
// the provenance and license text, and the read that serves a payload now or as of a time.

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'

export const MCP_SERVER_NAME = 'frontier-terminal'

/** The JSON API's alert cap: how far back get_alerts searches and get_alert looks. */
export const ALERT_SEARCH_DEPTH = 500

export const ProviderSchema = z
  .enum(PROVIDER_ORDER)
  .describe(
    'One of the nine tracked labs: openai, anthropic, google, xai, meta, mistral, deepseek, alibaba, moonshot.',
  )

// modelKey() output: `model:<provider>:<slug>[:<tier>]` (layers/core/server/utils/contracts/keys.ts),
// the same shape GET /api/prices/<key> accepts.
export const SkuKeySchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^model:[a-z]+:[^\s/]+$/)
  .describe('A SKU key as get_prices lists it in entity_key, e.g. model:xai:grok-4.6:standard.')

/**
 * The SDK's tool-result shape, with the payload sent twice: the text block is
 * what a client that ignores structuredContent (most of them) shows the model,
 * and structuredContent is what a client that reads it gets without
 * re-parsing. The spec recommends exactly this.
 */
export function json<T extends object>(payload: T): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload as Record<string, unknown>,
  }
}

export function failure(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

// All four hints, stated: ChatGPT's directory review checks each one, destructiveHint
// included, and the spec's default for it is true when it is left out.
export const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

// Validated in the handler (parseAsOfQuery), not in the schema: a transform
// does not survive the conversion to the JSON Schema a client is shown.
export const AsOfSchema = z
  .string()
  .optional()
  .describe(
    'Optional point in time, an ISO-8601 timestamp with a zone (e.g. 2026-10-01T12:00:00Z): the payload as the terminal ' +
      'knew it at the end of the UTC day before, with point_in_time naming that midnight (version), how it was made ' +
      '(method) and which keys the change log cannot confirm (unverified). Omitted, the payload is the current one.',
  )

/** A 400 from a point-in-time read (a bad or too-early as_of) is the caller's to fix: say it as a tool error. */
export async function asOfErrors(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run()
  } catch (error) {
    const status = (error as { statusCode?: unknown }).statusCode
    if (error instanceof Error && (error instanceof PointInTimeError || status === 400)) {
      return failure(error.message)
    }
    throw error
  }
}

export const LICENSE =
  `license names the data license, split by age: our compilation and derived numbers from the last ${LICENSE_WINDOW_DAYS} days are ${DATA_LICENSE.short}, ` +
  `older ones ${HISTORY_LICENSE.short} (non-commercial use only), except what we published before ${LICENSE_SPLIT_EFFECTIVE}, which stays ${DATA_LICENSE.short}. ` +
  `A result with as_of older than ${LICENSE_WINDOW_DAYS} days is labeled ${HISTORY_LICENSE.id} in point_in_time.license. Upstream data keeps its own license.`

export const PROVENANCE =
  'Every row carries source_url (the exact page it was read from) and fetched_at (UTC), the fetch that produced its current values; ' +
  'it only moves when they change. A current price row also carries checked_at, the newest read of that page that still showed it, or null. ' +
  'as_of is the newest poll the payload reflects. computed_at is when it was built: a payload is reused until new data arrives, so it can be older than your request. ' +
  LICENSE

/** What `live` reads from the published set, or from the version that stood at `as_of` when the tool was given one. */
export function makeRead(deps: McpDeps) {
  return async <T extends object | null>(
    name: string,
    as_of: string | undefined,
    live: (set: PublishedSet) => Promise<T>,
    key?: string,
  ) => {
    if (as_of === undefined) return live(await deps.published())
    const at = parseAsOfQuery({ as_of }).as_of!
    return deps.publishedAt(name, at, live, key)
  }
}

export interface McpKit {
  server: McpServer
  deps: McpDeps
  read: ReturnType<typeof makeRead>
}
