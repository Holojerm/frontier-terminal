// Day arithmetic every domain does, in UTC: shared/, so pages, the pipeline and bun scripts agree.

export const DAY_MS = 86_400_000

/** The UTC calendar day of an instant, YYYY-MM-DD. */
export const utcDay = (at: number | Date): string => new Date(at).toISOString().slice(0, 10)

export const MONTH_NAMES: readonly string[] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** Jan … Dec. */
export const MONTH_ABBRS: readonly string[] = MONTH_NAMES.map((name) => name.slice(0, 3))

/** 0–11 for a month's name or its first three letters, any case; -1 for anything else. */
export function monthIndex(name: string): number {
  const abbr = name.slice(0, 3).toLowerCase()
  return MONTH_ABBRS.findIndex((m) => m.toLowerCase() === abbr)
}

/** '01'–'12' for a full month name exactly as printed ('September'); null for anything else. */
export function monthNumber(name: string): string | null {
  const i = MONTH_NAMES.indexOf(name)
  return i === -1 ? null : String(i + 1).padStart(2, '0')
}
