import { z } from 'zod'
import { provenanceFields } from './provenance'

// One zod schema per store table (snapshots, entities, changes, alerts,
// source_runs). The row schema is the contract; server/db/schema.ts mirrors
// it column for column, and layers/core/server/utils/pipeline-store.ts validates every row
// against it before D1 sees the row.

export const providerEnum = z.enum([
  'openai',
  'anthropic',
  'google',
  'xai',
  'meta',
  'mistral',
  'deepseek',
  'alibaba',
  'moonshot',
  'other',
])
// 'ranking' is a time series (one row per UTC day and model), not an event:
// layers/core/server/pipeline/judge/pending.ts and queryMovement() both exclude it.
// 'revenue' is one XBRL fact (a filer, a tag, a period, a filing): an event
// when a new filing adds or restates one, so the judge does see it.
// 'recommendation' is the drift check on the editorial class map
// (layers/pricing/server/pipeline/recommendations.ts): one row per mapped (provider, class),
// whose payload says whether the vendor sentence the mapping rests on is
// still on the vendor's page. A flip to `present: false` is an event.
export const entityTypeEnum = z.enum([
  'job',
  'model',
  'filing',
  'incident',
  'ranking',
  'revenue',
  'recommendation',
  // 'filer': a lab's CIK, resolved from its own S-1 hit by the pending_filers
  // patterns in sources.yaml (parsers/sec/pending-filers.ts). One row per lab.
  'filer',
  // 'disclosure': one entry on a lab's misalignment-disclosure index (a
  // report or a notice); 'disclosure_timeline': the dates printed on one
  // report's own page. A lab without an index has neither (sources.yaml cut).
  'disclosure',
  'disclosure_timeline',
  // 'document': a registration filing's primary document name, read off its
  // EDGAR filing index: the key a prospectus-revenue source is derived from.
  'document',
  // 'offering': the terms a registration filing's cover states (amendment
  // number, price range, listing), one row per filing (prospectus-offering.ts).
  'offering',
  // What else a registration document prints (parsers/sec/prospectus-*.ts):
  // 'statement', the statement of operations for one period (one row per
  // filing and period); 'commitment', one contractual-commitment schedule;
  // 'concentration', one 10%-customer table; 'shares', "The Offering" share
  // counts; 'risk_factors', every risk-factor heading; 'equity_sales', the
  // preferred-stock sales it states. One filing each.
  'statement',
  'commitment',
  'concentration',
  'shares',
  'risk_factors',
  'equity_sales',
  // 'report_deadline': one periodic report a whitelisted filer owes, the latest
  // filed and the next due, with its deadline and status
  // (layers/companies/server/pipeline/parsers/sec/report-deadlines.ts).
  'report_deadline',
  // 'filed_fact': a hyperscaler series point a new 10-Q/10-K moved
  // (layers/companies/server/exposure/alerts.ts). Written only as the change an
  // alert cites; the facts themselves live in filed_facts, not entities.
  'filed_fact',
  // 'guidance': a capex figure a hyperscaler's earnings release prints for a
  // fiscal year, against its previous one; 'guidance_check': a 10-Q or 10-K's
  // year-to-date capex against that figure (exposure/guidance-alerts.ts).
  // Like filed_fact, written only as the change an alert cites.
  'guidance',
  'guidance_check',
  // 'gpu_price': the equal-weight H100 or B200 rental median on two reads
  // seven days apart (layers/compute/server/pipeline/gpu-median-floor.ts).
  // Written only as the change its alert cites; the prices live in
  // recipe_observations.
  'gpu_price',
  // The recipe-observation rules (layers/core/server/pipeline/observation-alerts.ts): an adoption
  // series' week or Ramp month, a data-center site, a model's rate limits, a posted-pay cell. Like
  // gpu_price, written only as the change an alert cites; the readings live in recipe_observations.
  'adoption_series',
  'data_center',
  'rate_limit',
  'pay_band',
  // The capability rule (layers/models/server/pipeline/capability-alerts.ts): a new model that
  // tops its group on Epoch AI's Capabilities Index. Written only as the change its alert cites.
  'capability',
  // The token-claims rule (layers/companies/server/tokens/alerts.ts): a token volume a company
  // stated in its own words. Written only as the change its alert cites.
  'token_claim',
  // The deal-score rule (layers/press/server/pipeline/deal-alerts.ts): a filed figure and the
  // press reports of a deal's size it scored. Written only as the change its alert cites.
  'deal_score',
  // The revenue-score rule (layers/press/server/pipeline/revenue-alerts.ts): a lab's own filing
  // and the press reports of its revenue it scored. Written only as the change its alert cites.
  'revenue_score',
  // The supplier-passage rule (layers/companies/server/suppliers/alerts.ts): the new passages of
  // one supplier filing. Written only as the change its alert cites; the passages live in
  // supplier_passages.
  'supplier_passage',
  // The new-issue rule (layers/credit/server/alerts.ts): a tracked company's new pricing term
  // sheet against its previous one. Written only as the change its alert cites; the deals
  // live in debt_offerings and debt_tranches.
  'debt_offering',
  // The off-balance rule (layers/credit/server/obligation-alerts.ts): a tracked company's new
  // 10-Q, 10-K or 20-F figure for one kind of off-balance-sheet obligation against the date
  // before. Written only as the change its alert cites; the figures live in
  // off_balance_obligations.
  'off_balance_obligation',
  // The raise rule (layers/credit/server/raise-alerts.ts): a tracked company's new raise
  // other than straight notes (convertibles, preferred, shares, a program, a loan), one per
  // series. Written only as the change its alert cites; the raises live in capital_raises.
  'capital_raise',
])
export const changeTypeEnum = z.enum(['added', 'removed', 'modified'])
export const severityEnum = z.enum(['info', 'notable', 'critical'])
// The deterministic rules (layers/companies/server/pipeline/filing-floors.ts, prospectus-floor.ts, layers/models/server/pipeline/model-floor.ts,
// hiring-rollup.ts, gpu-median-floor.ts, observation-alerts.ts; layers/companies/server/exposure/alerts.ts, guidance-alerts.ts) and the judge lane.
export const alertRuleEnum = z.enum([
  'agent-judge',
  's1-floor',
  'periodic-floor',
  'late-filing-floor',
  'missed-deadline-floor',
  'cik-resolved',
  'model-floor',
  'prospectus-floor',
  'hiring-rollup',
  'filed-fact-floor',
  'guidance-floor',
  'gpu-median-floor',
  'adoption-floor',
  'datacenter-floor',
  'limits-floor',
  'capability-floor',
  'token-claim-floor',
  'pay-floor',
  'deal-score-floor',
  'revenue-score-floor',
  'supplier-passage-floor',
  'new-issue-floor',
  'off-balance-floor',
  'raise-floor',
])
// 'skipped': the source needs a credential the deploy does not have, so
// nothing was attempted. Kept apart from 'failed' so a missing key is a
// configuration state on the coverage panel, not an outage in the digest.
// 'absent': a DERIVED url 404s. The key is real (it came from a row the store
// holds) and the document is not published: OpenAI prices SKUs whose model
// page it never wrote. An audited url that 404s is breakage, since the audit
// said it was there; a derived one that 404s is a fact about the catalogue.
export const sourceRunStatusEnum = z.enum([
  'ok',
  'unchanged',
  'failed',
  'baseline',
  'skipped',
  'absent',
])
// 'fast': the fifteen-minute tick for status pages and other small pages that change within the hour (layers/core/server/pipeline/scopes.ts).
// 'tripwire': an off-cycle poll of the model catalogs (layers/models/server/pipeline/tripwire.ts).
// 'careers': the sources too big to share the survey's invocation (layers/talent/server/pipeline/scopes.ts › CAREERS_SOURCES).
// 'filings': the registration filings, ~14 MB a prospectus (layers/companies/server/pipeline/scopes.ts › REGISTRATION_PREFIXES).
export const pollScopeEnum = z.enum(['edgar', 'survey', 'fast', 'tripwire', 'careers', 'filings'])
export type PollScope = z.infer<typeof pollScopeEnum>

const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/)

const jsonText = z.string().refine(
  (s) => {
    try {
      JSON.parse(s)
      return true
    } catch {
      return false
    }
  },
  { error: 'must be valid JSON text' },
)

export const SnapshotRow = z.strictObject({
  id: z.string().min(1),
  source_id: z.string().min(1), // key into sources.yaml
  content_hash: sha256Hex,
  raw_key: z.string().min(1), // R2 object key of the stored payload
  http_status: z.int().nullable(),
  bytes: z.int().nonnegative().nullable(),
  ...provenanceFields,
})
export type SnapshotRow = z.infer<typeof SnapshotRow>

export const EntityRow = z.strictObject({
  entity_key: z.string().min(1), // jobKey()/modelKey()/filingKey() output
  entity_type: entityTypeEnum,
  provider: providerEnum,
  snapshot_id: z.string().min(1),
  content_hash: sha256Hex,
  payload: jsonText, // normalized record, serialized
  ...provenanceFields,
})
export type EntityRow = z.infer<typeof EntityRow>

// What the entities TABLE holds: the normalize output plus two columns only
// the store can know. source_id scopes the current set (two Anthropic pages
// legitimately emit the same modelKey with different content, so entity_key
// alone cannot be the primary key); first_seen_at is the fetched_at of the
// fetch that first produced the row and is never rewritten.
export const StoredEntityRow = EntityRow.extend({
  source_id: z.string().min(1),
  first_seen_at: provenanceFields.fetched_at,
})
export type StoredEntityRow = z.infer<typeof StoredEntityRow>

export const ChangeRow = z
  .strictObject({
    id: z.string().min(1),
    entity_key: z.string().min(1),
    entity_type: entityTypeEnum,
    provider: providerEnum,
    change_type: changeTypeEnum,
    before_hash: sha256Hex.nullable(), // null iff added
    after_hash: sha256Hex.nullable(), // null iff removed
    before_json: jsonText.nullable(),
    after_json: jsonText.nullable(),
    detected_at: provenanceFields.fetched_at,
    ...provenanceFields,
  })
  .superRefine((row, ctx) => {
    if (row.change_type === 'added' && row.before_hash !== null) {
      ctx.addIssue({ code: 'custom', message: 'added change must have null before_hash' })
    }
    if (row.change_type === 'removed' && row.after_hash !== null) {
      ctx.addIssue({ code: 'custom', message: 'removed change must have null after_hash' })
    }
    if (row.change_type === 'modified' && (row.before_hash === null || row.after_hash === null)) {
      ctx.addIssue({ code: 'custom', message: 'modified change needs both hashes' })
    }
  })
export type ChangeRow = z.infer<typeof ChangeRow>

export const AlertRow = z.strictObject({
  id: z.string().min(1),
  severity: severityEnum,
  headline: z.string().min(1),
  // Grounding rule (boundary table, explain row): explanation may only cite
  // fields present in the referenced change rows.
  explanation: z.string().min(1),
  change_ids: jsonText, // JSON array of changes.id
  rule: alertRuleEnum,
  created_at: provenanceFields.fetched_at,
  ...provenanceFields,
})
export type AlertRow = z.infer<typeof AlertRow>

// One row per (tick, source). The only table without fetched_at, because a
// failed run fetched nothing and a timestamp claiming otherwise would be the
// exact lie the provenance rule exists to prevent; started_at is the tick's
// clock and source_url still names what was attempted.
export const SourceRunRow = z.strictObject({
  id: z.string().min(1),
  scope: pollScopeEnum,
  source_id: z.string().min(1),
  started_at: provenanceFields.fetched_at,
  status: sourceRunStatusEnum,
  detail: z.string().nullable(),
  snapshot_id: z.string().min(1).nullable(), // null iff no fetch succeeded
  added: z.int().nonnegative(),
  removed: z.int().nonnegative(),
  modified: z.int().nonnegative(),
  source_url: provenanceFields.source_url,
  // JSON: what the parse read besides the source's own bytes (refresh.ts).
  parse_basis: jsonText.nullable().default(null),
})
export type SourceRunRow = z.infer<typeof SourceRunRow>

export const tableSchemas = {
  snapshots: SnapshotRow,
  entities: StoredEntityRow,
  changes: ChangeRow,
  alerts: AlertRow,
  source_runs: SourceRunRow,
} as const

export type TableName = keyof typeof tableSchemas
