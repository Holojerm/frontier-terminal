import { describe, expect, it } from 'vitest'

import { mcpAddressTag, mcpCallerGroup } from '../server/utils/mcp-caller'

const group = (userAgent: string | null, clientName?: string, vendorClient: string | null = null) =>
  mcpCallerGroup({ tag: null, vendorClient, userAgent, clientName })

describe('mcpCallerGroup', () => {
  it.each([
    ['BrickBlueBot/0.1 (+https://brick.blue/bot; agentic-web registry)', undefined],
    ['agent2tool-verify/1.0', undefined],
    ['mcp-probe/0.1', undefined],
    ['AgenticMarketIntel/0.1 (+research POC)', undefined],
    ['Level-AI-directory-check/1', undefined],
    [null, 'toolrator-checker'],
    ['Go-http-client/2.0', 'beyond-probe'],
    ['python-requests/2.33.0', 'posthog-mcp-registry-probe'],
  ])('files %s (%s) as a crawler', (userAgent, clientName) => {
    expect(group(userAgent, clientName)).toBe('crawler')
  })

  it.each([
    ['Claude-User', 'Anthropic/ClaudeAI', 'ClaudeCode'],
    ['Claude-User', undefined, null],
    ['openai-mcp/1.0.0', 'openai-mcp', null],
  ])('files %s (%s) as relayed', (userAgent, clientName, vendorClient) => {
    expect(group(userAgent, clientName, vendorClient)).toBe('relayed')
  })

  it.each([
    ['DataResearchClient/0.1', 'DataResearchClient'],
    ['mcp/1.0.0', undefined],
    ['claude-code/2.1.281 (cli)', 'claude-code'],
    ['node', 'inspector-cli'],
    ['python-httpx/0.28.1', 'mcp'],
    ['Cursor/1.9', 'cursor-vscode'],
    [null, undefined],
  ])('leaves %s (%s) unknown, so someone reads it', (userAgent, clientName) => {
    expect(group(userAgent, clientName)).toBe('unknown')
  })

  it('takes our own tag over any name', () => {
    expect(
      mcpCallerGroup({
        tag: 'ours',
        vendorClient: 'ClaudeCode',
        userAgent: 'Claude-User',
        clientName: undefined,
      }),
    ).toBe('ours')
  })
})

describe('mcpAddressTag', () => {
  it('keeps a tag we publish, and never the text of one we don’t', () => {
    expect(mcpAddressTag('site')).toBe('site')
    expect(mcpAddressTag(undefined)).toBeNull()
    expect(mcpAddressTag('someone@example.com')).toBe('other')
    expect(mcpAddressTag(['site', 'ours'])).toBe('other')
  })
})
