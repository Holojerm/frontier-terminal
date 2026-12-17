// GET /api/capability and the get_capability MCP tool: each tracked lab's models
// on Epoch's Capabilities Index, and how far each sat from the closed frontier
// on the day it was released. Read from the newest stored copy of Epoch's file
// (layers/models/server/recipes/epoch-eci.ts), never a mix of two fits.

import { eq } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { DAY_MS } from '#layers/core/shared/utils/dates'
import { LABS } from '#layers/core/shared/utils/lab-names'
import { stampOf } from '#layers/core/server/utils/terminal-db'
import { byString } from '#layers/core/server/utils/terminal-json'
import { EPOCH_ECI, eciLab } from '../recipes/epoch-eci'
import { capabilityPrices } from './capability-price'
import { skuCatalog, type SkuPrice } from '#layers/pricing/server/utils/sku-match'

export const CAPABILITY_METHOD =
  'The closed frontier on a day is the highest score among closed-weight models released before it, from any developer, ' +
  'counting models Epoch lists with API or hosted access and leaving out unreleased ones. A release is ahead when its whole ' +
  'credible interval sits above that score, behind when the whole interval sits below, and at it otherwise. The lag is the ' +
  'time since a closed model first scored at least as high.'

export const CAPABILITY_PRICE_METHOD =
  'price_key is the entity_key of the row in /api/prices the lab sells the model under, at the standard tier, delisted rows ' +
  'included; join it to read the price. A row is matched within its lab by name, never across two version numbers. A dated ' +
  'snapshot takes the row dated for it. The lab’s undated or unversioned row goes only to the newest release on the index ' +
  '(price_match undated or alias), and an earlier one has no key. A preview never takes the released model’s row. ' +
  'price_gap says why a row has no key.'

export const CAPABILITY_CAVEAT =
  'ECI is fitted from benchmark scores. It measures capability on benchmarks, not use, cost or quality in production. ' +
  'Epoch refits the index when it adds benchmarks, so a past model’s score and lag can change.'

/** One model as the payload stores it. */
export interface EciModel {
  model: string
  organization: string
  released: string
  eci: number
  ci_low: number | null
  ci_high: number | null
  group: string
  accessibility: string
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)

const point = (m: EciModel): CapabilityPoint => ({
  model: m.model,
  lab: eciLab(m.organization),
  organization: m.organization,
  released: m.released,
  eci: m.eci,
})

const weightsOf = (group: string): CapabilityRow['weights'] =>
  group === 'Closed weights' ? 'closed' : group === 'Open weights' ? 'open' : 'other'

/** A released closed-weight model: what the closed frontier is drawn from. */
const isClosedFrontier = (m: EciModel) =>
  m.group === 'Closed weights' && m.accessibility !== 'Unreleased'

// Ties on a score go to the earlier release, then the model name, so a read is stable.
type Scored = Pick<EciModel, 'model' | 'released' | 'eci'>
const better = (a: Scored, b: Scored) =>
  b.eci > a.eci ||
  (b.eci === a.eci && (b.released < a.released || (b.released === a.released && b.model < a.model)))

/** Pure: the frontier read over every model in one file. */
export function capabilityRead(
  models: readonly EciModel[],
  /** The price catalog the rows are joined to; with none, every row says its lab has no price list. */
  catalog: readonly SkuPrice[] = [],
): Pick<CapabilityData, 'coverage' | 'frontier' | 'series' | 'labs' | 'rows'> {
  const byRelease = models.toSorted(
    (a, b) => byString(a.released, b.released) || byString(a.model, b.model),
  )
  const closed = byRelease.filter(isClosedFrontier)
  const earliestClosed = closed[0]?.released ?? null

  const rows: CapabilityRow[] = []
  for (const m of byRelease) {
    const lab = eciLab(m.organization)
    if (!lab) continue
    let frontier: EciModel | null = null
    for (const c of closed) {
      if (c.released >= m.released) break
      if (!frontier || better(frontier, c)) frontier = c
    }
    const matched =
      closed.find((c) => c.released <= m.released && c.eci >= m.eci && c !== m) ?? null
    const position: FrontierPosition = !frontier
      ? 'first'
      : (m.ci_low ?? m.eci) > frontier.eci
        ? 'ahead'
        : (m.ci_high ?? m.eci) < frontier.eci
          ? 'behind'
          : 'at'
    rows.push({
      ...point(m),
      lab,
      ci_low: m.ci_low,
      ci_high: m.ci_high,
      weights: weightsOf(m.group),
      accessibility: m.accessibility,
      frontier: frontier ? point(frontier) : null,
      position,
      matched_by: matched ? point(matched) : null,
      lag_days: matched ? daysBetween(matched.released, m.released) : null,
      lag_is_floor: matched !== null && matched.released === earliestClosed,
      price_key: null,
      price_match: null,
      price_gap: null,
    })
  }
  rows.reverse()
  const links = capabilityPrices(rows, catalog)
  for (const row of rows) Object.assign(row, links.get(row.model))

  const labs: CapabilityLab[] = []
  for (const lab of LABS) {
    const own = rows.filter((r) => r.lab === lab)
    if (own.length === 0) continue
    // Models released the same day are one release: the newest is the best of them.
    const newestDay = own.filter((r) => r.released === own[0]!.released)
    labs.push({
      lab,
      newest: newestDay.reduce((a, b) => (better(a, b) ? b : a)),
      best: own.reduce((a, b) => (better(a, b) ? b : a)),
    })
  }

  const top = (pred: (m: EciModel) => boolean) =>
    models.filter(pred).reduce<EciModel | null>((a, b) => (!a || better(a, b) ? b : a), null)
  const bestClosed = top(isClosedFrontier)
  const bestOpen = top((m) => m.group === 'Open weights')

  // Best score to date on each release day, for the two frontier lines.
  const series: CapabilityData['series'] = []
  let runClosed: number | null = null
  let runOpen: number | null = null
  for (const m of byRelease) {
    if (isClosedFrontier(m)) runClosed = Math.max(runClosed ?? m.eci, m.eci)
    else if (m.group === 'Open weights') runOpen = Math.max(runOpen ?? m.eci, m.eci)
    else continue
    const last = series.at(-1)
    if (last?.date === m.released) Object.assign(last, { closed: runClosed, open: runOpen })
    else series.push({ date: m.released, closed: runClosed, open: runOpen })
  }

  return {
    coverage: byRelease.length
      ? { models: byRelease.length, from: byRelease[0]!.released, to: byRelease.at(-1)!.released }
      : null,
    frontier: {
      closed: bestClosed ? point(bestClosed) : null,
      open: bestOpen ? point(bestOpen) : null,
    },
    series,
    labs,
    rows,
  }
}

const bound = (v: unknown): number | null => (typeof v === 'number' ? v : null)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The newest stored copy of Epoch's file, whole, and the read it came from. */
export async function readEciFile(db: PipelineDb): Promise<{
  models: EciModel[]
  source: { source_url: string; fetched_at: string } | null
}> {
  const stored = await db
    .select()
    .from(tables.recipeObservations)
    .where(eq(tables.recipeObservations.recipe_id, EPOCH_ECI.id))
  // The newest run date holds the newest file whole.
  const newestDate = stored.reduce((m, r) => (r.date > m ? r.date : m), '')
  const file = stored.filter((r) => r.date === newestDate && r.value !== null)
  const models: EciModel[] = file.map((r) => {
    const p = JSON.parse(r.payload) as Record<string, unknown>
    return {
      model: r.key,
      organization: str(p.organization),
      released: str(p.released),
      eci: r.value!,
      ci_low: bound(p.ci_low),
      ci_high: bound(p.ci_high),
      group: str(p.group),
      accessibility: str(p.accessibility),
    }
  })
  const newest = file.reduce<(typeof file)[number] | null>(
    (a, b) => (!a || b.fetched_at > a.fetched_at ? b : a),
    null,
  )
  return {
    models,
    source: newest ? { source_url: newest.source_url, fetched_at: newest.fetched_at } : null,
  }
}

export async function queryCapability(db: PipelineDb, ctx: QueryContext): Promise<CapabilityData> {
  // The rows /api/prices lists, delisted ones included, so every price_key is a row there.
  const [{ models, source }, catalog] = await Promise.all([readEciFile(db), skuCatalog(db)])
  return {
    ...stampOf(ctx),
    source: source
      ? { recipe_id: EPOCH_ECI.id, label: 'Epoch AI, Epoch Capabilities Index', ...source }
      : null,
    license: EPOCH_ECI.license!,
    ...capabilityRead(models, catalog),
    method: CAPABILITY_METHOD,
    price_method: CAPABILITY_PRICE_METHOD,
    caveat: CAPABILITY_CAVEAT,
  }
}

/** One lab's rows and summary, cut from the all-lab payload; the frontier lines stay whole. */
export function capabilityForLab(data: CapabilityData, lab: LabId): CapabilityData {
  return {
    ...data,
    labs: data.labs.filter((l) => l.lab === lab),
    rows: data.rows.filter((r) => r.lab === lab),
  }
}
