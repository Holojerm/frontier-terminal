// Sends one /mcp exchange's usage events (mcp-usage.ts) to PostHog after the
// response, so recording never delays or fails a tool call. Off when there is
// no PostHog key, and in dev.
//
// The caller is a hash of IP and user agent under a salt that changes every
// UTC day and is kept in KV for two days, then gone. That counts distinct
// callers per day, the way /about says page views are counted, and once the
// salt expires nobody can recompute which IP made a call.
//
// A call relayed by Anthropic (it sends x-anthropic-client) gets no caller
// hash: it arrives from Anthropic's egress, whose IP changes from one call to
// the next, so one Cowork conversation hashed to 23 "callers" in 29 calls
// (2026-12-11). Those events count calls, keyed by a per-request id.

import type { H3Event } from 'nitro/h3'

const POSTHOG_BATCH_URL = 'https://us.i.posthog.com/batch/'
const SALT_TTL_S = 2 * 24 * 60 * 60

let salted: { day: string; salt: string } | null = null

/** Today's salt: memoized per isolate, shared through KV. Two isolates racing on a new day may briefly disagree, which only overcounts. */
async function dailySalt(day: string): Promise<string> {
  if (salted?.day === day) return salted.salt
  const key = `mcp-usage:salt:${day}`
  const held = await kv.get(key)
  let salt = typeof held === 'string' ? held : null
  if (!salt) {
    salt = base64url(crypto.getRandomValues(new Uint8Array(32)))
    await kv.set(key, salt, { ttl: SALT_TTL_S })
  }
  salted = { day, salt }
  return salt
}

export interface McpExchange {
  /** The parsed JSON-RPC request body, or null when it wasn't JSON. */
  requestBody: unknown
  response: Response
  startedAt: number
}

export function recordMcpUsage(event: H3Event, exchange: McpExchange): void {
  const config = useRuntimeConfig(event)
  const apiKey = config.public.posthogKey
  if (!apiKey || import.meta.dev || exchange.requestBody === null) return

  const durationMs = Date.now() - exchange.startedAt
  const isJson = (exchange.response.headers.get('content-type') ?? '').includes('application/json')
  // Cloned now, before the original goes back to the client and is read.
  const responseCopy = isJson ? exchange.response.clone() : null
  const vendorClient = getRequestHeader(event, 'x-anthropic-client') ?? null
  const ip = vendorClient ? null : clientIp(event)
  const userAgent = getRequestHeader(event, 'user-agent') ?? null
  const addressTag = mcpAddressTag(getQuery(event).from)

  const send = async () => {
    const responseBody = responseCopy ? await responseCopy.json().catch(() => null) : null
    const day = new Date(exchange.startedAt).toISOString().slice(0, 10)
    const callerId = ip ? await saltedHash(`${ip}|${userAgent ?? ''}`, await dailySalt(day)) : null
    const events = buildMcpEvents(exchange.requestBody, responseBody, {
      startedAt: exchange.startedAt,
      durationMs,
      sessionId: crypto.randomUUID(),
      callerId,
      userAgent,
      vendorClient,
      protocolVersion: getRequestHeader(event, 'mcp-protocol-version') ?? null,
      country: getRequestHeader(event, 'cf-ipcountry') ?? null,
      addressTag,
      httpStatus: exchange.response.status,
      serverName: MCP_SERVER_NAME,
      serverVersion: config.public.buildSha || 'dev',
      toolNames: knownToolNames,
    })
    if (!events.length) return
    const response = await fetch(POSTHOG_BATCH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, batch: events }),
    })
    if (!response.ok) logEvent('warn', 'mcp_usage_unsent', { status: response.status })
  }

  event.waitUntil(
    send().catch((error) => logEvent('warn', 'mcp_usage_unsent', { error: String(error) })),
  )
}
