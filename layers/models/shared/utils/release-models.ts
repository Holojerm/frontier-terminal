// /releases reads one row per model, not per price-list entry. A vendor lists a
// model once per tier (batch, flex, long context…), once more per scheduled price
// (`<tier>@<date>`), and again when it moves the page (`models/genie-4` beside
// `genie-4`), so the entries are grouped by lab and model name and dated by the
// first one we saw. Epoch's score joins on the same normalized name.

import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import { tierLabel } from '../../../core/shared/utils/terminal-format'
import type { ReleaseView } from '../types/releases'
import type { CapabilityRow } from '../types/capability'

/** One price-list entry under a model: its tier as a reader sees it, and its price. */
export interface ReleaseTier {
  row: ReleaseView
  label: string
}

export interface ReleaseModel {
  key: string
  provider: ReleaseView['provider']
  model: string
  first_seen_at: string
  /** The entry the row's link comes from: the standard tier when listed. */
  lead: ReleaseView
  /**
   * The lead is a standard-tier entry, so its price is the launch price. When
   * the vendor listed no standard tier the row shows no price: a Batch or Flex
   * price quoted as the launch price reads as half the real one.
   */
  standard: boolean
  /** The lead's terms, when they aren't the plain standard tier. */
  lead_label: string | null
  /** Every other entry, oldest tier first as listed. */
  tiers: ReleaseTier[]
  capability: CapabilityRow | null
}

// A parser split Anthropic's prompt-length price bands into their own slugs:
// `claude-haiku-5-5-(for-prompts-over-100,000-tokens)`.
const PROMPT_BAND = /-\((for-prompts-[^)]+)\)$/

/** The model a slug names, and a tier label the slug itself carries. */
function splitSlug(slug: string): { model: string; band: string | null } {
  const bare = slug.replace(/^models\//, '')
  const m = PROMPT_BAND.exec(bare)
  if (!m) return { model: bare, band: null }
  return { model: bare.slice(0, m.index), band: m[1]!.replace(/-/g, ' ').replace(/^for /, '') }
}

/** Lowercase, every run of other characters as one hyphen: `GPT-6.2 Astra` and `gpt-6.2-astra` meet. */
export const modelNameKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The date a scheduled price takes effect, from the `@YYYY-MM-DD` on its key. */
const effectiveFrom = (r: ReleaseView) => /@(\d{4}-\d{2}-\d{2})$/.exec(r.entity_key)?.[1] ?? null

function tierText(r: ReleaseView, band: string | null, date: (iso: string) => string): string {
  const parts = [r.tier ? tierLabel(r.tier) : 'Listed', band, r.context_window]
  const from = effectiveFrom(r)
  if (from) parts.push(`from ${date(from)}`)
  return parts.filter(Boolean).join(', ')
}

const isStandardTier = (r: ReleaseView) => r.tier === null || r.tier === 'standard'
/** The standard tier at the terms in force when it was read, not a scheduled price. */
const isStandard = (r: ReleaseView) => isStandardTier(r) && effectiveFrom(r) === null
/** Oldest first; a row with no date sorts before every dated one. */
const byDate = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? -1 : b === null ? 1 : a.localeCompare(b)
type Entry = { row: ReleaseView; band: string | null }
const sameEntry = (a: Entry, b: Entry) =>
  a.row.tier === b.row.tier &&
  a.band === b.band &&
  effectiveFrom(a.row) === effectiveFrom(b.row) &&
  a.row.input_per_mtok === b.row.input_per_mtok &&
  a.row.output_per_mtok === b.row.output_per_mtok
const priced = (r: ReleaseView) => r.input_per_mtok !== null || r.output_per_mtok !== null

/**
 * Group release rows (newest first) into one entry per lab and model, newest
 * first by the day the model was first seen, with Epoch's score where its
 * name matches.
 */
export function releaseModels(
  rows: readonly ReleaseView[],
  capability: readonly CapabilityRow[],
  date: (iso: string) => string,
): ReleaseModel[] {
  const scores = new Map<string, CapabilityRow>()
  for (const c of capability) {
    const k = `${c.lab}|${modelNameKey(c.model)}`
    if (!scores.has(k)) scores.set(k, c)
  }
  const scoreOf = (provider: string, model: string) => {
    const name = modelNameKey(model)
    // Meta lists `muse-ember-1.0` where Epoch names `Muse Ember`.
    return (
      scores.get(`${provider}|${name}`) ?? scores.get(`${provider}|${name.replace(/-1-0$/, '')}`)
    )
  }

  const groups = new Map<
    string,
    { model: string; entries: { row: ReleaseView; band: string | null }[] }
  >()
  for (const row of rows) {
    const { model, band } = splitSlug(row.model_slug)
    const key = `${row.provider}|${modelNameKey(model)}`
    const g = groups.get(key) ?? { model, entries: [] }
    g.entries.push({ row, band })
    groups.set(key, g)
  }

  const out: ReleaseModel[] = []
  for (const [key, g] of groups) {
    // The standard tier at today's terms, then a standard price the page
    // schedules, then an unpriced standard listing. Never another tier.
    const std = g.entries.filter((e) => isStandardTier(e.row) && !e.band)
    const lead =
      std.find((e) => isStandard(e.row) && priced(e.row)) ??
      std
        .filter((e) => priced(e.row))
        .sort((a, b) => byDate(effectiveFrom(a.row), effectiveFrom(b.row)))[0] ??
      std[0] ??
      g.entries[0]!
    const standard = isStandardTier(lead.row) && !lead.band
    const first = g.entries.reduce(
      (a, e) => (e.row.first_seen_at < a ? e.row.first_seen_at : a),
      lead.row.first_seen_at,
    )
    out.push({
      key,
      provider: lead.row.provider,
      model: g.model,
      first_seen_at: first,
      lead: lead.row,
      standard,
      lead_label: !standard || isStandard(lead.row) ? null : tierText(lead.row, lead.band, date),
      // The same tier at the same price from a second page adds nothing. With
      // no standard tier the lead carries no price, so its own tier stays listed.
      tiers: g.entries
        .filter(
          (e, i, all) =>
            all.findIndex((o) => sameEntry(o, e)) === i && !(standard && sameEntry(e, lead)),
        )
        .map((e) => ({ row: e.row, label: tierText(e.row, e.band, date) })),
      capability: scoreOf(lead.row.provider, g.model) ?? null,
    })
  }
  return out.sort((a, b) =>
    a.first_seen_at < b.first_seen_at ? 1 : a.first_seen_at > b.first_seen_at ? -1 : 0,
  )
}

/** Why a model has no capability score and no place against the frontier: Epoch scores none of its releases. */
export const releaseScoreGap = (model: string): Gap =>
  absent(
    'notDisclosed',
    'Epoch AI’s Capabilities Index scores no release of this model.',
    `Why ${model} has no score`,
  )
