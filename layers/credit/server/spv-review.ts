// The judge's reading of a document the campus-vehicle finder stored (spv-find.ts), offered as a
// CAMPUS VEHICLE REVIEW entry in readJudgePending. The model only names the vehicle, its campus
// and tenant, and finds the sentences; the Worker checks each against the R2 copy (checkSpvTie)
// and resolves the tenant to a company the credit reader tracks itself (tenantOf). A failing
// tie is dropped with an ops event. A vehicle is `tied` once an issuer tie that names its campus
// or tenant and a tenant tie for the same campus both pass (publishGate), and is published only
// after a fund's N-PORT report shows notes filed under its name (spv-find.ts sameIssuer).

import { and, asc, eq, gt, isNull } from 'drizzle-orm'
import { z } from 'zod'

import * as tables from '#server/db/schema'
import { contains, documentText } from '#layers/core/server/pipeline/document-text'
import { judgeReview } from '#layers/core/server/pipeline/judge/review'
import type { RawReader } from '#layers/core/server/utils/pipeline-raw'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { comparable } from '#layers/core/server/utils/quote-match'
import { CREDIT_ISSUERS, ISSUER_BY_CIK } from './issuers'
import { handListed, spvExcerpts, SPV_SEARCHES, tenantOf, vehicleKey } from './spv-find'
import { SPV_VEHICLES } from './spv'

/** Documents offered per judge run, oldest filing first. */
const SPV_REVIEW_LIMIT = 3

export const SPV_ROLES = ['issuer', 'tenant', 'support'] as const

const JudgeSpvTie = z.strictObject({
  role: z.enum(SPV_ROLES),
  quote: z.string().min(20).max(400),
})

const JudgeSpvVehicle = z.strictObject({
  issuer: z.string().min(3).max(120),
  campus: z.string().min(2).max(120),
  tenant: z.string().min(2).max(80),
  ties: JudgeSpvTie.array().min(1).max(6),
})

const JudgeSpvReading = z.strictObject({
  document_id: z.string().min(1).max(120),
  vehicles: JudgeSpvVehicle.array().max(6),
})
export type JudgeSpvReading = z.infer<typeof JudgeSpvReading>
type Vehicle = z.infer<typeof JudgeSpvVehicle>
type Tie = z.infer<typeof JudgeSpvTie>

/** What each role's quote must say, beside the names (checkSpvTie). */
const ROLE_CUES: Readonly<Record<Tie['role'], RegExp>> = {
  issuer:
    /\b(notes?|bonds?|issued|issuer|lessor|landlord|developer|owner|joint venture|venture|formed|financ\w*|borrow\w*)\b/i,
  tenant: /\b(leas\w*|tenant|operat\w*|data cent(er|re)|campus|load|power)\b/i,
  support: /\b(guarant\w*|residual value|backstop|indemnif\w*)\b/i,
}

const named = (quote: string, name: string) => contains(quote, name)

interface SpvReviewEntry {
  document_id: string
  filer: string
  form: string
  file_type: string
  filed: string
  /** The vehicles already listed: send none of these. */
  known: { issuer: string; campus: string; tenant: string }[]
  /** The companies a tenant can be: a vehicle leased to anyone else is not sent. */
  tenants: string[]
  /** Runs of the document's text around the phrase it was found by, each verbatim. */
  excerpts: string[]
}

/** Documents the judge has yet to read, oldest filing first. */
async function pendingDocuments(db: PipelineDb) {
  return db
    .select()
    .from(tables.spvDocuments)
    .where(
      and(
        eq(tables.spvDocuments.status, 'read'),
        gt(tables.spvDocuments.excerpts, 0),
        isNull(tables.spvDocuments.judged_at),
      ),
    )
    .orderBy(asc(tables.spvDocuments.filed))
}

async function knownVehicles(db: PipelineDb) {
  const found = await db
    .select({
      issuer: tables.spvFoundVehicles.issuer,
      campus: tables.spvFoundVehicles.campus,
      ticker: tables.spvFoundVehicles.tenant_ticker,
    })
    .from(tables.spvFoundVehicles)
  const name = (ticker: string) => CREDIT_ISSUERS.find((i) => i.ticker === ticker)?.name ?? ticker
  return [
    ...SPV_VEHICLES.map((v) => ({ issuer: v.issuer, campus: v.campus, tenant: v.tenant })),
    ...found.map((v) => ({ issuer: v.issuer, campus: v.campus, tenant: name(v.ticker) })),
  ]
}

/** The CAMPUS VEHICLE REVIEW block: the oldest unread documents, with their text. */
export async function spvReview(
  db: PipelineDb,
  readRaw: RawReader,
  limit = SPV_REVIEW_LIMIT,
): Promise<SpvReviewEntry[]> {
  const pending = await pendingDocuments(db)
  if (!pending.length) return []
  const known = await knownVehicles(db)
  const out: SpvReviewEntry[] = []
  for (const d of pending) {
    if (out.length >= limit) break
    const html = d.raw_key ? await readRaw(d.raw_key) : null
    if (html === null) continue
    const phrases = SPV_SEARCHES.find((s) => s.key === d.search)?.phrases ?? []
    out.push({
      document_id: d.document_id,
      filer: d.filer,
      form: d.form,
      file_type: d.file_type,
      filed: d.filed,
      known,
      tenants: CREDIT_ISSUERS.map((i) => i.name),
      excerpts: spvExcerpts(documentText(html), phrases),
    })
  }
  return out
}

/**
 * Why a tie doesn't hold against the document, or null when it does. `filerIsTenant`: the
 * document is the tenant's own, so its "we" is the tenant.
 */
export function checkSpvTie(
  t: Tie,
  v: Pick<Vehicle, 'issuer' | 'campus' | 'tenant'>,
  text: string,
  filerIsTenant: boolean,
): { reason: string; detail: string } | null {
  if (!contains(text, t.quote))
    return { reason: 'quote-not-in-document', detail: t.quote.slice(0, 120) }
  if (!ROLE_CUES[t.role].test(t.quote)) return { reason: 'role-not-in-quote', detail: t.role }
  const tenantNamed = named(t.quote, v.tenant) || filerIsTenant
  switch (t.role) {
    case 'issuer':
      if (!named(t.quote, v.issuer)) return { reason: 'issuer-not-in-quote', detail: v.issuer }
      return null
    case 'tenant':
      if (!named(t.quote, v.campus)) return { reason: 'campus-not-in-quote', detail: v.campus }
      if (!tenantNamed) return { reason: 'tenant-not-in-quote', detail: v.tenant }
      return null
    case 'support':
      if (!tenantNamed) return { reason: 'tenant-not-in-quote', detail: v.tenant }
      return null
  }
}

/** Whether an issuer tie's quote also names the campus or the tenant. */
export const linksVehicle = (quote: string, v: Pick<Vehicle, 'campus' | 'tenant'>): boolean =>
  named(quote, v.campus) || named(quote, v.tenant)

/** Two names of one campus: one contains the other, as compared. */
export const sameCampus = (a: string, b: string): boolean => {
  const x = vehicleKey(a)
  const y = vehicleKey(b)
  return x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x))
}

/**
 * Whether a vehicle's ties pass the publish gate: an issuer tie that names its campus or tenant,
 * and a tenant tie for the same campus and tenant.
 */
export function publishGate(
  ties: readonly { role: string; links: boolean; campus: string; tenant_ticker: string }[],
): boolean {
  const issuers = ties.filter((t) => t.role === 'issuer' && t.links)
  const tenants = ties.filter((t) => t.role === 'tenant')
  return issuers.some((i) =>
    tenants.some((t) => t.tenant_ticker === i.tenant_ticker && sameCampus(t.campus, i.campus)),
  )
}

const hash = (s: string): string => {
  let h = 5381
  for (const c of comparable(s).toLowerCase()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0
  return h.toString(36)
}

interface SpvReviewReport {
  accepted: number
  known: number
  tied: string[]
  settled: number
  rejected: { reason: string; detail: string; document_id: string }[]
}

/** Gate and store the campus-vehicle readings of one judge run, then settle each document answered. */
export async function applySpvReadings(
  db: PipelineDb,
  readRaw: RawReader,
  readings: readonly JudgeSpvReading[],
  now: Date,
): Promise<SpvReviewReport> {
  const report: SpvReviewReport = { accepted: 0, known: 0, tied: [], settled: 0, rejected: [] }
  if (!readings.length) return report
  const at = now.toISOString()
  const pending = new Map((await pendingDocuments(db)).map((d) => [d.document_id, d]))
  for (const reading of readings) {
    const { document_id } = reading
    const doc = pending.get(document_id)
    if (!doc) {
      report.rejected.push({ reason: 'not-offered', detail: document_id, document_id })
      continue
    }
    const html = doc.raw_key ? await readRaw(doc.raw_key) : null
    if (html === null) {
      report.rejected.push({
        reason: 'document-not-stored',
        detail: String(doc.raw_key),
        document_id,
      })
      continue
    }
    pending.delete(document_id)
    const text = documentText(html)
    const filerIssuer = ISSUER_BY_CIK.get(doc.cik) ?? null
    for (const v of reading.vehicles) {
      if (handListed(v.issuer)) {
        report.known++
        continue
      }
      const tenant = tenantOf(v.tenant)
      if (!tenant) {
        report.rejected.push({ reason: 'tenant-not-tracked', detail: v.tenant, document_id })
        continue
      }
      // A vehicle files nothing: a filer naming itself is not one.
      if (vehicleKey(v.issuer) === vehicleKey(doc.filer)) {
        report.rejected.push({ reason: 'issuer-is-filer', detail: v.issuer, document_id })
        continue
      }
      const key = vehicleKey(v.issuer)
      const filerIsTenant = filerIssuer?.ticker === tenant.ticker
      const rows: (typeof tables.spvFoundTies.$inferInsert)[] = []
      for (const t of v.ties) {
        const failed = checkSpvTie(t, v, text, filerIsTenant)
        if (failed) {
          report.rejected.push({ ...failed, document_id })
          continue
        }
        rows.push({
          id: `${key}:${t.role}:${hash(t.quote)}`,
          vehicle_key: key,
          role: t.role,
          campus: v.campus,
          tenant_ticker: tenant.ticker,
          links: t.role === 'issuer' && linksVehicle(t.quote, v),
          quote: t.quote,
          document_id,
          accession_no: doc.accession_no,
          filer: doc.filer,
          form: doc.file_type === doc.form ? doc.form : `${doc.form} ${doc.file_type}`,
          first_seen_at: at,
          source_url: doc.source_url,
          fetched_at: doc.fetched_at,
        })
      }
      if (!rows.length) continue
      await db
        .insert(tables.spvFoundVehicles)
        .values({
          vehicle_key: key,
          issuer: v.issuer,
          campus: v.campus,
          tenant_ticker: tenant.ticker,
          status: 'found',
          cusip6: null,
          search: null,
          detail: null,
          checked_at: null,
          first_seen_at: at,
          published_at: null,
        })
        .onConflictDoNothing()
      for (const r of rows) {
        const stored = await db
          .insert(tables.spvFoundTies)
          .values(r)
          .onConflictDoNothing()
          .returning({ id: tables.spvFoundTies.id })
        report.accepted += stored.length
      }
      const [vehicle] = await db
        .select({ status: tables.spvFoundVehicles.status })
        .from(tables.spvFoundVehicles)
        .where(eq(tables.spvFoundVehicles.vehicle_key, key))
      if (vehicle?.status !== 'found') continue
      const ties = await db
        .select()
        .from(tables.spvFoundTies)
        .where(eq(tables.spvFoundTies.vehicle_key, key))
      if (publishGate(ties)) {
        await db
          .update(tables.spvFoundVehicles)
          .set({ status: 'tied' })
          .where(eq(tables.spvFoundVehicles.vehicle_key, key))
        report.tied.push(v.issuer)
      }
    }
    await db
      .update(tables.spvDocuments)
      .set({ judged_at: at })
      .where(eq(tables.spvDocuments.document_id, document_id))
    report.settled++
  }
  return report
}

/** The campus-vehicle review (server/registries/judge.ts): vehicles read from a filing that names one. */
export const SPV_REVIEW = judgeReview({
  key: 'spv_vehicles',
  reading: JudgeSpvReading,
  max: 12,
  empty: { accepted: 0, known: 0, tied: [], settled: 0, rejected: [] } as SpvReviewReport,
  apply: ({ db, readRaw, now }, readings) => applySpvReadings(db, readRaw, readings, now),
  rejected: { noun: 'campus-vehicle tie(s)', subject: 'document_id' },
  offer: { key: 'spv_review', read: ({ db, readRaw }) => spvReview(db, readRaw) },
})
