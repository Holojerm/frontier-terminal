// The revenue axis regrouped by filing, derived from the cached /api/revenue
// payload so a filing page and the revenue panel can't disagree, and the sitemap
// lists exactly the filings a page exists for.

import { NOT_LOADED, absent, type Gap } from '../../../core/shared/utils/empty-states'

export interface FilingPeriod extends RevenuePeriod {
  /** The later filing whose value for the same period the revenue panel shows instead; null when this one is shown. */
  restated_by: { accession_no: string; form: string; filed: string } | null
}

export interface RevenueFiling {
  accession_no: string
  form: string
  filed: string
  filing_url: string
  provider: LabId
  display: string
  filer: RevenueFilerView
  /** Newest end first, longest span first within one end date. */
  periods: FilingPeriod[]
  /** The revenue feed's sources, as the panel cites them. */
  sources: SourceRef[]
}

/** EDGAR accession numbers: ten-digit filer id, two-digit year, six-digit sequence. */
export const ACCESSION_RE = /^\d{10}-\d{2}-\d{6}$/

export const filingPath = (accession_no: string) => `/filings/${accession_no}`

const byEndThenSpan = (a: RevenuePeriod, b: RevenuePeriod) =>
  b.end.localeCompare(a.end) || b.days - a.days

/** Newest filing first. */
export function revenueFilings(data: RevenueData): RevenueFiling[] {
  const out = new Map<string, RevenueFiling>()
  for (const p of data.providers) {
    if (!p.filer) continue
    const shownFor = new Map(p.periods.map((r) => [`${r.start}\n${r.end}`, r]))
    const rows: FilingPeriod[] = [
      ...p.periods.map((r) => ({ ...r, restated_by: null })),
      ...p.superseded.map((r) => {
        const shown = shownFor.get(`${r.start}\n${r.end}`)
        return {
          ...r,
          restated_by: shown
            ? { accession_no: shown.accession_no, form: shown.form, filed: shown.filed }
            : null,
        }
      }),
    ]
    for (const r of rows) {
      let filing = out.get(r.accession_no)
      if (!filing) {
        filing = {
          accession_no: r.accession_no,
          form: r.form,
          filed: r.filed,
          filing_url: r.filing_url,
          provider: p.provider,
          display: p.display,
          filer: p.filer,
          periods: [],
          sources: p.sources,
        }
        out.set(r.accession_no, filing)
      }
      filing.periods.push(r)
    }
  }
  const filings = [...out.values()]
  for (const f of filings) f.periods.sort(byEndThenSpan)
  return filings.sort(
    (a, b) => b.filed.localeCompare(a.filed) || b.accession_no.localeCompare(a.accession_no),
  )
}

/**
 * A period as an analyst names it: FY2025, H1 2026, Q3 2026, 9M 2026. Named from
 * the dates, never the fact's fy/fp, which describe the filing (a 10-Q's prior-year
 * comparative carries the current fiscal period). An off-quarter span is named by
 * its length and end month.
 */
export function periodName(p: Pick<RevenuePeriod, 'end' | 'days'>): string {
  const year = p.end.slice(0, 4)
  const month = Number(p.end.slice(5, 7))
  const to = monthYear(p.end)
  if (p.days >= 350) return month === 12 ? `FY${year}` : `12 months to ${to}`
  if (p.days >= 260) return month === 9 ? `9M ${year}` : `9 months to ${to}`
  if (p.days >= 170) {
    if (month === 6) return `H1 ${year}`
    if (month === 12) return `H2 ${year}`
    return `6 months to ${to}`
  }
  if (p.days >= 80) return month % 3 === 0 ? `Q${month / 3} ${year}` : `3 months to ${to}`
  return `${p.days} days to ${dayStamp(p.end)}`
}

/**
 * The periods a filing's title names: every period ending on its newest end date,
 * plus the newest full year when absent (an S-1's audited year beside its interim
 * half). Comparatives are left to the table.
 */
export function headlinePeriods(periods: readonly RevenuePeriod[]): RevenuePeriod[] {
  const newestEnd = periods.reduce((m, p) => (p.end > m ? p.end : m), '')
  const current = periods.filter((p) => p.end === newestEnd)
  const year = periods
    .filter((p) => p.days >= 350)
    .sort((a, b) => b.end.localeCompare(a.end))
    .at(0)
  const picked = year && !current.includes(year) ? [year, ...current] : current
  return [...picked].sort((a, b) => a.end.localeCompare(b.end) || a.days - b.days)
}

/** Common names for parent filers whose legal name is not what an analyst types. */
const FILER_NAME: Record<string, string> = { SPCX: 'SpaceX', GOOGL: 'Alphabet' }

/** "Alphabet Inc." → "Alphabet", "Anthropic, PBC" → "Anthropic". */
export function filerName(filer: Pick<RevenueFilerView, 'ticker' | 'entity_name'>): string | null {
  if (filer.ticker && FILER_NAME[filer.ticker]) return FILER_NAME[filer.ticker]!
  return filer.entity_name?.replace(/,?\s+(Inc|Corp|Corporation|PBC|LLC|Ltd|Co)\.?$/i, '') ?? null
}

/**
 * Why a lab has no SEC revenue figure (DESIGN.md › Empty states and gaps), for every page
 * that prints one: None filed when no SEC filing reports it; Not readable when a filing
 * does and we haven't read the figure from it yet, or the payload didn't load (`p` null:
 * /api/revenue carries a row for every lab). Null when the lab has a figure.
 */
export function revenueGap(
  p:
    | {
        display?: string
        disclosure: string
        filer: Pick<RevenueFilerView, 'relation'> | null
        periods: readonly unknown[]
      }
    | null
    | undefined,
): Gap | null {
  if (!p) return absent('notReadable', NOT_LOADED)
  if (p.periods.length > 0) return null
  const name = p.display ? `Why ${p.display} has no SEC revenue` : undefined
  if (p.disclosure === 'none')
    return absent(
      'noneFiled',
      'No SEC filing reports this lab’s revenue, and we don’t use run-rates from press reports.',
      name,
    )
  return p.filer?.relation === 'issuer'
    ? absent(
        'notReadable',
        'S-1 filed. We read its revenue from the statement of operations on our next check. XBRL (the SEC’s tagged financial data) follows with the first 10-Q.',
        name,
      )
    : absent(
        'notReadable',
        'We know the filer but haven’t read its XBRL revenue yet. It shows up after our next EDGAR check.',
        name,
      )
}

/**
 * Whose revenue a lab's figure is, for a title: the lab itself, or the parent or segment
 * that filed it ("SpaceX, xAI’s parent", "Google Cloud (Alphabet segment)"). `short` is
 * the owner alone, for a figure's own line ("SpaceX", "Google Cloud").
 */
export function revenueOwner(p: {
  display: string
  disclosure: string
  filer: Pick<RevenueFilerView, 'ticker' | 'entity_name' | 'segment_label'> | null
}): { title: string; short: string | null } {
  if (p.disclosure !== 'parent' || !p.filer) return { title: p.display, short: null }
  const parent = filerName(p.filer) ?? 'Parent'
  return p.filer.segment_label
    ? { title: `${p.filer.segment_label} (${parent} segment)`, short: p.filer.segment_label }
    : { title: `${parent}, ${p.display}’s parent`, short: parent }
}

/**
 * The query an analyst types for this filing: whose revenue, which form, which
 * periods. "Anthropic S-1 revenue: FY2025 and H1 2026"; a parent's filing says
 * it is the parent's, because the lab's name alone would claim the number.
 */
export function filingTitle(f: RevenueFiling): string {
  const names = headlinePeriods(f.periods).map(periodName)
  const when = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  const filer = filerName(f.filer) ?? f.display
  const subject =
    f.filer.relation === 'issuer'
      ? `${f.display} ${f.form} revenue`
      : f.filer.segment_label
        ? `${f.filer.segment_label} revenue, ${filer} ${f.form}`
        : `${filer} ${f.form} revenue (${f.display} parent)`
  return when ? `${subject}: ${when}` : subject
}
