// Cloudflare Radar's AI-assistant bots: each bot's share of the requests Radar classes as
// AI assistant traffic, per week. It is the one outside read on the labs' web agents
// (ChatGPT agent, Muse, Grok Bot, Claude-Agent, Google-Agent) beside the fetchers that load
// a page for a chat. Radar's API has no anonymous tier, so a deploy without
// NUXT_CLOUDFLARE_RADAR_TOKEN records this as not configured.
//
// One request covers the 52 weeks before the current one; Radar refuses a range of 374
// days or more. The answer still carries the week in progress, so a week is kept only once
// Radar's own lastUpdated is past its end. Radar reclassifies bots, so a past week can
// change: each run rewrites the weeks it returns, and the raw answer is kept whenever a
// finished week differs.

import type { Observation, Recipe } from '#layers/core/server/recipes/contract'
import { DAY_MS, utcDay } from '#layers/core/shared/utils/dates'

const WEEK_MS = 7 * DAY_MS
const WEEKS = 52

interface RadarAnswer {
  success?: unknown
  result?: {
    serie_0?: Record<string, unknown>
    meta?: { normalization?: unknown; aggInterval?: unknown; lastUpdated?: unknown }
  }
}

/** The Monday 00:00 UTC on or before `ms`. Day 0 (1970-01-01) was a Thursday. */
const mondayOf = (ms: number) => {
  const day = Math.floor(ms / DAY_MS)
  return (day - ((day + 3) % 7)) * DAY_MS
}

export function radarAgentTrafficUrl(now: Date): string {
  const end = mondayOf(now.getTime())
  const iso = (ms: number) => `${utcDay(ms)}T00:00:00Z`
  const query = new URLSearchParams({
    aggInterval: '1w',
    botCategory: 'AI_ASSISTANT',
    limitPerGroup: '100',
    dateStart: iso(end - WEEKS * WEEK_MS),
    dateEnd: iso(end),
    format: 'json',
  })
  return `https://api.cloudflare.com/client/v4/radar/bots/timeseries_groups/BOT?${query}`
}

export function extractAgentTraffic(body: string): Observation[] {
  const doc = JSON.parse(body) as RadarAnswer
  const serie = doc.result?.serie_0
  const meta = doc.result?.meta
  if (doc.success !== true || !serie || !meta) throw new Error('not a Radar timeseries answer')
  if (meta.normalization !== 'PERCENTAGE' || meta.aggInterval !== 'ONE_WEEK')
    throw new Error(`unexpected series: ${String(meta.normalization)}, ${String(meta.aggInterval)}`)
  const updated = Date.parse(String(meta.lastUpdated))
  if (!Number.isFinite(updated)) throw new Error('no lastUpdated in the answer')
  const { timestamps, ...bots } = serie
  if (!Array.isArray(timestamps) || timestamps.length === 0) throw new Error('no weeks')
  const weeks = timestamps.map((t) => {
    const ms = Date.parse(String(t))
    if (!Number.isFinite(ms) || mondayOf(ms) !== ms) throw new Error(`not a Monday: ${String(t)}`)
    return ms
  })
  return Object.entries(bots).flatMap(([bot, values]) => {
    if (!Array.isArray(values) || values.length !== weeks.length)
      throw new Error(`${bot}: values don't match the weeks`)
    return weeks.flatMap((week, i) => {
      // The week Radar is still filling.
      if (week + WEEK_MS > updated) return []
      const value = Number(values[i])
      if (values[i] === null || values[i] === '' || !Number.isFinite(value) || value < 0)
        throw new Error(`${bot}: unreadable share ${String(values[i])}`)
      return [{ key: bot, date: utcDay(week), value, payload: {} }]
    })
  })
}

export const RADAR_AGENT_TRAFFIC: Recipe = {
  id: 'radar-agent-traffic',
  company: 'frontier-labs',
  description:
    'Cloudflare Radar: each AI-assistant bot’s share of AI-assistant requests on Cloudflare’s network, per week',
  url: ({ now }) => radarAgentTrafficUrl(now),
  ext: 'json',
  // A weekly series.
  cadence: 'six-hourly',
  extract: (body) => extractAgentTraffic(body),
  // lastUpdated and the week in progress move on every fetch; a new raw copy
  // is worth keeping only when a finished week does.
  fingerprint: (body) => JSON.stringify(extractAgentTraffic(body)),
  license:
    'CC BY-NC 4.0. Cloudflare Radar. Retrieved from https://radar.cloudflare.com/bots (API: developers.cloudflare.com/radar)',
}
