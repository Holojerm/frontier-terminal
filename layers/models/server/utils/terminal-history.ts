// A derived view of the stored history, as pure functions over rows: the
// model-release timeline (open roles per day are the talent layer's
// terminal-hiring-history.ts, a SKU's price series the pricing layer's
// terminal-price-history.ts). terminal-releases.ts fetches the rows; nothing here
// touches D1 or reads a clock.
//
// The store keeps the current entity set plus an append-only change log
// (server/db/schema.ts), so every past state is the current one with the later
// changes undone.

import type * as tables from '#server/db/schema'

type Change = typeof tables.changes.$inferSelect

const at = (iso: string) => Date.parse(iso)

// ---- baseline --------------------------------------------------------------

export const isBaseline = (change: Change, instants: ReadonlySet<string>): boolean =>
  change.change_type === 'added' && instants.has(`${change.source_url}\n${change.fetched_at}`)

// ---- releases --------------------------------------------------------------

/**
 * A new model's other SKUs count as part of its launch when first seen within
 * this long of the model: a page that prices the tiers an hour after another
 * page lists the model. A tier added weeks later is not a release.
 */
export const LAUNCH_WINDOW_MS = 24 * 3_600_000

interface Sighting {
  view: ReleaseView
  model: string
  sku: string
  /** The page printed the canonical slug, not a resource name. */
  canonical: boolean
  /** A price the page scheduled for a later date (`<tier>@<date>`), not the one in force. */
  scheduled: boolean
}

/**
 * "New model listed" events, newest first: one row per SKU of a model that no
 * page listed before, with the price printed beside it when it was first seen
 * (a later reprice is on the SKU's page).
 *
 * The model, not the page, decides what is new. Sightings are matched across
 * every page of a lab by canonical model id (model-identity.ts: `models/`
 * dropped, untiered = standard), so a vendor moving its pricing page, renaming
 * the page's slug spelling, or delisting and relisting a SKU never re-lists it.
 * A model whose first sighting on any page was that page's baseline, or which
 * an archived copy of a pricing page listed before tracking began (`archived`,
 * canonical model ids), was already out and is left out. A new tier of a known
 * model is not a release either: only SKUs first seen within LAUNCH_WINDOW_MS
 * of the model are rows. Two pages listing one SKU are one row: the earliest
 * sighting, a priced one first on a tie, with the other pages cited on it.
 */
export function releaseEvents(
  changes: readonly Change[],
  baseline: ReadonlySet<string>,
  sourceIdOf: (url: string) => string,
  archived: ReadonlySet<string> = new Set(),
): { rows: ReleaseView[]; excluded_baseline: number } {
  // The earliest sighting of each model on any page; a baseline wins a tie.
  const firstOf = new Map<string, { at: number; baseline: boolean }>()
  const sightings: Sighting[] = []
  for (const c of [...changes].sort(byDetectedAt)) {
    if (c.entity_type !== 'model' || c.change_type !== 'added') continue
    const after = parseJson(c.after_json)
    if (!after || typeof after.model_slug !== 'string') continue
    const model = canonicalModelId(c.provider, after.model_slug)
    const base = isBaseline(c, baseline)
    const seen = at(c.detected_at)
    const held = firstOf.get(model)
    if (!held || seen < held.at) firstOf.set(model, { at: seen, baseline: base })
    else if (seen === held.at && base) held.baseline = true
    if (base) continue
    sightings.push({
      model,
      sku: canonicalSkuId(c.provider, after.model_slug, str(after.tier)),
      canonical: canonicalModelSlug(after.model_slug) === after.model_slug,
      scheduled: typeof after.effective_from === 'string',
      view: {
        change_id: c.id,
        entity_key: c.entity_key,
        source_id: sourceIdOf(c.source_url),
        provider: c.provider as ReleaseView['provider'],
        model_slug: canonicalModelSlug(after.model_slug),
        tier: str(after.tier),
        context_window: str(after.context_window),
        first_seen_at: c.detected_at,
        input_per_mtok: num(after.input_per_mtok),
        cached_input_per_mtok: num(after.cached_input_per_mtok),
        output_per_mtok: num(after.output_per_mtok),
        notes: str(after.notes),
        also_listed_by: [],
        source_url: c.source_url,
        fetched_at: c.fetched_at,
      },
    })
  }

  const known = (model: string) => firstOf.get(model)!.baseline || archived.has(model)
  const excluded = new Set<string>()
  for (const c of changes) {
    if (c.entity_type !== 'model' || c.change_type !== 'added') continue
    const after = parseJson(c.after_json)
    if (!after || typeof after.model_slug !== 'string') continue
    if (known(canonicalModelId(c.provider, after.model_slug))) {
      excluded.add(canonicalSkuId(c.provider, after.model_slug, str(after.tier)))
    }
  }

  const priced = (r: ReleaseView) => r.input_per_mtok !== null || r.output_per_mtok !== null
  const bySku = new Map<string, Sighting>()
  const also = new Map<string, Set<string>>()
  const cite = (sku: string, s: Sighting) => {
    const set = also.get(sku) ?? new Set<string>()
    set.add(s.view.source_id)
    also.set(sku, set)
  }
  for (const s of sightings) {
    if (known(s.model)) continue
    const held = bySku.get(s.sku)
    if (!held) {
      if (at(s.view.first_seen_at) - firstOf.get(s.model)!.at > LAUNCH_WINDOW_MS) continue
      bySku.set(s.sku, s)
      continue
    }
    const sameInstant = at(held.view.first_seen_at) === at(s.view.first_seen_at)
    // A page that prints today's price and the one it moves to lists both at once
    // (Gemini 4 Carbon: $2/$10 through Nov 30, $4/$20 from Dec 1). The launch price is
    // the one in force on the day.
    if (sameInstant && held.scheduled && !s.scheduled) {
      bySku.set(s.sku, s)
      if (held.view.source_url !== s.view.source_url) cite(s.sku, held)
      continue
    }
    // OpenAI's models list names a model hours before its pricing page prices
    // it, so the first sighting of the standard SKU carries no price. The first
    // price any page printed within the launch window is the launch price; the
    // day stays the first sighting's.
    const pricedLater =
      !sameInstant && at(s.view.first_seen_at) - firstOf.get(s.model)!.at <= LAUNCH_WINDOW_MS
    if (!priced(held.view) && priced(s.view) && (sameInstant || pricedLater)) {
      bySku.set(s.sku, {
        ...s,
        view: { ...s.view, first_seen_at: held.view.first_seen_at },
      })
      if (held.view.source_url !== s.view.source_url) cite(s.sku, held)
    } else {
      if (held.view.source_url !== s.view.source_url) cite(s.sku, s)
      // Link the SKU page the vendor's own spelling keys, not a resource name's.
      if (!held.canonical && s.canonical) {
        held.view.entity_key = s.view.entity_key
        held.canonical = true
      }
    }
  }

  const rows = [...bySku.entries()].map(([sku, s]) => ({
    ...s.view,
    also_listed_by: [...(also.get(sku) ?? [])].sort(byString),
  }))
  rows.sort(
    (a, b) =>
      at(b.first_seen_at) - at(a.first_seen_at) ||
      byString(a.provider, b.provider) ||
      byString(a.entity_key, b.entity_key),
  )
  return { rows, excluded_baseline: excluded.size }
}
