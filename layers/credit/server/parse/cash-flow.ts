// The financing section of a periodic report's cash-flow statement, read from the statement
// SEC renders for every XBRL filing: FilingSummary.xml names each report a filing holds, and
// the cash-flow statement's R page (R6.htm, R8.htm…) lists its lines in order, each with its
// label and its element (the us-gaap tag, or the company's own extension tag), and a column
// per period. That is the statement as filed, line by line, so its financing inflows are what
// the company says it borrowed and sold in the period, whatever tag it chose: Hut 8's 2026
// notes are on an extension tag that SEC's company-facts API leaves out, and Oracle and Hut 8
// label their at-the-market sales on the line itself.
//
// Only the first financing section is read: Digital Realty's page repeats the statement for
// its operating partnership. Figures are as filed, year to date, never differenced.

import { pageText } from '../../../core/server/utils/quote-match'

/** debt: notes, convertibles, loans and credit lines; short-term: commercial paper and
 * short-term debt; equity: shares, preferred and warrants sold; partners: outside investors
 * putting cash into the company's subsidiaries. */
export const FINANCING_BUCKETS = ['debt', 'short-term', 'equity', 'partners'] as const
export type FinancingBucket = (typeof FINANCING_BUCKETS)[number]

/** The cash-flow statement's R page in a FilingSummary.xml, or null when it lists none. */
export function cashFlowReport(summary: string): string | null {
  for (const m of summary.matchAll(/<Report\b[^>]*>([\s\S]*?)<\/Report>/g)) {
    const body = m[1]!
    const field = (tag: string) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(body)?.[1] ?? ''
    const name = field('ShortName')
    if (
      field('MenuCategory') === 'Statements' &&
      /cash\s*flows?/i.test(name) &&
      !/parenthetical|supplement/i.test(name)
    )
      return field('HtmlFileName') || null
  }
  return null
}

export interface CashFlowColumn {
  /** The span's length as the header states it: 3, 6, 9 or 12. */
  months: number
  /** ISO date the span ends. */
  end: string
}

export interface CashFlowLine {
  /** `us-gaap:ProceedsFromIssuanceOfLongTermDebt`, `hut:ProceedsFromLoansAndNotesPayables` */
  element: string
  label: string
  /** One per column; null where the cell is empty. US dollars. */
  values: (number | null)[]
}

export interface CashFlowStatement {
  title: string
  columns: CashFlowColumn[]
  /** The financing section's lines, in order, the total excluded. */
  financing: CashFlowLine[]
}

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}

/** "Sep. 30, 2026" → "2026-09-30". */
function isoDate(text: string): string | null {
  const m = /\b([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})\b/.exec(text)
  const month = m ? MONTHS[m[1]!.toLowerCase()] : undefined
  if (!m || !month) return null
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[2]!.padStart(2, '0')}`
}

const cellText = (html: string) =>
  pageText(html)
    .replace(/[\s\u00a0\u200b]+/g, ' ')
    .trim()

/** "$ in Millions" → 1e6; the first scale the title names, which the money figures use. */
function scaleOf(title: string): number {
  const m = /\$\s+in\s+(Thousands|Millions|Billions)/i.exec(title)
  if (!m) return 1
  return { thousands: 1e3, millions: 1e6, billions: 1e9 }[m[1]!.toLowerCase() as 'thousands']
}

/** "(1,234.5)" → -1234.5; '' → null. */
function cellValue(text: string, scale: number): number | null {
  const t = text.replace(/[\s$,]/g, '')
  if (!t || /^[-—–]$/.test(t)) return null
  const negative = /^\(.*\)$/.test(t)
  const v = Number(t.replace(/[()]/g, ''))
  if (!Number.isFinite(v)) return null
  return Math.round((negative ? -v : v) * scale * 100) / 100
}

/** The columns from the header rows: a span row ("9 Months Ended", colspan) over a date row. */
function columnsOf(head: string[][]): CashFlowColumn[] {
  // head[r] is the row's cells as [colspan, text]; the first cell of the first row is the title.
  const spans: number[] = []
  const dates: string[] = []
  head.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (r === 0 && c === 0) return
      const [span, text] = cell.split('\u0000') as [string, string]
      const months = /(\d+)\s+Months?\s+Ended/i.exec(text)?.[1]
      const date = isoDate(text)
      if (months) for (let i = 0; i < Number(span); i++) spans.push(Number(months))
      if (date) dates.push(date)
    })
  })
  return dates.map((end, i) => ({ months: spans[i] ?? spans.at(-1) ?? 12, end }))
}

/** The financing section of a cash-flow statement's R page. */
export function parseCashFlow(html: string): CashFlowStatement {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]!)
  const head: string[][] = []
  const body: string[] = []
  for (const row of rows) {
    if (/<th\b/i.test(row) && !/<td\b/i.test(row))
      head.push(
        [...row.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)].map(
          (c) => `${/colspan="(\d+)"/i.exec(c[1]!)?.[1] ?? '1'}\u0000${cellText(c[2]!)}`,
        ),
      )
    else body.push(row)
  }
  if (head.length === 0) throw new Error('no header row on the cash-flow page')
  const title = head[0]![0]!.split('\u0000')[1]!
  const scale = scaleOf(title)
  const columns = columnsOf(head)
  if (columns.length === 0) throw new Error(`no period columns in “${title}”`)

  const financing: CashFlowLine[] = []
  let inside = false
  for (const row of body) {
    const element = /defref_([A-Za-z][\w-]*?)_([\w-]+)['"]/.exec(row)
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => cellText(c[1]!))
    const label = cells[0] ?? ''
    const name = element ? `${element[1]}:${element[2]}` : ''
    if (/NetCashProvidedByUsedInFinancingActivities$/.test(name) && !/Abstract$/.test(name)) {
      if (inside) break
      continue
    }
    if (
      /FinancingActivities.*Abstract$/.test(name) ||
      /^(?:cash flows? )?(?:from |provided by |used in )*financing activities:?$/i.test(label)
    ) {
      inside = true
      continue
    }
    if (!inside || !element) continue
    const values = cells.slice(1, 1 + columns.length).map((t) => cellValue(t, scale))
    if (values.every((v) => v === null)) continue
    financing.push({ element: name, label, values })
  }
  return { title, columns, financing }
}

/** What a financing line is, or null when it is not money raised. */
export interface LineClass {
  bucket: FinancingBucket
  /** The label says the shares were sold at the market. */
  atm: boolean
}

/**
 * Standard tags by bucket; null for a standard financing inflow that is not a raise (what
 * employees pay in, options and warrants exercised, the catch-all). A standard tag not
 * listed counts only when it starts with Proceeds and its label says what it is.
 */
const STANDARD: Readonly<Record<string, FinancingBucket | null>> = {
  ProceedsFromIssuanceOfDebt: 'debt',
  ProceedsFromDebtNetOfIssuanceCosts: 'debt',
  ProceedsFromIssuanceOfLongTermDebt: 'debt',
  ProceedsFromDebtMaturingInMoreThanThreeMonths: 'debt',
  ProceedsFromIssuanceOfLongTermDebtAndCapitalSecuritiesNet: 'debt',
  ProceedsFromIssuanceOfSeniorLongTermDebt: 'debt',
  ProceedsFromIssuanceOfUnsecuredDebt: 'debt',
  ProceedsFromIssuanceOfSecuredDebt: 'debt',
  ProceedsFromIssuanceOfSubordinatedLongTermDebt: 'debt',
  ProceedsFromIssuanceOfMediumTermNotes: 'debt',
  ProceedsFromIssuanceOfOtherLongTermDebt: 'debt',
  ProceedsFromConvertibleDebt: 'debt',
  ProceedsFromNotesPayable: 'debt',
  ProceedsFromSecuredNotesPayable: 'debt',
  ProceedsFromRelatedPartyDebt: 'debt',
  ProceedsFromBankDebt: 'debt',
  ProceedsFromConstructionLoansPayable: 'debt',
  ProceedsFromLinesOfCredit: 'debt',
  ProceedsFromLongTermLinesOfCredit: 'debt',
  ProceedsFromBorrowingsClassifiedAsFinancingActivities: 'debt',
  ProceedsFromNoncurrentBorrowings: 'debt',
  ProceedsFromIssueOfBondsNotesAndDebentures: 'debt',
  ProceedsFromShortTermDebt: 'short-term',
  ProceedsFromIssuanceOfCommercialPaper: 'short-term',
  ProceedsFromRepaymentsOfCommercialPaper: 'short-term',
  ProceedsFromRepaymentsOfShortTermDebt: 'short-term',
  ProceedsFromRepaymentsOfShortTermDebtMaturingInThreeMonthsOrLess: 'short-term',
  ProceedsFromCurrentBorrowings: 'short-term',
  ProceedsFromIssuanceOrSaleOfEquity: 'equity',
  ProceedsFromIssuanceOfCommonStock: 'equity',
  ProceedsFromIssuanceInitialPublicOffering: 'equity',
  ProceedsFromIssuanceOfPrivatePlacement: 'equity',
  ProceedsFromIssuanceOfPreferredStockAndPreferenceStock: 'equity',
  ProceedsFromIssuanceOfConvertiblePreferredStock: 'equity',
  ProceedsFromIssuanceOfRedeemablePreferredStock: 'equity',
  ProceedsFromIssuanceOfWarrants: 'equity',
  ProceedsFromOtherEquity: 'equity',
  ProceedsFromSaleOfTreasuryStock: 'equity',
  ProceedsFromIssuingShares: 'equity',
  ProceedsFromIssuingOtherEquityInstruments: 'equity',
  ProceedsFromMinorityShareholders: 'partners',
  ProceedsFromChangesInOwnershipInterestsInSubsidiariesThatDoNotResultInLossOfControl: 'partners',
  ProceedsFromStockOptionsExercised: null,
  ProceedsFromStockPlans: null,
  ProceedsFromIssuanceOfSharesUnderIncentiveAndShareBasedCompensationPlans: null,
  ProceedsFromIssuanceOfSharesUnderIncentiveAndShareBasedCompensationPlansIncludingStockOptions:
    null,
  ProceedsFromWarrantExercises: null,
  ProceedsFromPaymentsForOtherFinancingActivities: null,
  ProceedsFromContributionsFromParent: null,
  ProceedsFromContributionsFromAffiliates: null,
  ProceedsFromDerivativeInstrumentFinancingActivities: null,
  ProceedsFromRepaymentOfLoansToPurchaseCommonStock: null,
}

// A label that says the line isn't a raise, whatever its tag: what employees pay in,
// options and warrants exercised, deposits, the catch-all, hedges.
const NOT_A_RAISE =
  /\b(?:employee|stock plans?|equity (?:plans?|awards|programs)|incentive|exercis\w*|options?|vesting|deposits?|other financing|capped calls?|derivatives?|hedg\w*|premium|contingent|earn-?out|general partner|loan funded|(?:stock|share)-based)\b/i

// "Common stock issued" with nothing else: the large filers' line for what employee plans
// paid in (Microsoft's 10-K, about $2 billion a year). A sale to investors says proceeds,
// offering or placement.
const BARE_ISSUED = /^common stock issued$/i

/** An extension tag's bucket, from its label and name together. */
function extensionBucket(text: string): FinancingBucket | null {
  if (/noncontrolling|non-controlling|minority|consolidated entit|joint venture/i.test(text))
    return 'partners'
  if (/commercial paper|short[- ]term/i.test(text) && !/long[- ]term/i.test(text))
    return 'short-term'
  if (/\bpreferred\b/i.test(text)) return 'equity'
  if (/\b(?:debt|notes?|loans?|borrowings?|credit|facilit\w*|bonds?|debentures?)\b/i.test(text))
    return 'debt'
  if (
    /\b(?:stock|shares?|equity|offerings?|warrants?|at[- ]the[- ]market|ATM|private placements?|units|SAFE)\b/i.test(
      text,
    )
  )
    return 'equity'
  return null
}

/**
 * A financing line's bucket, or null when it is not a raise. Only inflows count: a tag that
 * starts with Proceeds (or a company's own tag for proceeds, borrowings or an issuance whose
 * label says so); payments, repayments and issuance costs are left out, so a figure is the
 * line as filed, gross or net as the company states it. A standard tag decides its bucket by
 * itself, a company's own tag by its label and name; a label that says employees, options or
 * the catch-all overrides either. A net line (commercial paper, net) keeps its sign.
 */
export function classifyLine(element: string, label: string): LineClass | null {
  const colon = element.indexOf(':')
  const prefix = element.slice(0, colon)
  const local = element.slice(colon + 1)
  if (NOT_A_RAISE.test(label) || BARE_ISSUED.test(label.trim())) return null
  const atm =
    /at[- ]the[- ]market|\bATM\b/i.test(label) && !/\bnon[- ]at[- ]the[- ]market/i.test(label)
  const standard = prefix === 'us-gaap' || prefix === 'ifrs-full'
  if (standard && local in STANDARD) {
    const bucket = STANDARD[local]!
    return bucket ? { bucket, atm: bucket === 'equity' && atm } : null
  }
  const inflowTag =
    /^(?:Net)?Proceeds|^(?:SaleOfStock|IssuanceOf|Borrowings|Drawdowns?)(?!.*(?:Costs?|Payments?)$)/.test(
      local,
    )
  const inflowLabel = /^(?:net )?(?:proceeds|borrowings?|draws?|drawdowns?|issuances?)\b/i.test(
    label,
  )
  if (!inflowTag || (!standard && !inflowLabel && !/^(?:Net)?Proceeds/.test(local))) return null
  if (
    /\b(?:costs?|fees?) paid\b|\bpayments? of\b|\brepayments? of\b/i.test(label) &&
    !/proceeds/i.test(label)
  )
    return null
  const text = `${label} ${local.replace(/([a-z])([A-Z])/g, '$1 $2')}`
  const bucket = extensionBucket(text)
  return bucket ? { bucket, atm: bucket === 'equity' && atm } : null
}
