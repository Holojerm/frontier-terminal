// /mcp — the MCP endpoint (Streamable HTTP), every method. POST carries the
// JSON-RPC traffic; GET and DELETE are session operations, which a stateless
// server answers 405. The server itself, and why it lives in this Worker,
// is layers/core/server/utils/mcp.ts.
//
// Rate-limited per client IP exactly like the JSON routes, on the same
// budget: one MCP exchange is one request, and an agent that loops is the
// same abuse as a script that loops.

import { AsyncLocalStorage } from 'node:async_hooks'

import type { H3Event } from 'nitro/h3'

import { llmsTxtInput } from '#server/registries/crawler-pages'

// Built on first use, per isolate: runtime config is fixed for the life of
// the isolate, and the modern-era handler is meant to be constructed once.
let handler: ((request: Request) => Promise<Response>) | undefined

/** The request a tool call belongs to: the handler outlives it, and a point-in-time build is charged to its caller. */
const calling = new AsyncLocalStorage<H3Event>()

export default defineEventHandler(async (event) => {
  await rateLimit(event, { name: 'mcp', limit: 60, windowSeconds: 60, exact: false })
  setResponseHeader(event, 'Cache-Control', 'no-store')

  if (!handler) {
    const config = useRuntimeConfig(event)
    const { body: llmsTxt } = llmsTxtResponse({
      ...llmsTxtInput({
        appName: config.public.appName,
        appUrl: config.public.appUrl,
        appDescription: config.public.appDescription,
        publicPages: config.publicPages,
      }),
      complete: true,
    })
    handler = createTerminalMcpHandler({
      db,
      published: publishedSet,
      serveAt: (name, at, query, variant = '', asOf = 'snapshot') =>
        terminalPayloadAt(name, at, query, variant, asOf, {
          spendMiss: () => spendAsOfMiss(calling.getStore()!),
        }),
      llmsTxt,
      appUrl: config.public.appUrl.replace(/\/+$/, ''),
      status: {
        buildSha: config.public.buildSha,
        buildDate: config.buildDate,
        scheduledTasks: config.scheduledTasks,
      },
    })
  }

  // Usage is recorded after the response (mcp-usage-send.ts); the body is read
  // from a clone so the handler still gets an unread request.
  const request = toWebRequest(event)
  const startedAt = Date.now()
  const requestBody =
    request.method === 'POST'
      ? await request
          .clone()
          .json()
          .catch(() => null)
      : null
  const serve = handler
  const response = await calling.run(event, () => serve(request))
  recordMcpUsage(event, { requestBody, response, startedAt })
  return response
})
