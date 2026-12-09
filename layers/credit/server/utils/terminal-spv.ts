// The campus vehicles on /api/credit/raises: each vehicle spv.ts ties to a campus and a
// tenant, its notes as the funds that hold them state their terms, and per report period the
// median of the prices those funds marked them at. A note's maturity is the newest holding's,
// and its coupon the most precise any fund states: funds round it differently (PIMCO states
// Beignet's 6.581% as 6.58). The marks are fund valuations (most at fair-value level 2, from a pricing
// service), not trades.

import { count, max } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { spvVehicles } from '../spv-find'

type HoldingRow = typeof tables.spvHoldings.$inferSelect

/** The cache key a view of the vehicles adds: the reports found and read. */
export async function spvStamp(db: PipelineDb): Promise<string> {
  const [[r], [h]] = await Promise.all([
    db.select({ n: count(), at: max(tables.spvReports.fetched_at) }).from(tables.spvReports),
    db.select({ n: count(), at: max(tables.spvHoldings.fetched_at) }).from(tables.spvHoldings),
  ])
  return `${r?.n ?? 0}:${r?.at ?? ''}:${h?.n ?? 0}:${h?.at ?? ''}`
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : Math.round(((s[m - 1]! + s[m]!) / 2) * 10_000) / 10_000
}

/** One period's marks of one note: one holding per fund (series), the largest if it holds two lots. */
export function markOf(period: string, rows: readonly HoldingRow[]): SpvMark | null {
  const byFund = new Map<string, HoldingRow>()
  for (const r of rows) {
    const key = `${r.accession_no}|${r.series ?? ''}`
    const had = byFund.get(key)
    if (!had || r.balance > had.balance) byFund.set(key, r)
  }
  const held = [...byFund.values()].sort((a, b) => b.balance - a.balance)
  const prices = held.flatMap((r) => (r.price === null ? [] : [r.price]))
  if (!prices.length) return null
  return {
    period,
    price: median(prices),
    low: Math.min(...prices),
    high: Math.max(...prices),
    funds: held.length,
    principal_held: held.reduce((n, r) => n + r.balance, 0),
    holdings: held.map((r) => ({
      filer: r.filer,
      series: r.series,
      principal: r.balance,
      price: r.price,
      fair_value_level: r.fair_value_level,
      accession_no: r.accession_no,
      source_url: r.source_url,
      fetched_at: r.fetched_at,
    })),
  }
}

const decimals = (n: number) => (String(n).split('.')[1] ?? '').length

/** The value stated to the most decimal places; among equals, the most common. */
export function mostPrecise(values: readonly (number | null)[]): number | null {
  const stated = values.filter((v): v is number => v !== null)
  if (!stated.length) return null
  const best = Math.max(...stated.map(decimals))
  const top = stated.filter((v) => decimals(v) === best)
  const tally = new Map<number, number>()
  for (const v of top) tally.set(v, (tally.get(v) ?? 0) + 1)
  return [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0]
}

export function notesOf(rows: readonly HoldingRow[]): SpvNote[] {
  const byCusip = new Map<string, HoldingRow[]>()
  for (const r of rows) {
    if (r.units !== 'PA') continue
    byCusip.set(r.cusip, [...(byCusip.get(r.cusip) ?? []), r])
  }
  return [...byCusip.entries()]
    .map(([cusip, rs]) => {
      const newest = [...rs].sort(
        (a, b) => b.period.localeCompare(a.period) || b.fetched_at.localeCompare(a.fetched_at),
      )[0]!
      const periods = [...new Set(rs.map((r) => r.period))].sort().reverse()
      return {
        cusip,
        title: newest.title || newest.name,
        currency: newest.currency,
        coupon: mostPrecise(rs.map((r) => r.coupon)),
        maturity: newest.maturity,
        marks: periods.flatMap((p) => {
          const m = markOf(
            p,
            rs.filter((r) => r.period === p),
          )
          return m ? [m] : []
        }),
      }
    })
    .sort(
      (a, b) =>
        (a.maturity ?? '').localeCompare(b.maturity ?? '') || a.cusip.localeCompare(b.cusip),
    )
}

export async function queryCampusVehicles(db: PipelineDb): Promise<SpvVehicleView[]> {
  const [vehicles, holdings, tallies] = await Promise.all([
    spvVehicles(db),
    db.select().from(tables.spvHoldings),
    db
      .select({
        vehicle_id: tables.spvReports.vehicle_id,
        status: tables.spvReports.status,
        n: count(),
      })
      .from(tables.spvReports)
      .groupBy(tables.spvReports.vehicle_id, tables.spvReports.status),
  ])
  const tally = (id: string, status: string) =>
    tallies.find((t) => t.vehicle_id === id && t.status === status)?.n ?? 0
  return vehicles.map((v) => ({
    id: v.id,
    found: v.found === true,
    issuer: v.issuer,
    tenant: v.tenant,
    tenant_ticker: v.tenant_ticker,
    campus: v.campus,
    sites: v.sites,
    ties: v.ties,
    notes: notesOf(holdings.filter((h) => h.vehicle_id === v.id)),
    reports: {
      read: tally(v.id, 'read'),
      none: tally(v.id, 'none'),
      failed: tally(v.id, 'failed'),
      pending: tally(v.id, 'pending'),
    },
  }))
}
