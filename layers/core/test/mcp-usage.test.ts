import { describe, expect, it } from 'vitest'

import {
  MAX_PARAMETERS_CHARS,
  buildMcpEvents,
  type McpRequestMeta,
} from '../server/utils/mcp-usage'

const META: McpRequestMeta = {
  startedAt: Date.parse('2026-12-10T12:00:00Z'),
  durationMs: 42,
  sessionId: 'session-1',
  callerId: 'caller-hash',
  userAgent: 'Claude-User',
  vendorClient: 'claude-ai',
  protocolVersion: '2025-06-18',
  country: 'US',
  addressTag: null,
  httpStatus: 200,
  serverName: 'frontier-terminal',
  serverVersion: 'abc123',
  toolNames: new Set(['get_prices', 'get_alert']),
}

const rpc = (id: number, method: string, params: Record<string, unknown> = {}) => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
})

describe('buildMcpEvents', () => {
  it('records a tool call with its arguments, intent and outcome, under PostHog’s MCP names', () => {
    const [event, ...rest] = buildMcpEvents(
      rpc(1, 'tools/call', {
        name: 'get_prices',
        arguments: { provider: 'openai', context: '  cheapest frontier model  ' },
      }),
      { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{}' }] } },
      META,
    )
    expect(rest).toEqual([])
    expect(event).toMatchObject({
      event: '$mcp_tool_call',
      distinct_id: 'caller-hash',
      timestamp: '2026-12-10T12:00:00.000Z',
      properties: {
        $mcp_source: 'posthog_mcp_analytics',
        $mcp_tool_name: 'get_prices',
        $mcp_parameters: { provider: 'openai' },
        $mcp_input_keys: ['provider', 'context'],
        $mcp_intent: 'cheapest frontier model',
        $mcp_intent_source: 'context_parameter',
        $mcp_is_error: false,
        $mcp_duration_ms: 42,
        $session_id: 'session-1',
        $mcp_client_user_agent: 'Claude-User',
        $mcp_vendor_client: 'claude-ai',
        $process_person_profile: false,
      },
    })
    expect(event!.properties).not.toHaveProperty('$mcp_error_type')
  })

  it('files a tool’s isError result and a JSON-RPC invalid-params error differently', () => {
    const events = buildMcpEvents(
      [
        rpc(1, 'tools/call', { name: 'get_alert', arguments: { id: 'x' } }),
        rpc(2, 'tools/call', { name: 'get_prices', arguments: { provider: 'nope' } }),
      ],
      [
        {
          jsonrpc: '2.0',
          id: 1,
          result: { isError: true, content: [{ type: 'text', text: 'No alert x.' }] },
        },
        { jsonrpc: '2.0', id: 2, error: { code: -32602, message: 'Invalid arguments' } },
      ],
      META,
    )
    expect(events.map((e) => e.properties)).toMatchObject([
      { $mcp_is_error: true, $mcp_error_type: 'tool_error', $mcp_error_message: 'No alert x.' },
      {
        $mcp_is_error: true,
        $mcp_error_type: 'validation',
        $mcp_error_message: 'Invalid arguments',
      },
    ])
  })

  it('skips a tool the server doesn’t have, and protocol noise like ping and notifications', () => {
    const events = buildMcpEvents(
      [
        rpc(1, 'tools/call', { name: 'get_everything' }),
        rpc(2, 'ping'),
        { jsonrpc: '2.0', method: 'notifications/initialized' },
      ],
      [],
      META,
    )
    expect(events).toEqual([])
  })

  it('records initialize with the client’s own name, and tools/list, for discovery', () => {
    const events = buildMcpEvents(
      [
        rpc(1, 'initialize', { clientInfo: { name: 'claude-ai', version: '1.0' } }),
        rpc(2, 'tools/list'),
      ],
      [
        { id: 1, result: {} },
        { id: 2, result: { tools: [] } },
      ],
      META,
    )
    expect(events.map((e) => [e.event, e.properties.$mcp_client_name])).toEqual([
      ['$mcp_initialize', 'claude-ai'],
      ['$mcp_tools_list', 'claude-ai'],
    ])
  })

  it('names a 2026-07-28 client from the clientInfo it sends in each request’s _meta', () => {
    const [event] = buildMcpEvents(
      rpc(1, 'tools/call', {
        name: 'get_prices',
        _meta: { 'io.modelcontextprotocol/clientInfo': { name: 'claude-ai', version: '2.0' } },
      }),
      { id: 1, result: { content: [] } },
      { ...META, protocolVersion: '2026-07-28' },
    )
    expect(event!.properties).toMatchObject({
      $mcp_client_name: 'claude-ai',
      $mcp_client_version: '2.0',
    })
  })

  it('cuts oversized arguments to a string and leaves out an empty context', () => {
    const big = 'x'.repeat(MAX_PARAMETERS_CHARS + 10)
    const [event] = buildMcpEvents(
      rpc(1, 'tools/call', { name: 'get_prices', arguments: { query: big, context: '   ' } }),
      { id: 1, result: { content: [] } },
      META,
    )
    const parameters = event!.properties.$mcp_parameters as { truncated: string }
    expect(parameters.truncated).toHaveLength(MAX_PARAMETERS_CHARS)
    expect(event!.properties).not.toHaveProperty('$mcp_intent')
  })

  it('counts a call with no response as an error, and falls back to the session id without a caller', () => {
    const [event] = buildMcpEvents(rpc(7, 'tools/call', { name: 'get_prices' }), null, {
      ...META,
      callerId: null,
    })
    expect(event!.distinct_id).toBe('session-1')
    expect(event!.properties).toMatchObject({ $mcp_is_error: true, $mcp_error_type: 'no_response' })
  })

  it('labels the caller and the address, and names the lists a filter left empty', () => {
    const payload = { rows: [], reach: [1], license: {} }
    const [event] = buildMcpEvents(
      rpc(1, 'tools/call', { name: 'get_prices', arguments: { provider: 'mistral' } }),
      { id: 1, result: { content: [], structuredContent: payload } },
      { ...META, vendorClient: null, userAgent: 'claude-code/2.1', addressTag: 'site' },
    )
    expect(event!.properties).toMatchObject({
      mcp_caller_group: 'unknown',
      mcp_address_tag: 'site',
      mcp_http_status: 200,
      mcp_result_chars: JSON.stringify(payload).length,
      mcp_result_empty_lists: ['rows'],
    })
  })

  it('records a request the transport refused as an error, though the refusal names no id', () => {
    const [event] = buildMcpEvents(
      rpc(1, 'tools/list'),
      { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Unsupported version' } },
      { ...META, httpStatus: 400 },
    )
    expect(event!.properties).toMatchObject({
      $mcp_is_error: true,
      $mcp_error_type: 'http_400',
      $mcp_error_message: 'Unsupported version',
      mcp_http_status: 400,
    })
  })
})
