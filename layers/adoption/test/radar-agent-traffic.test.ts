import { describe, expect, it } from 'vitest'

import answer from '~~/fixtures/recipes/radar-agent-traffic.json?raw'
import { EXPORT_WITHHELD_RECIPE } from '#layers/core/server/export-tables/recipes'
import {
  CLOUDFLARE_RADAR_TOKEN_UNSET,
  createFetcher,
  needsCloudflareRadarToken,
} from '#layers/core/server/utils/pipeline-fetch'
import {
  RADAR_AGENT_TRAFFIC,
  extractAgentTraffic,
  radarAgentTrafficUrl,
} from '../server/recipes/radar-agent-traffic'
import { RADAR_LAB_BOTS, agentTrafficRow } from '../shared/utils/agent-traffic'

// The Radar recipe against the answer fetched 2026-12-19T16:46Z (fixtures/recipes/,
// committed whole). Radar's lastUpdated was 2026-12-19T08:30Z, so the week of 2026-12-14
// was still filling. The golden values are Radar's own.

const obs = extractAgentTraffic(answer)
const at = (key: string, date: string) => obs.find((o) => o.key === key && o.date === date)
const edit = (
  change: (doc: {
    result: { serie_0: Record<string, string[]>; meta: Record<string, unknown> }
  }) => void,
) => {
  const doc = JSON.parse(answer)
  change(doc)
  return JSON.stringify(doc)
}

describe('Cloudflare Radar agent traffic', () => {
  it('reads each bot’s weekly share of AI-assistant requests', () => {
    expect(at('ChatGPT agent', '2026-12-07')!.value).toBe(59.404156)
    expect(at('Muse', '2026-12-07')!.value).toBe(18.578638)
    expect(at('Claude-Agent', '2026-12-07')!.value).toBe(0.268095)
    expect(at('Grok Bot', '2026-12-07')!.value).toBe(0.034354)
    expect(at('ChatGPT-User', '2025-12-15')!.value).toBe(91.778439)
    // A week before a bot existed is Radar's 0, a figure.
    expect(at('Muse', '2025-12-15')!.value).toBe(0)
  })

  it('leaves out the week Radar is still filling', () => {
    const weeks = [...new Set(obs.map((o) => o.date))].sort()
    expect(weeks).toHaveLength(52)
    expect([weeks[0], weeks.at(-1)]).toEqual(['2025-12-15', '2026-12-07'])
    // Once lastUpdated is past its Sunday, the week counts.
    const later = edit((d) => (d.result.meta.lastUpdated = '2026-12-21T00:00:00Z'))
    expect(extractAgentTraffic(later).some((o) => o.date === '2026-12-14')).toBe(true)
  })

  it('a finished week’s shares add up to all of the category', () => {
    const total = obs.filter((o) => o.date === '2026-12-07').reduce((s, o) => s + o.value!, 0)
    expect(total).toBeCloseTo(100, 3)
  })

  it('asks for the 52 weeks before the current one, on the host that takes the token', () => {
    const url = new URL(radarAgentTrafficUrl(new Date('2026-12-19T16:00:00Z')))
    expect(url.searchParams.get('dateStart')).toBe('2025-12-15T00:00:00Z')
    expect(url.searchParams.get('dateEnd')).toBe('2026-12-14T00:00:00Z')
    expect(url.searchParams.get('botCategory')).toBe('AI_ASSISTANT')
    expect(needsCloudflareRadarToken(url.href)).toBe(true)
    // A Monday asks up to itself.
    const monday = new URL(radarAgentTrafficUrl(new Date('2026-12-14T00:00:00Z')))
    expect(monday.searchParams.get('dateEnd')).toBe('2026-12-14T00:00:00Z')
  })

  it('fingerprints the finished weeks, not the clock or the week in progress', () => {
    const fingerprint = RADAR_AGENT_TRAFFIC.fingerprint!
    const moved = edit((d) => {
      d.result.meta.lastUpdated = '2026-12-19T14:30:00Z'
      d.result.serie_0['ChatGPT agent']![52] = '63.9'
    })
    expect(fingerprint(moved)).toBe(fingerprint(answer))
    const restated = edit((d) => (d.result.serie_0['ChatGPT agent']![51] = '59.5'))
    expect(fingerprint(restated)).not.toBe(fingerprint(answer))
  })

  it('throws on an answer it does not know', () => {
    expect(() => extractAgentTraffic('{"success":false,"errors":[{"code":2001}]}')).toThrow(
      /not a Radar/,
    )
    expect(() =>
      extractAgentTraffic(edit((d) => (d.result.meta.normalization = 'MIN0_MAX'))),
    ).toThrow(/unexpected series/)
    expect(() => extractAgentTraffic(edit((d) => (d.result.serie_0.Muse![3] = 'n/a')))).toThrow(
      /Muse: unreadable share/,
    )
    expect(() => extractAgentTraffic(edit((d) => d.result.serie_0.Muse!.pop()))).toThrow(
      /don't match the weeks/,
    )
    expect(() =>
      extractAgentTraffic(edit((d) => (d.result.serie_0.timestamps![0] = '2025-12-16T00:00:00Z'))),
    ).toThrow(/not a Monday/)
  })

  it('is skipped without a token, and sends it to Radar only', async () => {
    const calls: { url: string; authorization: string | null }[] = []
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(input),
        authorization: new Headers(init?.headers).get('authorization'),
      })
      return new Response(answer, { status: 200 })
    }) as typeof globalThis.fetch
    const app = {
      secContactEmail: '',
      appUrl: 'https://example.test',
      fetch,
      sleep: async () => {},
    }
    const radar = {
      source_id: RADAR_AGENT_TRAFFIC.id,
      url: radarAgentTrafficUrl(new Date('2026-12-19T16:00:00Z')),
      ext: 'json',
    }
    const other = { source_id: 'o', url: 'https://api.cloudflare.com/client/v4/ips', ext: 'json' }

    expect(await createFetcher(app)(radar)).toEqual({
      ok: false,
      status: null,
      detail: CLOUDFLARE_RADAR_TOKEN_UNSET,
      skipped: true,
    })
    expect(calls).toHaveLength(0)

    const keyed = createFetcher({ ...app, cloudflareRadarToken: ' cf-test ' })
    expect((await keyed(radar)).ok).toBe(true)
    expect((await keyed(other)).ok).toBe(true)
    expect(calls).toEqual([
      { url: radar.url, authorization: 'Bearer cf-test' },
      { url: other.url, authorization: null },
    ])
  })

  it('is the recipe /export withholds, and every lab bot is one Radar lists', () => {
    expect(EXPORT_WITHHELD_RECIPE).toBe(RADAR_AGENT_TRAFFIC.id)
    const listed = new Set(obs.map((o) => o.key))
    for (const bot of Object.keys(RADAR_LAB_BOTS)) expect(listed, bot).toContain(bot)
  })
})

describe('agent traffic table row', () => {
  const weeks = Array.from({ length: 13 }, (_, i) => `w${i}`)
  const values = [4.26, ...Array.from({ length: 11 }, () => 5), 18.58]

  it('prints the newest week, the week twelve weeks earlier and the change in points', () => {
    const row = agentTrafficRow(weeks, { key: 'Muse', label: 'Muse', values })
    expect([row.now.value, row.before.value, row.change.value]).toEqual(['18.6%', '4.3%', '+14.3'])
    const small = agentTrafficRow(weeks, {
      key: 'Grok Bot',
      label: 'Grok Bot',
      values: [0.98, ...Array.from({ length: 11 }, () => 0), 0.034],
    })
    expect([small.now.value, small.before.value, small.change.value]).toEqual([
      '0.03%',
      '0.98%',
      '−0.95',
    ])
  })

  it('states a gap, never a 0, where a week has no share', () => {
    const short = agentTrafficRow(weeks.slice(0, 5), {
      key: 'Muse',
      label: 'Muse',
      values: values.slice(0, 5),
    })
    expect(short.before.gap?.reason).toMatch(/doesn’t reach back/)
    expect(short.change.gap?.name).toBe('Why Muse has no change')
    const blank = agentTrafficRow(weeks, {
      key: 'Muse',
      label: 'Muse',
      values: [...values.slice(0, 12), null],
    })
    expect(blank.now.gap?.reason).toMatch(/lists no share/)
    expect(blank.change.value).toBeNull()
  })
})
