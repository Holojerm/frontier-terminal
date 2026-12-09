// Implied spend share: the OpenRouter rankings (tokens per model per UTC day) joined to the
// price catalog (USD per million tokens, the vendors' pages). Tokens × list price says
// where the dollars would go at list, which the rankings alone cannot.
//
// One routing channel's traffic, not market revenue. The rankings carry total tokens with
// no prompt/completion split, so every figure is a pair of bounds (all tokens at the input
// price, all at the output price). A model the catalog does not list counts in tokens and
// is excluded from dollars, with coverage printed beside the share.
//
// The month-to-date figures run the same join over the newest calendar month's days and
// stretch them to the whole month at the daily average of the days present.

import { eq } from 'drizzle-orm'

import type { LabId, SourceRef } from '#layers/core/shared/types/common'
import type { DateWindow } from '../../shared/types/rankings'
import type {
  SpendData,
  SpendModel,
  SpendMonthToDate,
  SpendProviderView,
} from '../../shared/types/spend'

import * as tables from '#server/db/schema'
import { UNREADABLE_PRICE_PAGES } from '#layers/pricing/shared/utils/price-gaps'
import { providerOfOpenRouterId } from '#layers/reliability/server/pipeline/parsers/openrouter'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { sourceReads, type QueryContext } from '#layers/core/server/utils/terminal-db'
import { byString, num, parseJson, str } from '#layers/core/server/utils/terminal-json'
import {
  MONTH_READ_DAYS,
  SERIES_DAYS,
  SHARE_WINDOW_DAYS,
  newestDays,
  rankingObservations,
  rankingsAsOf,
  rankingsMeta,
  summarizeRankings,
  type RankingObservation,
} from './terminal-rankings'
import {
  PROVIDER_DISPLAY,
  PROVIDER_ORDER,
  labelOf,
} from '#layers/core/server/utils/terminal-sources'
import {
  daysInMonthOf,
  monthStart,
  projectable,
  projectMonth,
} from '../../shared/utils/month-to-date'

export const SPEND_CAVEAT =
  'Implied, not observed: tokens OpenRouter routed in the window × each vendor’s published list price for the matched SKU. ' +
  'This is one aggregator’s traffic. Direct API and enterprise volume don’t pass through OpenRouter. ' +
  'The rankings report total tokens without splitting input from output, so each dollar figure is a range, from every token at the input price (low) to every token at the output price (high). ' +
  'Models the catalog doesn’t list, and OpenRouter free-tier variants, count in tokens but not in dollars. Coverage shows the share of each lab’s traffic we could price.'

/** A stored price row as the join needs it. */
export interface SkuPrice {
  entity_key: string
  provider: LabId
  model_slug: string
  tier: string | null
  input_per_mtok: number | null
  output_per_mtok: number | null
  effective_from: string | null
  source_url: string
  fetched_at: string
}

/**
 * A slug's identity as a sorted bag of word/number tokens, so the two ways
 * the sides spell one model — OpenRouter's `claude-4.5-haiku-20251001`,
 * Anthropic's `claude-haiku-4-5` — compare equal: the trailing release date
 * is dropped, and `4.5` / `4-5` both read as the tokens 4 and 5.
 */
export function slugTokens(slug: string): string {
  return words(slug).sort().join(' ')
}

function words(slug: string): string[] {
  const bare = slug
    .toLowerCase()
    .replace(/:free$/, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-\d{8}$/, '')
  return bare.split(/[^a-z0-9]+/).filter(Boolean)
}

/**
 * The same bag with every version number dropped: `deepseek-v4.1-flash`
 * reads as `deepseek flash`, `qwen3.8-flash` as `flash qwen`. A bare number
 * or `v<n>` goes, and a number glued to the end of a word (`qwen3`) comes
 * off it; a size (`27b`, `a3b`) has a letter after its digits and stays,
 * because it names a different model, not a newer one.
 */
export function unversionedTokens(slug: string): string {
  return words(slug)
    .flatMap((w) => (/^v?\d+$/.test(w) ? [] : [w.replace(/^([a-z]+)\d+$/, '$1')]))
    .sort()
    .join(' ')
}

/** Vendor and bare slug of a rankings permaslug, or null for a non-lab vendor or the `other` row. */
export function splitPermaslug(
  permaslug: string,
): { provider: LabId; slug: string; free: boolean } | null {
  const i = permaslug.indexOf('/')
  if (i === -1) return null
  const provider = providerOfOpenRouterId(permaslug)
  if (provider === 'other') return null
  const slug = permaslug.slice(i + 1)
  return { provider, slug, free: slug.endsWith(':free') }
}

const priced = (r: SkuPrice) => r.input_per_mtok !== null || r.output_per_mtok !== null
const isStandard = (r: SkuPrice) => r.tier === null || r.tier === 'standard'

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
  if (exact.length) return best(exact)
  // The unversioned bag holds no version number, so a row whose whole bag
  // equals it carries none either.
  const family = unversionedTokens(slug)
  return best(lab.filter((r) => slugTokens(r.model_slug) === family))
}

function best(candidates: SkuPrice[]): SkuPrice | null {
  candidates.sort(
    (a, b) =>
      Number(priced(b)) - Number(priced(a)) ||
      Number(isStandard(b)) - Number(isStandard(a)) ||
      Number(a.effective_from !== null) - Number(b.effective_from !== null) ||
      byString(a.entity_key, b.entity_key),
  )
  return candidates[0] ?? null
}

const spend = (tokens: number, perMtok: number | null) =>
  perMtok === null ? null : (tokens / 1_000_000) * perMtok

export interface SpendSummary {
  window: DateWindow | null
  providers: SpendProviderView[]
  totals: SpendData['totals']
  excluded: SpendData['excluded']
}

/** Pure: the whole panel from the stored observations and catalog rows, over the dates
 * `pick` keeps (by default the newest SHARE_WINDOW_DAYS present). */
export function summarizeSpend(
  rows: readonly RankingObservation[],
  catalog: readonly SkuPrice[],
  pick: (dates: string[]) => string[] = (dates) => dates.slice(-SHARE_WINDOW_DAYS),
): SpendSummary {
  const dates = [...new Set(rows.map((r) => r.date))].sort(byString)
  const windowDates = pick(dates)
  const inWindow = new Set(windowDates)
  const window: DateWindow | null = windowDates.length
    ? { from: windowDates[0]!, to: windowDates.at(-1)! }
    : null

  const tokensByModel = new Map<string, number>()
  let total = 0
  let otherTokens = 0
  for (const r of rows) {
    if (!inWindow.has(r.date)) continue
    total += r.total_tokens
    if (!splitPermaslug(r.model_permaslug)) {
      otherTokens += r.total_tokens
      continue
    }
    tokensByModel.set(
      r.model_permaslug,
      (tokensByModel.get(r.model_permaslug) ?? 0) + r.total_tokens,
    )
  }

  const byProvider = new Map<LabId, SpendModel[]>(PROVIDER_ORDER.map((p) => [p, []]))
  for (const [permaslug, tokens] of tokensByModel) {
    const split = splitPermaslug(permaslug)!
    const sku = split.free ? null : matchSku(split.provider, split.slug, catalog)
    const usable = sku !== null && priced(sku)
    byProvider.get(split.provider)!.push({
      model_permaslug: permaslug,
      tokens,
      matched_key: sku?.entity_key ?? null,
      reason: split.free ? 'free' : sku === null ? 'unlisted' : usable ? null : 'unpriced',
      input_per_mtok: usable ? sku.input_per_mtok : null,
      output_per_mtok: usable ? sku.output_per_mtok : null,
      spend_low: usable ? spend(tokens, sku.input_per_mtok) : null,
      spend_high: usable ? spend(tokens, sku.output_per_mtok) : null,
      price_source_url: usable ? sku.source_url : null,
      price_fetched_at: usable ? sku.fetched_at : null,
    })
  }

  const labTokens = total - otherTokens
  const sums = PROVIDER_ORDER.map((provider) => {
    const models = byProvider
      .get(provider)!
      .sort((a, b) => b.tokens - a.tokens || byString(a.model_permaslug, b.model_permaslug))
    const tokens = models.reduce((n, m) => n + m.tokens, 0)
    const pricedTokens = models.reduce((n, m) => n + (m.spend_low !== null ? m.tokens : 0), 0)
    const low = models.reduce((n, m) => n + (m.spend_low ?? 0), 0)
    const high = models.reduce((n, m) => n + (m.spend_high ?? 0), 0)
    return { provider, models, tokens, pricedTokens, low, high }
  })
  const totalLow = sums.reduce((n, s) => n + s.low, 0)
  const totalHigh = sums.reduce((n, s) => n + s.high, 0)
  const totalPriced = sums.reduce((n, s) => n + s.pricedTokens, 0)

  const providers: SpendProviderView[] = sums.map((s) => ({
    provider: s.provider,
    display: PROVIDER_DISPLAY[s.provider],
    tokens: s.tokens,
    priced_tokens: s.pricedTokens,
    coverage: s.tokens > 0 ? s.pricedTokens / s.tokens : null,
    spend_low: s.low,
    spend_high: s.high,
    share_low: totalLow > 0 ? s.low / totalLow : null,
    share_high: totalHigh > 0 ? s.high / totalHigh : null,
    token_share: labTokens > 0 ? s.tokens / labTokens : null,
    priced_token_share: totalPriced > 0 ? s.pricedTokens / totalPriced : null,
    models: s.models,
  }))

  // A lab routed tokens but none of its ranked models met a published price
  // (OpenAI's catalog page prints none): it is in the token share and out
  // of the dollar share, and the payload says so rather than printing 0%.
  const excluded: SpendData['excluded'] = providers
    .filter((p) => p.tokens > 0 && p.priced_tokens === 0)
    .map((p) => ({
      provider: p.provider,
      display: p.display,
      reason: UNREADABLE_PRICE_PAGES.includes(p.provider)
        ? 'its price page draws its prices with scripts, which we don’t run'
        : p.models.every((m) => m.reason === 'unpriced' || m.reason === 'unlisted')
          ? p.models.some((m) => m.reason === 'unpriced')
            ? 'listed SKUs carry no published price on the vendor page'
            : 'no ranked model matched a catalog SKU'
          : 'no priced SKU matched',
    }))

  return {
    window,
    providers,
    excluded,
    totals: {
      tokens: total,
      other_tokens: otherTokens,
      priced_tokens: totalPriced,
      spend_low: totalLow,
      spend_high: totalHigh,
    },
  }
}

/** Pure: the newest calendar month's spend so far, projected while the month runs. */
export function spendMonthToDate(
  rows: readonly RankingObservation[],
  catalog: readonly SkuPrice[],
): SpendMonthToDate | null {
  const newest = rows.reduce<string | null>((m, r) => (m === null || r.date > m ? r.date : m), null)
  if (newest === null) return null
  const month = monthStart(newest)
  const summary = summarizeSpend(rows, catalog, (dates) => dates.filter((d) => d >= month))
  const days = new Set(rows.filter((r) => r.date >= month).map((r) => r.date)).size
  const days_in_month = daysInMonthOf(month)
  const project = projectable(newest, days)
  const stretch = (v: number) => (project ? projectMonth(v, days, days_in_month) : null)
  const providers = summary.providers.map((p) => ({
    provider: p.provider,
    display: p.display,
    tokens: p.tokens,
    priced_tokens: p.priced_tokens,
    spend_low: p.spend_low,
    spend_high: p.spend_high,
    projected_low: p.priced_tokens > 0 ? stretch(p.spend_low) : null,
    projected_high: p.priced_tokens > 0 ? stretch(p.spend_high) : null,
  }))
  const { tokens, priced_tokens, spend_low, spend_high } = summary.totals
  return {
    month,
    from: summary.window!.from,
    to: newest,
    days,
    days_in_month,
    providers,
    totals: {
      tokens,
      priced_tokens,
      spend_low,
      spend_high,
      projected_low: priced_tokens > 0 ? stretch(spend_low) : null,
      projected_high: priced_tokens > 0 ? stretch(spend_high) : null,
    },
    excluded: summary.excluded,
  }
}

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

export async function querySpend(db: PipelineDb, ctx: QueryContext): Promise<SpendData> {
  const [monthRows, catalog, reads, openRouterAsOf] = await Promise.all([
    rankingObservations(db, MONTH_READ_DAYS),
    catalogRows(db),
    sourceReads(db),
    rankingsAsOf(db),
  ])
  const rows = newestDays(monthRows, SERIES_DAYS)
  const summary = summarizeSpend(rows, catalog)
  const rankings = rankingsMeta(ctx, rows, reads, openRouterAsOf, summarizeRankings(rows).coverage)

  const priceSourceIds = ctx.registry.sources
    .filter((s) => s.axis === 'pricing-catalog')
    .map((s) => s.source_id)
  const price_sources: SourceRef[] = priceSourceIds
    .map((id) => {
      const stamp = reads.cited.get(id)
      return stamp ? { source_id: id, label: labelOf(id).label, ...stamp } : null
    })
    .filter((s): s is SourceRef => s !== null)

  return {
    as_of: ctx.as_of,
    computed_at: ctx.now().toISOString(),
    status: rankings.status,
    window: summary.window,
    providers: summary.providers,
    totals: summary.totals,
    month_to_date: spendMonthToDate(monthRows, catalog),
    excluded: summary.excluded,
    rankings: { provenance: rankings.provenance, source: rankings.source, meta: rankings.meta },
    price_sources,
    caveat: SPEND_CAVEAT,
  }
}
