// A fund's Form N-PORT, as EDGAR serves it (primary_doc.xml): the holdings report every
// registered fund files for each month, made public for the last month of each quarter. Each
// holding states the issuer's name, the security's title and CUSIP, the amount held (principal,
// for a bond), its fair value in US dollars and, for a debt security, its coupon and maturity.
// A bond no issuer files (a campus vehicle's 144A notes) is visible here, in its holders'
// reports, with the price the fund marked it at.
//
// Pure: XML in, the holdings whose CUSIP starts with one of the given issuer prefixes out. A
// report runs to tens of megabytes for a large fund, so the parser finds each CUSIP by
// position and reads only the holding around it. A report with no period date throws.

export interface NportHolding {
  name: string
  title: string
  cusip: string
  /** The amount held: principal for a bond (units PA), shares or contracts otherwise. */
  balance: number
  /** PA (principal amount), NS (shares), NC (contracts) or OU (other). */
  units: string
  currency: string
  value_usd: number
  /** Percent of principal: the fund's fair value over the principal held. Null unless units PA. */
  price: number | null
  coupon: number | null
  maturity: string | null
  /** DBT (debt), LON (loan) and so on, as the report states it. */
  asset_cat: string | null
  /** 1, 2 or 3: how the fund valued it (3, by its own model). */
  fair_value_level: number | null
}

export interface NportReport {
  /** The last day of the month the report covers. */
  period: string
  /** The fund (series) whose report it is. */
  series: string | null
  holdings: NportHolding[]
}

const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)
  return m ? unescape(m[1]!.trim()) : null
}

const unescape = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

const num = (s: string | null): number | null => {
  if (s === null || s === '' || s === 'N/A') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Rounded to four places: a fund states value to the cent and principal to the dollar. */
const round4 = (n: number) => Math.round(n * 10_000) / 10_000

function holdingAt(block: string): NportHolding | null {
  const cusip = tag(block, 'cusip')
  const balance = num(tag(block, 'balance'))
  const value = num(tag(block, 'valUSD'))
  if (!cusip || balance === null || value === null) return null
  const units = tag(block, 'units') ?? ''
  const level = num(tag(block, 'fairValLevel'))
  return {
    name: tag(block, 'name') ?? '',
    title: tag(block, 'title') ?? '',
    cusip,
    balance,
    units,
    currency: tag(block, 'curCd') ?? 'USD',
    value_usd: value,
    price: units === 'PA' && balance > 0 ? round4((value / balance) * 100) : null,
    coupon: num(tag(block, 'annualizedRt')),
    maturity: tag(block, 'maturityDt'),
    asset_cat: tag(block, 'assetCat'),
    fair_value_level: level,
  }
}

/** The holdings of one report whose CUSIP starts with any of `prefixes` (six-character issuer numbers). */
export function parseNport(xml: string, prefixes: readonly string[]): NportReport {
  const period = tag(xml.slice(0, 20_000), 'repPdDate')
  if (!period || !/^\d{4}-\d{2}-\d{2}$/.test(period)) throw new Error('N-PORT: no report period')
  const series = tag(xml.slice(0, 20_000), 'seriesName')
  const holdings: NportHolding[] = []
  const seen = new Set<number>()
  for (const prefix of prefixes) {
    const needle = `<cusip>${prefix.toUpperCase()}`
    let at = xml.indexOf(needle)
    while (at !== -1) {
      const start = xml.lastIndexOf('<invstOrSec>', at)
      const end = xml.indexOf('</invstOrSec>', at)
      if (start !== -1 && end !== -1 && !seen.has(start)) {
        seen.add(start)
        const h = holdingAt(xml.slice(start, end))
        if (h) holdings.push(h)
      }
      at = xml.indexOf(needle, at + needle.length)
    }
  }
  return { period, series, holdings }
}
