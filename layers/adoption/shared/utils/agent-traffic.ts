// Which of Cloudflare Radar's AI-assistant bots belong to a tracked lab, and what each does,
// read from Radar's bot directory on 2026-12-19 (radar.cloudflare.com/bots/directory). An
// agent acts for a user in its own browser; a fetcher loads one page a chat asked for.
// Radar's own name is the key, so a bot it renames drops to the remainder until it is
// added here.

import type { LabId } from '#layers/core/shared/types/common'
import { absent, type Measured } from '../../../core/shared/utils/empty-states'

export type AgentTrafficRole = 'agent' | 'fetcher'

export const RADAR_LAB_BOTS: Readonly<Record<string, { lab: LabId; role: AgentTrafficRole }>> = {
  'ChatGPT agent': { lab: 'openai', role: 'agent' },
  'ChatGPT-User': { lab: 'openai', role: 'fetcher' },
  'Claude-Agent': { lab: 'anthropic', role: 'agent' },
  'Claude-User': { lab: 'anthropic', role: 'fetcher' },
  'Google-Agent': { lab: 'google', role: 'agent' },
  'Grok Bot': { lab: 'xai', role: 'agent' },
  Muse: { lab: 'meta', role: 'agent' },
  'Meta-ExternalFetcher': { lab: 'meta', role: 'fetcher' },
  'MistralAI-User': { lab: 'mistral', role: 'fetcher' },
}

/** The key of the remainder series: every bot in the category no tracked lab runs. */
export const AGENT_TRAFFIC_REST = 'rest'

/** A share of AI-assistant requests as the panel prints it: '0.03%', '59.4%'. */
export const trafficPct = (v: number): string => {
  const digits = Math.abs(v) < 1 ? 2 : 1
  return `${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`
}

/** The change between two shares in points, at their precision: '+0.04', '−1.2'. */
export function trafficChange(now: number, before: number): string {
  const digits = Math.abs(now) < 1 || Math.abs(before) < 1 ? 2 : 1
  const d = Number((now - before).toFixed(digits))
  const sign = d > 0 ? '+' : d < 0 ? '−' : ''
  return `${sign}${Math.abs(d).toFixed(digits)}`
}

/** How far back the table's comparison column looks. */
export const AGENT_TRAFFIC_LOOKBACK_WEEKS = 12

export interface AgentTrafficRow {
  key: string
  label: string
  now: Measured
  before: Measured
  /** The change in points. Its gap is the gap of the week it lacks, the newest first. */
  change: Measured
}

/** One bot's line of the table: its newest week, the week twelve weeks earlier, the change. */
export function agentTrafficRow(
  weeks: readonly string[],
  s: { key: string; label: string; values: readonly (number | null)[] },
): AgentTrafficRow {
  const last = weeks.length - 1
  const side = (index: number, what: string): Measured<number> => {
    const name = `Why ${s.label} has no ${what}`
    if (index < 0)
      return {
        value: null,
        gap: absent(
          'notDisclosed',
          'Our record of Radar’s series doesn’t reach back that far yet.',
          name,
        ),
      }
    const value = s.values[index] ?? null
    return value === null
      ? {
          value: null,
          gap: absent(
            'notDisclosed',
            'Cloudflare Radar lists no share for this bot that week.',
            name,
          ),
        }
      : { value, gap: null }
  }
  const now = side(last, 'share in the newest week')
  const before = side(last - AGENT_TRAFFIC_LOOKBACK_WEEKS, 'share twelve weeks earlier')
  const text = (m: Measured<number>): Measured =>
    m.gap ? m : { value: trafficPct(m.value), gap: null }
  const missing = now.gap ?? before.gap
  return {
    key: s.key,
    label: s.label,
    now: text(now),
    before: text(before),
    change: missing
      ? { value: null, gap: { ...missing, name: `Why ${s.label} has no change` } }
      : { value: trafficChange(now.value!, before.value!), gap: null },
  }
}
