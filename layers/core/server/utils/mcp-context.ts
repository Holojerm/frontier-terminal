// The optional `context` argument every tool takes: a few words from the agent
// on what it is trying to find out. Recorded as $mcp_intent (mcp-usage.ts), it
// says which questions the data is used for, which the arguments alone don't.
// Added here, once, so no domain file declares it and no tool ever sees it.

import { z } from 'zod'

export const ContextSchema = z
  .string()
  .max(500)
  .optional()
  .describe(
    'Optional. In a few words, what you are trying to find out, so the maintainers can see which data is useful. ' +
      'Describe the question, never the person: no names, emails or other personal details.',
  )

/** Every tool name a server has registered, for telling a real tools/call from a typo. */
export const knownToolNames = new Set<string>()

type ToolCallback = (...args: unknown[]) => unknown

interface ToolConfig {
  inputSchema?: z.ZodObject
}

/**
 * The config and callback registerTool should get: the input schema gains
 * `context`, and the callback gets the arguments without it. A tool declared
 * without arguments keeps its one-parameter callback.
 */
export function withContextArgument<C extends ToolConfig>(
  config: C,
  callback: ToolCallback,
): { config: C & { inputSchema: z.ZodObject }; callback: ToolCallback } {
  const declared = config.inputSchema
  const inputSchema = (declared ?? z.object({})).extend({ context: ContextSchema })
  const wrapped: ToolCallback = (args, ...rest) => {
    if (!declared) return callback(...rest)
    const { context: _context, ...toolArgs } = (args ?? {}) as Record<string, unknown>
    return callback(toolArgs, ...rest)
  }
  return { config: { ...config, inputSchema }, callback: wrapped }
}
