import { describe, expect, it } from 'vitest'

import { assistantFetchEvent, type AssistantRequest } from '../server/utils/assistant-fetch'

const CHATGPT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot'
const OAI_SEARCH =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot'

const REQUEST: AssistantRequest = {
  method: 'GET',
  pathname: '/rankings',
  userAgent: CHATGPT,
  status: 200,
  contentType: 'text/html;charset=utf-8',
  cf: { asn: 8075, asOrganization: 'Microsoft Corporation', city: 'Boydton' },
  at: Date.parse('2026-12-29T12:00:00Z'),
  id: 'fetch-1',
}

describe('assistantFetchEvent', () => {
  it('records the page ChatGPT loaded, how it was answered and the network it came from', () => {
    expect(assistantFetchEvent(REQUEST)).toEqual({
      event: 'assistant_fetch',
      distinct_id: 'fetch-1',
      timestamp: '2026-12-29T12:00:00.000Z',
      properties: {
        assistant: 'chatgpt',
        path: '/rankings',
        status: 200,
        content_type: 'text/html',
        user_agent: CHATGPT,
        asn: 8075,
        as_organization: 'Microsoft Corporation',
        $process_person_profile: false,
        $geoip_disable: true,
      },
    })
  })

  it('records a refusal, so ChatGPT being rate limited shows up', () => {
    expect(assistantFetchEvent({ ...REQUEST, status: 429 })?.properties.status).toBe(429)
  })

  it.each([undefined, null, 'x', {}])('survives a request.cf of %s', (cf) => {
    expect(assistantFetchEvent({ ...REQUEST, cf })?.properties.asn).toBeUndefined()
  })

  it.each([
    ['OpenAI’s search crawler', { userAgent: OAI_SEARCH }],
    ['a browser', { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/160.0.0.0 Safari/537.36' }],
    ['no user agent', { userAgent: null }],
    ['a HEAD request', { method: 'HEAD' }],
    ['robots.txt', { pathname: '/robots.txt' }],
  ])('ignores %s', (_, change) => {
    expect(assistantFetchEvent({ ...REQUEST, ...change })).toBeNull()
  })
})
