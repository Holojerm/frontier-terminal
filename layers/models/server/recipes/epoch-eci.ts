// Epoch AI's Capabilities Index (CC BY 4.0): one score per model, fitted from over
// 50 benchmarks, with a credible interval, the release date and whether the
// weights are open. Epoch refits the whole index when it adds benchmarks, so a
// model's score can move after release. So each changed file is stored whole
// under its run date, and a read takes the newest date's rows: the file as
// fetched, never a mix of fits.

import type { Observation, Recipe } from '#layers/core/server/recipes/contract'
import { parseCsv } from '#layers/core/server/recipes/csv'

/** Epoch's `Accessibility group`, the open/closed split the frontier is drawn on. */
export const ECI_GROUPS = ['Closed weights', 'Open weights', 'Other'] as const
export type EciGroup = (typeof ECI_GROUPS)[number]

function column(row: Record<string, string>, field: string): string {
  const v = row[field]
  if (v === undefined) throw new Error(`no ${field} column`)
  return v.trim()
}

function num(row: Record<string, string>, field: string): number {
  const raw = column(row, field)
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) throw new Error(`${field} is not a number: ${raw}`)
  return n
}

/** One observation per model, dated the run; the release date is in the payload. */
export function extractEci(body: string, ctx: { date: string }): Observation[] {
  const rows = parseCsv(body)
  if (rows.length === 0) throw new Error('no rows')
  return rows.map((r) => {
    const model = column(r, 'Model')
    if (model === '') throw new Error('a row has no model')
    const released = column(r, 'date')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(released)) {
      throw new Error(`${model}: date is not a day: ${released}`)
    }
    const group = column(r, 'Accessibility group')
    if (!(ECI_GROUPS as readonly string[]).includes(group)) {
      throw new Error(`${model}: unknown accessibility group: ${group}`)
    }
    const eci = num(r, 'eci')
    // Epoch's anchor models (GPT-5 at 150, Claude 3.5 Sonnet at 130) fix the
    // scale and carry no interval; any other row needs both bounds.
    const blank = column(r, 'eci_ci_low') === '' && column(r, 'eci_ci_high') === ''
    const ciLow = blank ? null : num(r, 'eci_ci_low')
    const ciHigh = blank ? null : num(r, 'eci_ci_high')
    if (ciLow !== null && ciHigh !== null && !(ciLow <= eci && eci <= ciHigh)) {
      throw new Error(`${model}: eci outside its interval`)
    }
    return {
      key: model,
      date: ctx.date,
      value: eci,
      payload: {
        released,
        name: column(r, 'Display name') || model,
        organization: column(r, 'Organization'),
        country: column(r, 'Country (of organization)'),
        accessibility: column(r, 'Model accessibility'),
        group,
        ci_low: ciLow,
        ci_high: ciHigh,
      },
    }
  })
}

// Epoch's organization names for the tracked labs. A row naming several
// organizations ("Google DeepMind,Google") counts when they all map to one lab.
const ORGANIZATION_LAB: Readonly<Record<string, LabId>> = {
  OpenAI: 'openai',
  Anthropic: 'anthropic',
  'Google DeepMind': 'google',
  Google: 'google',
  xAI: 'xai',
  'Meta AI': 'meta',
  'Mistral AI': 'mistral',
  DeepSeek: 'deepseek',
  Alibaba: 'alibaba',
  Moonshot: 'moonshot',
}

/** The tracked lab an Epoch organization field names, or null for any other developer. */
export function eciLab(organization: string): LabId | null {
  const labs = new Set(
    organization
      .split(',')
      .map((o) => ORGANIZATION_LAB[o.trim()])
      .filter((l): l is LabId => l !== undefined),
  )
  return labs.size === 1 ? [...labs][0]! : null
}

export const EPOCH_ECI: Recipe = {
  id: 'epoch-eci',
  company: 'frontier-labs',
  description:
    'Epoch Capabilities Index: each model’s benchmark-fitted capability score with its credible interval, release date and weight access',
  url: () => 'https://epoch.ai/data/eci_scores.csv',
  ext: 'csv',
  cadence: 'six-hourly',
  extract: extractEci,
  license:
    "CC BY 4.0. Epoch AI, 'Epoch Capabilities Index'. Published online at epoch.ai. Retrieved from 'https://epoch.ai/eci'",
}
