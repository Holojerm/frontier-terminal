import type { AlertSeverity, AlertTierFilter } from '../../../core/shared/utils/terminal-tiers'
import type { FieldDiff, LabId, Prov, ProviderId, Stamp } from '../../../core/shared/types/common'

export interface ChangeView extends Prov {
  id: string
  entity_key: string
  entity_type:
    | 'job'
    | 'model'
    | 'filing'
    | 'incident'
    | 'ranking'
    | 'revenue'
    | 'recommendation'
    | 'filer'
    | 'report_deadline'
    | 'disclosure'
    | 'disclosure_timeline'
    | 'document'
    | 'offering'
    | 'statement'
    | 'commitment'
    | 'concentration'
    | 'shares'
    | 'risk_factors'
    | 'equity_sales'
    | 'filed_fact'
    | 'guidance'
    | 'guidance_check'
    | 'gpu_price'
    | 'adoption_series'
    | 'data_center'
    | 'rate_limit'
    | 'capability'
    | 'token_claim'
    | 'pay_band'
    | 'deal_score'
    | 'revenue_score'
    | 'supplier_passage'
    | 'debt_offering'
    | 'off_balance_obligation'
    | 'capital_raise'
  provider: ProviderId
  change_type: 'added' | 'removed' | 'modified'
  detected_at: string
  /** One line naming the entity, built only from fields in the row. */
  summary: string
  /** Scalar fields that differ between before_json and after_json. */
  diff: FieldDiff[]
  /**
   * The labs a provider-'other' row is about, read off its own fields: a parent's or
   * the lab's own issuer's filing (SpaceX is xAI's), an Epoch site's owner and users.
   * Absent on a lab's own row, whose provider is the lab.
   */
  labs?: LabId[]
  /** The listed company's ticker, when the row is a company's (a filing, a supplier passage). */
  company?: string
}

export interface AlertView extends Prov {
  id: string
  severity: AlertSeverity
  headline: string
  explanation: string
  rule:
    | 'agent-judge'
    | 's1-floor'
    | 'periodic-floor'
    | 'late-filing-floor'
    | 'missed-deadline-floor'
    | 'cik-resolved'
    | 'model-floor'
    | 'prospectus-floor'
    | 'hiring-rollup'
    | 'filed-fact-floor'
    | 'guidance-floor'
    | 'gpu-median-floor'
    | 'adoption-floor'
    | 'datacenter-floor'
    | 'limits-floor'
    | 'capability-floor'
    | 'token-claim-floor'
    | 'pay-floor'
    | 'deal-score-floor'
    | 'revenue-score-floor'
    | 'supplier-passage-floor'
    | 'new-issue-floor'
    | 'off-balance-floor'
    | 'raise-floor'
  created_at: string
  change_ids: string[]
  /** The cited rows, resolved; ids that resolve to nothing are listed in `missing`. */
  changes: ChangeView[]
  missing_change_ids: string[]
}

export interface AlertsData extends Stamp {
  /** Which tier(s) `rows` and `total` cover. */
  tier: AlertTierFilter
  rows: AlertView[]
  /** Every alert matching the tier and filters, not just this page. */
  total: number
  /** Pass as `cursor` for the next, older page; null when this page reaches the oldest match. */
  next_cursor: string | null
}

/** A cited change on its permalink: every scalar field, before and after. */
export interface ChangeDetailView extends ChangeView {
  /** Every field of before_json ∪ after_json, sorted; unchanged ones included. */
  fields: FieldDiff[]
}

export interface AlertDetail extends Omit<AlertView, 'changes'> {
  changes: ChangeDetailView[]
}

export interface AlertDetailData extends Stamp {
  alert: AlertDetail
}
