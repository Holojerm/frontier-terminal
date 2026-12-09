// A Form D notice, as EDGAR serves it (primary_doc.xml): what a company that sold securities
// without registering them under Regulation D or section 4(a)(2) must file within 15 days of
// the first sale. Private companies with no other SEC filing (Crusoe, Lambda) file it for each
// round. The notice states the offering's size (or that it is indefinite), the amount sold so
// far, how many investors bought, which securities were sold and the date of the first sale;
// a D/A restates an earlier notice, named by its accession number. Amounts are US dollars.
// Pure: XML in, a notice out. A notice missing its offering amounts throws.

export interface FormDNotice {
  issuer: string
  /** D or D/A */
  form: string
  /** The notice a D/A amends; null for a new notice. */
  previous_accession: string | null
  first_sale: string | null
  more_than_one_year: boolean | null
  /** equity, debt, option, security-to-be-acquired, pooled-fund, other: as the notice ticks them. */
  securities: string[]
  /** The exemptions claimed: 06b (Rule 506(b)), 06c, 04a5 and so on. */
  exemptions: string[]
  /** null when the notice says the offering is of indefinite size. */
  total_offering: number | null
  amount_sold: number
  remaining: number | null
  investors: number | null
  clarification: string | null
}

const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)
  return m ? m[1]!.trim() : null
}

const unescape = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

const amount = (v: string | null): number | null => {
  if (v === null || !/^\d+(?:\.\d+)?$/.test(v)) return null
  return Number(v)
}

const SECURITY_TYPES: readonly [string, string][] = [
  ['isEquityType', 'equity'],
  ['isDebtType', 'debt'],
  ['isOptionToAcquireType', 'option'],
  ['isSecurityToBeAcquiredType', 'security-to-be-acquired'],
  ['isPooledInvestmentFundType', 'pooled-fund'],
  ['isTenantInCommonType', 'tenant-in-common'],
  ['isMineralPropertyType', 'mineral-property'],
  ['isOtherType', 'other'],
]

export function parseFormD(xml: string): FormDNotice {
  const form = tag(xml, 'submissionType')
  if (form !== 'D' && form !== 'D/A') throw new Error(`not a Form D: submissionType ${form}`)
  const issuer = tag(tag(xml, 'primaryIssuer') ?? '', 'entityName')
  if (!issuer) throw new Error('Form D names no issuer')
  const offering = tag(xml, 'offeringData')
  if (!offering) throw new Error('Form D has no offeringData')
  const sales = tag(offering, 'offeringSalesAmounts')
  if (!sales) throw new Error('Form D has no offeringSalesAmounts')
  const total = tag(sales, 'totalOfferingAmount')
  const sold = amount(tag(sales, 'totalAmountSold'))
  if (sold === null) throw new Error('Form D states no total amount sold')
  const filing = tag(offering, 'typeOfFiling') ?? ''
  const types = tag(offering, 'typesOfSecuritiesOffered') ?? ''
  const exemptions = [
    ...(tag(offering, 'federalExemptionsExclusions') ?? '').matchAll(/<item>([^<]+)<\/item>/g),
  ].map((m) => m[1]!.trim())
  const once = tag(tag(offering, 'durationOfOffering') ?? '', 'moreThanOneYear')
  const investors = tag(tag(offering, 'investors') ?? '', 'totalNumberAlreadyInvested')
  const clarification = tag(sales, 'clarificationOfResponse')
  const firstSale = tag(tag(filing, 'dateOfFirstSale') ?? '', 'value')
  return {
    issuer: unescape(issuer),
    form,
    previous_accession: tag(filing, 'previousAccessionNumber'),
    first_sale: firstSale && /^\d{4}-\d{2}-\d{2}$/.test(firstSale) ? firstSale : null,
    more_than_one_year: once === null ? null : once === 'true',
    securities: SECURITY_TYPES.filter(([t]) => tag(types, t) === 'true').map(([, name]) => name),
    exemptions,
    total_offering: /indefinite/i.test(total ?? '') ? null : amount(total),
    amount_sold: sold,
    remaining: amount(tag(sales, 'totalRemaining')),
    investors: investors && /^\d+$/.test(investors) ? Number(investors) : null,
    clarification: clarification ? unescape(clarification) : null,
  }
}
