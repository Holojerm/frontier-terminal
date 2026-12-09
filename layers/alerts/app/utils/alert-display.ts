// How an alert reads: the badge for each change type and the one-line text behind each
// rule's caveat. The severity badge is core's (layers/core/app/utils/severity-badge.ts).
// DESIGN.md › Never convey state by color alone: every badge pairs its color with an icon
// and a word.

export const CHANGE_BADGE = {
  added: { color: 'success', icon: 'i-lucide-plus' },
  removed: { color: 'neutral', icon: 'i-lucide-minus' },
  modified: { color: 'warning', icon: 'i-lucide-pencil' },
} as const satisfies Record<ChangeView['change_type'], { color: string; icon: string }>

export const RULE_TEXT: Record<AlertView['rule'], string> = {
  's1-floor': 'Set by a fixed rule. Every new S-1/424B4 from a company we track is an alert.',
  'cik-resolved':
    'Set by a fixed rule. When a registration filing’s company name matches a lab we haven’t found on EDGAR yet, we link the two and raise an alert.',
  'periodic-floor': 'Set by a fixed rule. Every new 10-Q/10-K from a company we track is an alert.',
  'missed-deadline-floor':
    'Set by a fixed rule. A tracked company that passes its 10-Q, 10-K or 20-F deadline with nothing on EDGAR is a critical alert. A report first seen late is an alert too. The deadline follows the SEC’s filing periods for its filer category, moved past weekends and federal holidays.',
  'late-filing-floor':
    'Set by a fixed rule. A tracked company’s notice that its 10-Q, 10-K or 20-F will be late is a critical alert. The notice is Form 12b-25, filed as NT 10-Q, NT 10-K or NT 20-F.',
  'model-floor':
    'Set by a fixed rule. A model no vendor catalog has listed before is always an alert.',
  'prospectus-floor':
    'Set by a fixed rule. A lab’s new registration filing is an alert, with what the filing itself states (revenue, the period it covers, and the price range on its cover).',
  'hiring-rollup':
    'Set by a fixed rule. One hiring summary per lab per week. It’s notable only when the week’s moves pass our hiring threshold.',
  'filed-fact-floor':
    'Set by a fixed rule. A 10-Q/10-K that moves a hyperscaler’s capex or backlog, or a figure it files about a lab (a stake, a commitment, revenue), is an alert. It’s critical the first time a filer reports the line, or when a commitment or stake moves 25% or more.',
  'guidance-floor':
    'Set by a fixed rule. A capex figure in a hyperscaler’s earnings release is an alert, quoting the release, and critical when the range moves. Each 10-Q and 10-K is checked against the newest figure.',
  'gpu-median-floor':
    'Set by a fixed rule. A move of 5% or more in seven days in the H100 or B200 rental median is an alert. It counts only providers and configurations priced on both days.',
  'adoption-floor':
    'Set by a fixed rule. A package-download or coding-agent week or a Ramp vendor’s month is an alert when it moves 25% or more (2 points for Ramp). It must also be at least three times the usual move. Only complete periods count, never one counted after the fact.',
  'datacenter-floor':
    'Set by a fixed rule. A new Epoch AI data center of 100 MW or more, or a site whose current power moves 25% and 50 MW or more between two snapshots, is an alert.',
  'limits-floor':
    'Set by a fixed rule. A published API rate limit that moves 10% or more, or goes to or from no limit, is an alert, one per model. New and retired models and tiers don’t count.',
  'token-claim-floor':
    'Set by a fixed rule. A token volume a company states in its own words, on its earnings call or its own site, is an alert, set beside its previous figure over the same period. Customer counts and tokens per GPU don’t count.',
  'capability-floor':
    'Set by a fixed rule. A model new to Epoch AI’s Capabilities Index that scores above every other closed-weight, or every other open-weight, model in the same file is an alert. Refits of models already listed, renames and late additions don’t count.',
  'pay-floor':
    'Set by a fixed rule. A lab’s posted-pay median for all roles, research or software engineering that holds a move of 5% or more over a week is an alert. A median that flips back and forth doesn’t count.',
  'deal-score-floor':
    'Set by a fixed rule. A new filing that scores press reports of a deal’s size is an alert, one per filed figure, whether the reports matched or missed. Only reports on file before the filing count.',
  'revenue-score-floor':
    'Set by a fixed rule. A lab’s own new filing that scores press reports of its revenue is an alert, one per filing, whether the reports matched or missed. Only reports on file before the filing count.',
  'supplier-passage-floor':
    'Set by a fixed rule. A supplier’s SEC filing that states a new tie to a lab or cloud, or a new figure for one, is an alert. A model finds the passage. We check it word for word. A figure for a tracked lab or cloud makes it notable.',
  'new-issue-floor':
    'Set by a fixed rule. A tracked company’s new term sheet is an alert when its 5- or 10-year spread is 50 basis points or more wider than its last deal’s, net of the market. So is a moved rating. It’s critical at 100 basis points, or below investment grade.',
  'off-balance-floor':
    'Set by a fixed rule. A tracked company’s new 10-Q, 10-K or 20-F is an alert when an off-balance-sheet obligation is $10 billion or more and half again larger than before. That covers leases not yet started, guarantees, backstops and unconsolidated entities. It’s critical at $50 billion and double.',
  'raise-floor':
    'Set by a fixed rule. A tracked company’s new raise other than straight notes is an alert. That covers convertible notes, preferred, shares sold publicly or privately, an at-the-market program, or a loan signed. It’s critical when it is the company’s first raise of that kind since 2024.',
  'agent-judge': 'Judged by a model. It can cite only fields from the changes it links to.',
}

export const TIER_TEXT = {
  alert:
    'Alerts (notable or critical) cover price moves, new SKUs, department-level hiring shifts, physical-infrastructure hiring moves, filings, and new revenue figures.',
  info: 'Minor changes (severity info) are low-stakes moves, like a role added or closed, a title reworded, or a location changed.',
} as const
