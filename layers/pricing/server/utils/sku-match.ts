// Which price row a model named somewhere else reads its price from. Two askers share it:
// the implied spend (layers/adoption/server/utils/terminal-spend.ts), which asks with an
// OpenRouter permaslug, and the capability read (layers/models/server/utils/capability-price.ts),
// which asks with the name Epoch AI gives a model.
//
// Both sides are read as bags of word and number tokens, so `claude-4.5-haiku-20251001`,
// `claude-haiku-4-5` and "Claude Haiku 4.5" are one model. A wrong match is worse than
// none: a version never takes another version's row, and every looser step below says
// what it gives up.

import { and, eq } from 'drizzle-orm'

import type { LabId } from '#layers/core/shared/types/common'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { byString, num, parseJson, str } from '#layers/core/server/utils/terminal-json'
import { PROVIDER_ORDER } from '#layers/core/server/utils/terminal-sources'

/** A stored price row as a join needs it. */
export interface SkuPrice {
  entity_key: string
  provider: LabId
  model_slug: string
  tier: string | null
  input_per_mtok: number | null
  output_per_mtok: number | null
  effective_from: string | null
  /** True for a row the lab's page no longer lists. Absent on a catalog of current rows only. */
  removed?: boolean
  source_url: string
  fetched_at: string
}

/**
 * A slug's identity: its words as a sorted bag, then its numbers in the order written. So
 * the two ways the sides spell one model — OpenRouter's `claude-4.5-haiku-20251001`,
 * Anthropic's `claude-haiku-4-5` — compare equal: the trailing release date is dropped,
 * and `4.5` / `4-5` both read as the numbers 4 then 5. The numbers keep their order
 * because it is the version: `gpt-4.5` and `gpt-5.4` are not one model.
 */
export function slugTokens(slug: string): string {
  return bag(words(slug))
}

const isNumber = (w: string) => /^\d+$/.test(w)

function bag(tokens: readonly string[]): string {
  return [...tokens.filter((w) => !isNumber(w)).sort(), ...tokens.filter(isNumber)].join(' ')
}

function words(slug: string): string[] {
  const bare = slug
    .toLowerCase()
    .replace(/:free$/, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-\d{8}$/, '')
  // A number glued to the end of a word comes off it, so `qwen3.8-max` and "Qwen 3.8 Max"
  // are the same four tokens. One letter and a number (`o3`, `k3`, `v4`) is a name and stays whole.
  return bare
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((w) => {
      const glued = /^([a-z]{2,})(\d+)$/.exec(w)
      return glued ? [glued[1]!, glued[2]!] : [w]
    })
}

/** Drops every version number from a list of tokens: a bare number or `v<n>` goes, and a
 * number glued to one letter comes off it. A size (`27b`, `a3b`) has a letter after its
 * digits and stays, because it names a different model, not a newer one. */
const unversioned = (tokens: readonly string[]): string[] =>
  tokens.flatMap((w) => (/^v?\d+$/.test(w) ? [] : [w.replace(/^([a-z]+)\d+$/, '$1')]))

/**
 * The same bag with every version number dropped: `deepseek-v4.1-flash`
 * reads as `deepseek flash`, `qwen3.8-flash` as `flash qwen`.
 */
export function unversionedTokens(slug: string): string {
  return bag(unversioned(words(slug)))
}

export const isPricedSku = (r: SkuPrice) => r.input_per_mtok !== null || r.output_per_mtok !== null
export const isStandardSku = (r: SkuPrice) => r.tier === null || r.tier === 'standard'

/** The catalog row a permaslug reads its price from: same lab, same token
 * bag, a current (no effective_from) standard-tier priced row first.
 *
 * When no row spells the model, a vendor that sells it under an unversioned
 * alias still prices it: DeepSeek lists `deepseek-flash`, which serves the
 * release OpenRouter names `deepseek-v4.1-flash-20261017`. Only a catalog
 * slug with no version number of its own qualifies, so `qwen3.8-flash`
 * never borrows `qwen3.7-flash`'s price. */
export function matchSku(
  provider: LabId,
  slug: string,
  catalog: readonly SkuPrice[],
): SkuPrice | null {
  const lab = catalog.filter((r) => r.provider === provider)
  const want = slugTokens(slug)
  const exact = lab.filter((r) => slugTokens(r.model_slug) === want)
  if (exact.length) return bestSku(exact)
  // The unversioned bag holds no version number, so a row whose whole bag
  // equals it carries none either.
  const family = unversionedTokens(slug)
  return bestSku(lab.filter((r) => slugTokens(r.model_slug) === family))
}

/** Of several rows for one model: priced, then standard tier, then still listed, then the
 * price in force (no effective_from) before a scheduled one. */
export function bestSku(candidates: readonly SkuPrice[]): SkuPrice | null {
  return (
    candidates.toSorted(
      (a, b) =>
        Number(isPricedSku(b)) - Number(isPricedSku(a)) ||
        Number(isStandardSku(b)) - Number(isStandardSku(a)) ||
        Number(a.removed === true) - Number(b.removed === true) ||
        Number(a.effective_from !== null) - Number(b.effective_from !== null) ||
        byString(a.entity_key, b.entity_key),
    )[0] ?? null
  )
}

// ---- a model by its name ----------------------------------------------------

/** Release stages a name can carry. A preview is its own snapshot, not the released model. */
const STAGES: ReadonlySet<string> = new Set(['preview', 'beta', 'exp', 'experimental'])

/** A model name or slug, taken apart. */
export interface ModelName {
  /** Its identity (slugTokens) without the snapshot stamp, the date and the stage. */
  base: string
  /** `base` with every version number dropped: the product line. */
  line: string
  /** A four-digit snapshot stamp (`0613` in `gpt-4-0613`, `1017` in "V4.1 Flash 1017"). */
  stamp: string | null
  /** The day a dated slug ends in (`gpt-4o-2024-05-13`), as YYYY-MM-DD. */
  date: string | null
  /** True when it carries a stage word (preview, beta, exp). */
  staged: boolean
  /** True when no token holds a digit: a first release that prints no number. */
  unnumbered: boolean
}

export function modelName(text: string): ModelName {
  const lower = text.toLowerCase()
  const dated = /-(\d{4})-?(\d{2})-?(\d{2})$/.exec(lower)
  const all = words(text)
  const kept = all.filter((w) => !/^\d{4}$/.test(w) && !STAGES.has(w))
  return {
    base: bag(kept),
    line: bag(unversioned(kept)),
    stamp: all.find((w) => /^\d{4}$/.test(w)) ?? null,
    date: dated ? `${dated[1]}-${dated[2]}-${dated[3]}` : null,
    staged: all.some((w) => STAGES.has(w)),
    unnumbered: !kept.some((w) => /\d/.test(w)),
  }
}

/** One model asking for its price row. */
export interface ModelAsk {
  provider: LabId
  name: ModelName
  /** The day it was released, YYYY-MM-DD; null when the asker doesn't know. */
  released: string | null
  /** True when the asker's name marks a dated snapshot ("GPT-4o (Nov 2024)"). */
  snapshot: boolean
  /** True when the asker lists no later release under the same `base`. */
  newest: boolean
  /** True when the asker lists no later release of the same `line`. */
  newestOfLine: boolean
}

/**
 * How a name met its row. `name`: a row spells this model, or this snapshot. `undated`: a
 * dated snapshot read from the lab's undated row, which serves the newest snapshot.
 * `alias`: no row carries its version, and the lab sells the line under an unversioned name.
 */
export type SkuMatchKind = 'name' | 'undated' | 'alias'

/**
 * Why a name has no row. `preview`: a preview or beta the catalog has no row for.
 * `earlier`: the only row its name reaches is undated or unversioned, and a later release
 * holds it. `unpriced`: the lab lists it with no standard-tier price. `unlisted`: no row.
 */
export type SkuMiss = 'preview' | 'earlier' | 'unpriced' | 'unlisted'

export type SkuMatch =
  | { sku: SkuPrice; kind: SkuMatchKind; miss: null }
  | { sku: null; kind: null; miss: SkuMiss }

const miss = (why: SkuMiss): SkuMatch => ({ sku: null, kind: null, miss: why })

/** The standard-tier priced row among the rows found, or the model listed without a price. */
function priced(rows: readonly SkuPrice[], kind: SkuMatchKind): SkuMatch {
  const sku = bestSku(rows.filter((r) => isStandardSku(r) && isPricedSku(r)))
  return sku ? { sku, kind, miss: null } : miss('unpriced')
}

/**
 * A matcher over one catalog. Each step is tried only when the one before found no row:
 *
 * 1. A preview or beta takes only a row that is also one. It never takes the released
 *    model's row: the two are different snapshots, and the index scores them apart.
 * 2. A snapshot takes the row stamped or dated for it (`gpt-4-0613`, `gpt-4o-2024-05-13`).
 * 3. The undated row goes to the newest release under that name and to no other, since an
 *    undated name serves one snapshot at a time. Where the lab only ever sold the model
 *    as a preview (`gemini-3-flash-preview`), that row is the model's.
 * 4. A name with no number takes the `1.0` row: Meta lists "Muse Ember" as `muse-ember-1.0`.
 * 5. A versioned name takes the lab's unversioned alias (`deepseek-flash`) only when it is
 *    the newest release of the line.
 *
 * Every step keeps to one lab and to rows of the same model: no step compares two
 * different version numbers.
 */
export function modelMatcher(catalog: readonly SkuPrice[]): (ask: ModelAsk) => SkuMatch {
  const byLab = new Map<string, { row: SkuPrice; name: ModelName }[]>()
  for (const row of catalog) {
    const list = byLab.get(row.provider) ?? []
    list.push({ row, name: modelName(row.model_slug) })
    byLab.set(row.provider, list)
  }
  return (ask) => {
    const lab = byLab.get(ask.provider) ?? []
    const rowsOf = (keep: (n: ModelName) => boolean, base = ask.name.base) =>
      lab.filter((r) => r.name.base === base && keep(r.name)).map((r) => r.row)
    const undated = (n: ModelName) => n.date === null && n.stamp === null

    if (ask.name.staged) {
      const staged = rowsOf((n) => n.staged && undated(n))
      return staged.length ? priced(staged, 'name') : miss('preview')
    }

    const mmdd = ask.released ? ask.released.slice(5, 7) + ask.released.slice(8, 10) : null
    const snapshot = rowsOf(
      (n) =>
        !n.staged &&
        ((ask.name.stamp !== null && n.stamp === ask.name.stamp && n.date === null) ||
          (ask.released !== null && n.date === ask.released) ||
          (mmdd !== null && n.date === null && n.stamp === mmdd)),
    )
    if (snapshot.length) return priced(snapshot, 'name')

    const released = rowsOf((n) => undated(n) && !n.staged)
    const plain = released.length ? released : rowsOf(undated)
    if (plain.length) {
      if (!ask.newest) return miss('earlier')
      return priced(plain, ask.snapshot || ask.name.stamp !== null ? 'undated' : 'name')
    }

    if (ask.name.unnumbered) {
      const first = `${ask.name.base} 1 0`
      const rows = rowsOf((n) => undated(n) && !n.staged, first)
      if (rows.length) return ask.newest ? priced(rows, 'name') : miss('earlier')
    }

    if (ask.name.line !== ask.name.base) {
      const alias = rowsOf((n) => undated(n) && !n.staged && n.line === n.base, ask.name.line)
      if (alias.length) return ask.newestOfLine ? priced(alias, 'alias') : miss('earlier')
    }
    return miss('unlisted')
  }
}

// ---- the catalog ------------------------------------------------------------

/** An entity row as the join reads it. */
type CatalogEntity = Pick<
  typeof tables.entities.$inferSelect,
  'entity_key' | 'provider' | 'payload' | 'source_url' | 'fetched_at'
>

/** Pure: the price rows of the tracked labs among stored model entities. */
export function skuPrices(rows: readonly CatalogEntity[]): SkuPrice[] {
  const out: SkuPrice[] = []
  for (const row of rows) {
    if (!(PROVIDER_ORDER as readonly string[]).includes(row.provider)) continue
    const p = parseJson(row.payload)
    const slug = str(p?.model_slug)
    if (!p || !slug) continue
    out.push({
      entity_key: row.entity_key,
      provider: row.provider as LabId,
      model_slug: slug,
      tier: str(p.tier),
      input_per_mtok: num(p.input_per_mtok),
      output_per_mtok: num(p.output_per_mtok),
      effective_from: str(p.effective_from),
      source_url: row.source_url,
      fetched_at: row.fetched_at,
    })
  }
  return out
}

/** Every current price row, as the join reads it. */
export async function catalogRows(db: PipelineDb): Promise<SkuPrice[]> {
  const rows = await db
    .select({
      entity_key: tables.entities.entity_key,
      provider: tables.entities.provider,
      payload: tables.entities.payload,
      source_url: tables.entities.source_url,
      fetched_at: tables.entities.fetched_at,
    })
    .from(tables.entities)
    .where(eq(tables.entities.entity_type, 'model'))
  return skuPrices(rows)
}

/**
 * Every price row /api/prices lists, as the join reads it: the current rows, then each SKU
 * the lab's page dropped, at the price it last listed (the newest removal in the change
 * log of a key with no current row), marked `removed`.
 */
export async function skuCatalog(db: PipelineDb): Promise<SkuPrice[]> {
  const [current, removals] = await Promise.all([
    catalogRows(db),
    db
      .select({
        entity_key: tables.changes.entity_key,
        provider: tables.changes.provider,
        payload: tables.changes.before_json,
        detected_at: tables.changes.detected_at,
        source_url: tables.changes.source_url,
        fetched_at: tables.changes.fetched_at,
      })
      .from(tables.changes)
      .where(
        and(eq(tables.changes.entity_type, 'model'), eq(tables.changes.change_type, 'removed')),
      ),
  ])
  const listed = new Set(current.map((r) => r.entity_key))
  const newest = new Map<string, (typeof removals)[number]>()
  for (const r of removals) {
    if (listed.has(r.entity_key)) continue
    const held = newest.get(r.entity_key)
    if (!held || held.detected_at < r.detected_at) newest.set(r.entity_key, r)
  }
  const delisted = skuPrices(
    [...newest.values()].flatMap((r) => (r.payload === null ? [] : [{ ...r, payload: r.payload }])),
  ).map((r) => ({ ...r, removed: true }))
  return [...current, ...delisted]
}
