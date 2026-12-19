// The adoption panels' read side: recipe_observations turned into the payload
// (layers/adoption/shared/utils/adoption-views.ts). Every figure keeps its source URL and
// fetch time; a recipe with no stored rows yields an empty entry, never a guess.

import { PROVIDER_ORDER } from '#layers/core/server/utils/terminal-sources'
import { GITHUB_AGENT_RECIPES } from '../recipes/github-agent-prs'
import {
  CONTROL_BASE,
  CONTROL_INDEX_ID,
  DOWNLOAD_SERIES,
  deriveDownloadSeries,
  dayRows,
  normalizedId,
  shareId,
  trailingRatio,
  weeklyRatio,
  type SeriesPoint,
} from '../recipes/download-series'
import { NPM_CONTROL_RECIPES, NPM_LAB_RECIPES } from '../recipes/npm-downloads'
import { PYPI_LAB_RECIPES } from '../recipes/pypi-downloads'
import { RADAR_AGENT_TRAFFIC } from '../recipes/radar-agent-traffic'
import { RAMP_AI_INDEX } from '../recipes/ramp-ai-index'

const dayOf = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS
const isLab = (c: CompanyId): c is LabId => (PROVIDER_ORDER as readonly string[]).includes(c)

// ── Adoption: Ramp, package downloads, coding-agent PRs ─────────────────────

export const RAMP_CAVEAT =
  'Share of US businesses on Ramp that spent anything with the vendor in the month, by card or bill pay. It measures adoption, not spend, and covers Ramp’s customers only. Ramp restates past months between releases. This is the newest release, and each earlier one is in the export. Google and Meta aren’t in Ramp’s vendor series.'
export const DOWNLOADS_CAVEAT =
  'Every download counts, including CI and bots. Days when npm’s stats were down are left out, so a week with one is partial. Watch the trend instead of the level, and don’t read downloads as users.'
export const NORMALIZED_CAVEAT =
  'Divided by the median of react, typescript, express, lodash and axios, each against its own June 2025 average. That cancels swings across all of npm. It doesn’t cancel growth AI coding brings to every package.'
export const SHARE_CAVEAT =
  'Each lab’s main SDK against the other tracked labs’ main SDKs on the same registry. The openai package also calls other labs’ OpenAI-compatible APIs, so it overstates OpenAI.'
export const AGENT_PRS_CAVEAT =
  'Public repositories only, one trend per agent. Each agent leaves a different trace (a default-on PR footer users can turn off, a bot author, a branch name), so the counts can’t be read as shares of one market. Days before we started counting were counted later, from the pull requests that still existed then. Those rows are marked retrospective.'
export const AGENT_TRAFFIC_CAVEAT =
  'Share of the requests Cloudflare Radar classes as AI assistant traffic, on sites behind Cloudflare. It counts web requests, not users or tasks, so an agent that works through app connectors barely shows. Radar reclassifies bots, so a jump between two weeks can be a change of label. The week in progress is left out.'

const AGENT_PACKAGES = new Set(['@anthropic-ai/claude-code', '@openai/codex', '@google/gemini-cli'])

function windowSums(points: readonly { date: string; value: number }[]) {
  const byDay = new Map(points.map((p) => [dayOf(p.date), p.value]))
  const last = points.reduce((m, p) => Math.max(m, dayOf(p.date)), -Infinity)
  const sum = (end: number) => {
    let s = 0
    for (let d = end - 27; d <= end; d++) {
      const v = byDay.get(d)
      if (v === undefined) return null
      s += v
    }
    return s
  }
  return Number.isFinite(last)
    ? {
        last_28d: sum(last),
        prior_28d: sum(last - 28),
        through: new Date(last * DAY_MS).toISOString().slice(0, 10),
      }
    : { last_28d: null, prior_28d: null, through: null }
}

/**
 * Pure: per-ISO-week sums (Monday to Sunday, UTC), oldest week first, through
 * the newest week whose Sunday is on record, so the week still running never
 * reads as a drop. A week missing any day is partial: its total covers only
 * the days present. A week is retrospective when any of its days is.
 */
export function weeklySums(
  points: readonly { date: string; value: number; retrospective?: boolean }[],
): AgentPrWeek[] {
  const byDay = new Map<number, { value: number; retrospective: boolean }>()
  let last = -Infinity
  for (const p of points) {
    const d = dayOf(p.date)
    byDay.set(d, { value: p.value, retrospective: p.retrospective === true })
    if (d > last) last = d
  }
  // Day 0 (1970-01-01) was a Thursday, so (d + 3) % 7 is days since Monday.
  const mondayOf = (d: number) => d - ((d + 3) % 7)
  const weeks = new Map<number, { days: number; total: number; retrospective: boolean }>()
  for (const [d, v] of byDay) {
    const monday = mondayOf(d)
    if (monday + 6 > last) continue
    const w = weeks.get(monday) ?? { days: 0, total: 0, retrospective: false }
    w.days++
    w.total += v.value
    w.retrospective ||= v.retrospective
    weeks.set(monday, w)
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => a - b)
    .map(([monday, w]) => ({
      week: new Date(monday * DAY_MS).toISOString().slice(0, 10),
      days: w.days,
      total: w.total,
      partial: w.days < 7,
      retrospective: w.retrospective,
    }))
}

export async function queryAdoption(db: PipelineDb): Promise<AdoptionData> {
  const pkgRecipes = [
    ...NPM_LAB_RECIPES.map((r) => ({ r, registry: 'npm' as const })),
    ...PYPI_LAB_RECIPES.map((r) => ({ r, registry: 'PyPI' as const })),
  ]
  const ids = [
    RAMP_AI_INDEX.id,
    ...pkgRecipes.map((p) => p.r.id),
    ...NPM_CONTROL_RECIPES.map((r) => r.id),
    ...GITHUB_AGENT_RECIPES.map((r) => r.id),
    RADAR_AGENT_TRAFFIC.id,
  ]
  const rows = await recipeRows(db, ids)
  const of = (id: string) => rows.filter((r) => r.recipe_id === id)
  const days = new Map(
    [...pkgRecipes.map((p) => p.r), ...NPM_CONTROL_RECIPES].map((r) => [r.id, dayRows(of(r.id))]),
  )
  const derived = deriveDownloadSeries(days)
  const hasSeries = new Set(DOWNLOAD_SERIES.map((s) => s.id))

  const rampRows = of(RAMP_AI_INDEX.id)
  const current = rampRows.filter((r) => !r.key.includes('@') && r.value !== null)
  let ramp: AdoptionData['ramp'] = null
  const newestRamp = newestRecipeRow(current)
  if (newestRamp) {
    const months = [...new Set(current.map((r) => r.date))].sort()
    const keys = [...new Set(current.map((r) => r.key))]
    const at = new Map(current.map((r) => [`${r.key}|${r.date}`, r]))
    const latest = (k: string) => at.get(`${k}|${months.at(-1)}`)?.value ?? -1
    const series = keys
      .sort((a, b) => (a === 'overall' ? -1 : b === 'overall' ? 1 : latest(b) - latest(a)))
      .map((key) => {
        const any = current.find((r) => r.key === key)!
        const vendor = recipePayload(any).vendor
        return {
          key,
          label: key === 'overall' ? 'Any AI vendor' : typeof vendor === 'string' ? vendor : key,
          lab: LAB_OF_NAME[key] ?? null,
          values: months.map((m) => at.get(`${key}|${m}`)?.value ?? null),
        }
      })
    const releases = rampRows.map((r) => r.key.split('@')[1]).filter((d): d is string => Boolean(d))
    const version = recipePayload(newestRamp).data_version
    ramp = {
      months,
      series,
      release_seen: releases.sort().at(-1) ?? newestRamp.first_seen_at.slice(0, 10),
      data_version: typeof version === 'string' ? version : null,
      source: recipeCite(RAMP_AI_INDEX.id, 'Ramp AI Index', newestRamp),
    }
  }

  const downloads = pkgRecipes.flatMap(({ r, registry }) => {
    if (!isLab(r.company)) return []
    const rs = of(r.id).filter((x) => x.value !== null)
    const pkg =
      rs[0]?.key ?? /\/([^/]+)\/?$/.exec(r.url({ now: new Date(), newest: null }))?.[1] ?? r.id
    const newest = newestRecipeRow(rs)
    const clean = days.get(r.id)!.filter((d) => !d.outage)
    const points = clean.map((x) => ({ date: x.date, value: x.value }))
    const windows = windowSums(points)
    const normalized =
      registry === 'npm' ? derivedWindows(clean, derived.index, windows.through, 'downloads') : null
    const shareDays = derived.share.get(r.id)
    const shareOf = shareDays?.length
      ? (() => {
          const on = new Set(shareDays.map((p) => p.date))
          const lab = clean.filter((d) => on.has(d.date))
          return derivedWindows(lab, derived.share_totals[registry], windows.through, 'share')
        })()
      : null
    return [
      {
        recipe_id: r.id,
        lab: r.company,
        registry,
        package: pkg,
        kind: AGENT_PACKAGES.has(pkg) ? ('agent' as const) : ('sdk' as const),
        ...windows,
        weekly: weeklySums(points).map(({ retrospective: _, ...w }) => w),
        normalized_last_28d: normalized?.last ?? null,
        normalized_prior_28d: normalized?.prior ?? null,
        normalized: normalized?.weekly ?? [],
        share_28d: shareOf?.last ?? null,
        share: shareOf?.weekly ?? [],
        series: {
          normalized: hasSeries.has(normalizedId(r.id)) ? normalizedId(r.id) : null,
          share: hasSeries.has(shareId(r.id)) ? shareId(r.id) : null,
        },
        source: newest ? recipeCite(r.id, `${registry} ${pkg}`, newest) : null,
      },
    ]
  })

  const agent_prs = GITHUB_AGENT_RECIPES.flatMap((r) => {
    if (!isLab(r.company)) return []
    const rs = of(r.id).filter((x) => x.value !== null)
    const newest = newestRecipeRow(rs)
    const agent = rs[0]?.key ?? r.description.replace(/^.* from (.+?) \(search.*$/, '$1')
    return [
      {
        recipe_id: r.id,
        lab: r.company,
        agent,
        query: /\(search: (.*)\)$/.exec(r.description)?.[1] ?? '',
        days: rs
          .map((x) => ({ date: x.date, value: x.value! }))
          .sort((a, b) => (a.date < b.date ? -1 : 1)),
        weekly: weeklySums(
          rs.map((x) => ({
            date: x.date,
            value: x.value!,
            retrospective: recipePayload(x).retrospective === true,
          })),
        ),
        source: newest ? recipeCite(r.id, `GitHub search: ${agent}`, newest) : null,
      },
    ]
  })

  const trafficRows = of(RADAR_AGENT_TRAFFIC.id).filter((r) => r.value !== null)
  let agent_traffic: AdoptionData['agent_traffic'] = null
  const newestTraffic = newestRecipeRow(trafficRows)
  if (newestTraffic) {
    const weeks = [...new Set(trafficRows.map((r) => r.date))].sort()
    const at = new Map(trafficRows.map((r) => [`${r.key}|${r.date}`, r.value!]))
    const tied = [...new Set(trafficRows.map((r) => r.key))].filter((k) => k in RADAR_LAB_BOTS)
    const newest = (k: string) => at.get(`${k}|${weeks.at(-1)}`) ?? -1
    agent_traffic = {
      weeks,
      series: [
        ...tied
          .sort((a, b) => newest(b) - newest(a) || a.localeCompare(b))
          .map((key) => ({
            key,
            label: key,
            ...RADAR_LAB_BOTS[key]!,
            values: weeks.map((w) => at.get(`${key}|${w}`) ?? null),
          })),
        {
          key: AGENT_TRAFFIC_REST,
          label: 'Every other bot',
          lab: null,
          role: null,
          // Summed from the bots Radar lists, at Radar's six decimals.
          values: weeks.map((w) => {
            const others = trafficRows.filter((r) => r.date === w && !(r.key in RADAR_LAB_BOTS))
            return others.length
              ? Number(others.reduce((s, r) => s + r.value!, 0).toFixed(6))
              : null
          }),
        },
      ],
      source: recipeCite(RADAR_AGENT_TRAFFIC.id, 'Cloudflare Radar', newestTraffic),
    }
  }

  const controls: AdoptionData['controls'] = {
    series_id: CONTROL_INDEX_ID,
    base: { ...CONTROL_BASE },
    packages: NPM_CONTROL_RECIPES.map((r) => {
      const rs = of(r.id).filter((x) => x.value !== null)
      const newest = newestRecipeRow(rs)
      const pkg = rs[0]?.key ?? r.description.replace(/^Daily npm downloads of (\S+),.*$/, '$1')
      return {
        recipe_id: r.id,
        package: pkg,
        source: newest ? recipeCite(r.id, `npm ${pkg}`, newest) : null,
      }
    }),
    index: weeklyRatio(
      derived.index,
      derived.index.map((p) => ({ date: p.date, value: 1 })),
    ),
    outage_days: derived.outage_days,
  }

  return {
    as_of: recipeAsOf(rows),
    ramp,
    downloads,
    controls,
    agent_prs,
    agent_traffic,
    caveats: {
      ramp: RAMP_CAVEAT,
      downloads: DOWNLOADS_CAVEAT,
      normalized: NORMALIZED_CAVEAT,
      share: SHARE_CAVEAT,
      agent_prs: AGENT_PRS_CAVEAT,
      agent_traffic: AGENT_TRAFFIC_CAVEAT,
    },
  }
}

/**
 * A derived series read the way the raw one is: per week, and the 28 days
 * through `through` against the 28 before, each a ratio of sums over the days
 * both carry (at least 21 of 28). Downloads are scaled to the days in the
 * week or window; a share isn't.
 */
function derivedWindows(
  num: readonly SeriesPoint[],
  den: readonly { date: string; value: number }[],
  through: string | null,
  as: 'downloads' | 'share',
) {
  const [weekScale, windowScale] = as === 'share' ? [1, 1] : [7, 28]
  const trailing = trailingRatio(num, den, 28, 21, windowScale)
  const at = (d: string | null) => (d ? (trailing.find((p) => p.date === d)?.value ?? null) : null)
  const prior = through
    ? new Date(Date.parse(`${through}T00:00:00Z`) - 28 * DAY_MS).toISOString().slice(0, 10)
    : null
  return { weekly: weeklyRatio(num, den, weekScale), last: at(through), prior: at(prior) }
}

/** Every recipe the adoption view reads, for the cache key. */
export const ADOPTION_RECIPE_IDS = [
  RAMP_AI_INDEX,
  ...NPM_LAB_RECIPES,
  ...PYPI_LAB_RECIPES,
  ...NPM_CONTROL_RECIPES,
  ...GITHUB_AGENT_RECIPES,
  RADAR_AGENT_TRAFFIC,
].map((r) => r.id)
