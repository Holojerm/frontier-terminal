// Counts the pages an AI assistant loads to answer someone, as one PostHog
// `assistant_fetch` event each. No browser script runs on these loads, so the
// page-view analytics never see them. Pure, so the test drives it with literal
// requests; plugins/assistant-fetch.ts sends what it returns.
//
// A count of fetches, never of people: one question can load several pages, and
// the request comes from the assistant's servers and says nothing about who asked.
// A user agent can be faked, so the event keeps the network it came from.

/** Agents that fetch because a person asked. A vendor's crawlers (OAI-SearchBot, GPTBot) stay out: nobody is waiting on those. */
const ASSISTANTS: { name: string; userAgent: RegExp }[] = [
  { name: 'chatgpt', userAgent: /\bChatGPT-User\b/i },
]

const MAX_PATH_CHARS = 256
const MAX_USER_AGENT_CHARS = 256

export interface AssistantRequest {
  method: string
  /** The path only: a digest link's query string holds a token. */
  pathname: string
  userAgent: string | null
  status: number
  contentType: string | null
  /** Cloudflare's `request.cf`: absent in dev and tests. */
  cf: unknown
  at: number
  /** A fresh id per fetch: there is no caller to count. */
  id: string
}

/** The event for a request, or null when no assistant made it. */
export function assistantFetchEvent(request: AssistantRequest): PostHogEvent | null {
  // robots.txt is the agent asking for permission, not reading an answer.
  if (request.method !== 'GET' || request.pathname === '/robots.txt') return null
  const userAgent = request.userAgent ?? ''
  const assistant = ASSISTANTS.find((a) => a.userAgent.test(userAgent))
  if (!assistant) return null

  const cf = (typeof request.cf === 'object' ? request.cf : null) as {
    asn?: unknown
    asOrganization?: unknown
  } | null
  return {
    event: 'assistant_fetch' satisfies AnalyticsEvent,
    distinct_id: request.id,
    timestamp: new Date(request.at).toISOString(),
    properties: {
      assistant: assistant.name,
      path: request.pathname.slice(0, MAX_PATH_CHARS),
      status: request.status,
      content_type: request.contentType?.split(';')[0]?.trim() || undefined,
      user_agent: userAgent.slice(0, MAX_USER_AGENT_CHARS),
      asn: typeof cf?.asn === 'number' ? cf.asn : undefined,
      as_organization:
        typeof cf?.asOrganization === 'string' ? cf.asOrganization || undefined : undefined,
      // No person profile, and no geo lookup on the Worker's own IP.
      $process_person_profile: false,
      $geoip_disable: true,
    },
  }
}
