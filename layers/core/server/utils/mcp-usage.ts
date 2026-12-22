// MCP usage as PostHog MCP Analytics events, built from one /mcp exchange: the
// JSON-RPC request body and the JSON response the server sent back. Pure, so
// the test drives it with literal bodies; the route sends what it returns
// (mcp-usage-send.ts).
//
// The event and property names are PostHog's own (posthog.com/docs/mcp-analytics/events),
// so its MCP reports read these with no setup. The tools are read-only over
// public data, so arguments are kept whole up to a size cap. The caller is a
// daily hash, never an IP. Our own properties carry no $: mcp_caller_group and
// mcp_address_tag (mcp-caller.ts), mcp_http_status, and what the answer held.

/** The JSON-RPC methods worth an event. Everything else (ping, notifications) is protocol noise. */
const TRACKED = new Set(['initialize', 'tools/list', 'tools/call'])

/** Longest serialized arguments kept as an object; longer ones are kept as a cut string. */
export const MAX_PARAMETERS_CHARS = 2000
const MAX_INTENT_CHARS = 2048
const MAX_ERROR_CHARS = 300
const MAX_USER_AGENT_CHARS = 256

export interface McpRequestMeta {
  /** When the request arrived, ms since the epoch. */
  startedAt: number
  durationMs: number
  /** A fresh id per HTTP request: stateless, so there is no protocol session to use. */
  sessionId: string
  /** Daily salted hash of the caller (mcp-usage-send.ts), or null when there is no IP or the call was relayed. */
  callerId: string | null
  userAgent: string | null
  vendorClient: string | null
  protocolVersion: string | null
  country: string | null
  /** The `from` tag on the address the caller used (mcp-caller.ts). */
  addressTag: McpAddressTag | null
  httpStatus: number
  serverName: string
  serverVersion: string
  /** Names the server registered: a tools/call naming anything else is not recorded. */
  toolNames: ReadonlySet<string>
}

export interface PostHogEvent {
  event: string
  distinct_id: string
  timestamp: string
  properties: Record<string, unknown>
}

interface RpcMessage {
  id: string | number | null
  method: string
  params: Record<string, unknown>
}

interface RpcOutcome {
  isError: boolean
  errorType?: string
  errorMessage?: string
  /** Length of the answer as JSON text: what it costs the agent to read. */
  chars?: number
  /** Top-level lists that came back empty, by name: a filter that matched nothing. */
  emptyLists?: string[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asList = (body: unknown): unknown[] => (Array.isArray(body) ? body : [body])

const cut = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text)

const idOf = (message: Record<string, unknown>): string | number | null =>
  typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null

/** The tracked requests in a body, single or batched. Anything malformed is skipped. */
export function parseRpcRequests(body: unknown): RpcMessage[] {
  return asList(body).flatMap((message) => {
    if (!isRecord(message) || typeof message.method !== 'string') return []
    if (!TRACKED.has(message.method)) return []
    const params = isRecord(message.params) ? message.params : {}
    return [{ id: idOf(message), method: message.method, params }]
  })
}

/** Each response's outcome by request id: a JSON-RPC error, a tool's isError result, or success. */
export function parseRpcOutcomes(body: unknown): Map<string | number, RpcOutcome> {
  const outcomes = new Map<string | number, RpcOutcome>()
  for (const message of asList(body)) {
    if (!isRecord(message)) continue
    const id = idOf(message)
    if (id === null) continue
    if (isRecord(message.error)) {
      const { code, message: text } = message.error
      outcomes.set(id, {
        isError: true,
        // -32602 is invalid params: the agent's mistake, which PostHog files as validation.
        errorType: code === -32602 ? 'validation' : 'rpc_error',
        errorMessage: typeof text === 'string' ? cut(text, MAX_ERROR_CHARS) : undefined,
      })
    } else if (isRecord(message.result) && message.result.isError === true) {
      outcomes.set(id, {
        isError: true,
        errorType: 'tool_error',
        errorMessage: firstText(message.result.content),
      })
    } else {
      outcomes.set(id, { isError: false, ...answerShape(message.result) })
    }
  }
  return outcomes
}

function answerShape(result: unknown): Pick<RpcOutcome, 'chars' | 'emptyLists'> {
  if (!isRecord(result) || !isRecord(result.structuredContent)) return {}
  const payload = result.structuredContent
  return {
    chars: JSON.stringify(payload).length,
    emptyLists: Object.keys(payload).filter((key) => {
      const value = payload[key]
      return Array.isArray(value) && value.length === 0
    }),
  }
}

/** The transport's refusal of a whole request, which names no request id to match an outcome by. */
function refusal(status: number, body: unknown): RpcOutcome | undefined {
  if (status < 400) return undefined
  const error = isRecord(body) && isRecord(body.error) ? body.error : {}
  return {
    isError: true,
    errorType: `http_${status}`,
    errorMessage:
      typeof error.message === 'string' ? cut(error.message, MAX_ERROR_CHARS) : undefined,
  }
}

function firstText(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const block = content.find((c) => isRecord(c) && c.type === 'text' && typeof c.text === 'string')
  return isRecord(block) ? cut(block.text as string, MAX_ERROR_CHARS) : undefined
}

/** Arguments minus `context` (it goes to $mcp_intent), whole when small, else a cut string. */
function splitArguments(raw: unknown): { parameters: unknown; keys: string[]; intent?: string } {
  const args = isRecord(raw) ? raw : {}
  const { context, ...rest } = args
  const serialized = JSON.stringify(rest)
  const intent =
    typeof context === 'string' && context.trim()
      ? cut(context.trim(), MAX_INTENT_CHARS)
      : undefined
  return {
    parameters:
      serialized.length > MAX_PARAMETERS_CHARS
        ? { truncated: cut(serialized, MAX_PARAMETERS_CHARS) }
        : rest,
    keys: Object.keys(args),
    intent,
  }
}

/** Where 2026-07-28 clients name themselves: there is no initialize, so it rides on every request. */
const CLIENT_INFO_META_KEY = 'io.modelcontextprotocol/clientInfo'

/** The client's self-reported name and version: initialize's clientInfo, else any request's _meta. */
function clientInfo(messages: RpcMessage[]): { name?: string; version?: string } {
  const init = messages.find((m) => m.method === 'initialize')
  const fromMeta = messages
    .map((m) => (isRecord(m.params._meta) ? m.params._meta[CLIENT_INFO_META_KEY] : undefined))
    .find(isRecord)
  const info = (init && isRecord(init.params.clientInfo) ? init.params.clientInfo : fromMeta) ?? {}
  return {
    name: typeof info.name === 'string' ? info.name : undefined,
    version: typeof info.version === 'string' ? info.version : undefined,
  }
}

/** PostHog events for one exchange: one per tracked request, in request order. */
export function buildMcpEvents(
  requestBody: unknown,
  responseBody: unknown,
  meta: McpRequestMeta,
): PostHogEvent[] {
  const messages = parseRpcRequests(requestBody)
  if (!messages.length) return []
  const outcomes = parseRpcOutcomes(responseBody)
  const refused = refusal(meta.httpStatus, responseBody)
  const client = clientInfo(messages)

  const common: Record<string, unknown> = {
    $mcp_source: 'posthog_mcp_analytics',
    $session_id: meta.sessionId,
    $mcp_server_name: meta.serverName,
    $mcp_server_version: meta.serverVersion,
    $mcp_duration_ms: meta.durationMs,
    $mcp_client_name: client.name,
    $mcp_client_version: client.version,
    $mcp_client_user_agent: meta.userAgent ? cut(meta.userAgent, MAX_USER_AGENT_CHARS) : undefined,
    $mcp_vendor_client: meta.vendorClient ?? undefined,
    $mcp_protocol_version: meta.protocolVersion ?? undefined,
    country: meta.country ?? undefined,
    mcp_caller_group: mcpCallerGroup({
      tag: meta.addressTag,
      vendorClient: meta.vendorClient,
      userAgent: meta.userAgent,
      clientName: client.name,
    }),
    mcp_address_tag: meta.addressTag ?? undefined,
    mcp_http_status: meta.httpStatus,
    // Anonymous callers: no person profile, and no geo lookup on the Worker's own IP.
    $process_person_profile: false,
    $geoip_disable: true,
  }
  const distinctId = meta.callerId ?? meta.sessionId
  const timestamp = new Date(meta.startedAt).toISOString()

  return messages.flatMap((message): PostHogEvent[] => {
    const outcome = (message.id === null ? undefined : outcomes.get(message.id)) ?? refused
    const errorDetail = (fallback?: string) => ({
      $mcp_error_type: outcome?.errorType ?? fallback,
      $mcp_error_message: outcome?.errorMessage,
    })
    const base = { distinct_id: distinctId, timestamp }

    if (message.method === 'tools/call') {
      const name = message.params.name
      // A name the server doesn't have is whatever the agent typed: recording it would invent tools.
      if (typeof name !== 'string' || !meta.toolNames.has(name)) return []
      const { parameters, keys, intent } = splitArguments(message.params.arguments)
      return [
        {
          ...base,
          event: '$mcp_tool_call',
          properties: {
            ...common,
            $mcp_tool_name: name,
            $mcp_parameters: parameters,
            $mcp_input_keys: keys,
            ...(intent ? { $mcp_intent: intent, $mcp_intent_source: 'context_parameter' } : {}),
            $mcp_is_error: outcome?.isError ?? true,
            ...(outcome?.isError === false
              ? { mcp_result_chars: outcome.chars, mcp_result_empty_lists: outcome.emptyLists }
              : errorDetail('no_response')),
          },
        },
      ]
    }

    const event = message.method === 'initialize' ? '$mcp_initialize' : '$mcp_tools_list'
    return [
      {
        ...base,
        event,
        properties: {
          ...common,
          $mcp_is_error: outcome?.isError ?? false,
          ...(outcome?.isError ? errorDetail() : {}),
        },
      },
    ]
  })
}
