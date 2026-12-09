// How a stored value READS. Every timestamp is ISO 8601 with a timezone and
// every price is the vendor's number; nothing here reformats data at rest,
// it only decides the reading form and keeps the exact value one hover away.
//
// One date form for the whole site: 'Dec 7, 2026' for a date and
// 'Dec 7, 2026, 9:54 PM ET' for a time, always with the year, so a cached
// page, a permalink and a printed tear sheet read the same next year. ISO is
// for exports, the API and MCP, or a reader who picks it in the settings.
// A chart's axis ticks are the one short form (`dayLabel`, `monthTick`).
//
// SSR note: a relative label needs a clock, and the server's clock is not
// the reader's. Components pass `now = null` on the server and set it after
// mount (layers/core/app/composables/useClock.ts), so first paint is the absolute form and
// a hydration mismatch on a provenance stamp cannot happen.
//
// The reader's zone is the same story. Page HTML is cached and shared, so the
// server always reads in SITE_STYLE (New York time), and a reader's own
// StampStyle (layers/core/app/composables/useReaderPrefs.ts) applies after
// hydration. Only a reading with a time of day moves with the zone. A stored
// calendar date (a filing period, a UTC-day chart bucket, a first-seen day)
// prints as stored, so a day never shifts under a reader near midnight; an
// instant printed as a date alone is its date in the reader's zone.

import { MONTH_ABBRS } from './dates'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const pad = (n: number) => String(n).padStart(2, '0')

/** How an instant reads: which zone, which clock, which date form, and whether ages are relative. */
export interface StampStyle {
  /** An IANA zone. */
  zone: string
  hour12: boolean
  /** '2026-08-25' instead of 'Aug 25, 2026'. */
  iso: boolean
  /** '3h ago' inside a day; off, every stamp is absolute. */
  relative: boolean
}

/** The site's zone: every page header and alert promises New York time. */
export const SITE_ZONE = 'America/New_York'

/** The server's reading, and every reader's until their settings load. */
export const SITE_STYLE: StampStyle = {
  zone: SITE_ZONE,
  hour12: true,
  iso: false,
  relative: true,
}

interface Wall {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  /** 'ET' for New York whatever the season, 'UTC', or the zone's short name ('GMT+1'). */
  zone: string
}

// Intl formatters are costly to build and a page formats hundreds of stamps.
const formatters = new Map<string, Intl.DateTimeFormat>()

function wallClock(d: Date, zone: string): Wall {
  if (zone === 'UTC') {
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      zone: 'UTC',
    }
  }
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
      timeZoneName: 'short',
    })
    formatters.set(zone, f)
  }
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {}
  for (const p of f.formatToParts(d)) parts[p.type] = p.value
  return {
    year: Number(parts.year),
    month: Number(parts.month) - 1,
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    // 'ET', not EST/EDT: a column of New York times read across a DST change
    // otherwise looks like two zones.
    zone: zone === SITE_ZONE ? 'ET' : (parts.timeZoneName ?? zone),
  }
}

/** True when the zone is one this runtime can read in. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The zone this runtime reads in, or UTC where it cannot say. */
export function runtimeZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return zone && isTimeZone(zone) ? zone : 'UTC'
}

/** True when `locale` writes a 12-hour clock. */
export function localeHour12(locale: string): boolean {
  const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle
  return cycle === 'h11' || cycle === 'h12'
}

/**
 * Wall-clock parts of an instant in a zone, for code that has to read a
 * source's local time (a grid operator's hour ending, an exchange's day).
 */
export function zonedParts(
  d: Date,
  zone: string,
): { year: number; month: number; day: number; hour: number; minute: number } {
  const { year, month, day, hour, minute } = wallClock(d, zone)
  return { year, month: month + 1, day, hour, minute }
}

/** Minutes `zone` is ahead of UTC at an instant (negative west of Greenwich). */
export function zoneOffsetMinutes(at: number, zone: string): number {
  const w = wallClock(new Date(at), zone)
  const minute = Math.floor(at / 60_000) * 60_000
  return (Date.UTC(w.year, w.month, w.day, w.hour, w.minute) - minute) / 60_000
}

function dateOf(w: Wall, style: StampStyle): string {
  if (style.iso) return `${w.year}-${pad(w.month + 1)}-${pad(w.day)}`
  return `${MONTH_ABBRS[w.month]} ${w.day}, ${w.year}`
}

function timeOf(w: Wall, style: StampStyle): string {
  const clock = style.hour12
    ? `${w.hour % 12 || 12}:${pad(w.minute)} ${w.hour < 12 ? 'AM' : 'PM'}`
    : `${pad(w.hour)}:${pad(w.minute)}`
  return `${clock} ${w.zone}`
}

const YMD = /^\d{4}-\d\d-\d\d$/

/** 'Dec 7, 2026, 9:54 PM ET': an instant, in the reader's zone, clock and date form. */
export function absoluteStamp(iso: string, style: StampStyle = SITE_STYLE): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const w = wallClock(d, style.zone)
  return `${dateOf(w, style)}${style.iso ? ' ' : ', '}${timeOf(w, style)}`
}

/**
 * 'Dec 7, 2026': a date printed alone. A stored calendar date (YYYY-MM-DD: a
 * filing period, a UTC-day bucket) prints as stored, never moved by a zone.
 * An instant prints as its date in the reader's zone, so an alert at 01:00Z
 * on Dec 8 reads Dec 7 under a New York header.
 */
export function dayStamp(date: string, style: StampStyle = SITE_STYLE): string {
  const stored = YMD.test(date)
  const d = new Date(stored ? `${date}T00:00:00Z` : date)
  if (Number.isNaN(d.getTime())) return date
  return dateOf(wallClock(d, stored ? 'UTC' : style.zone), style)
}

/** 'Oct 8' for a YYYY-MM-DD chart tick: an axis is the one place a date drops its year. */
export function dayLabel(date: string): string {
  const d = new Date(YMD.test(date) ? `${date}T00:00:00Z` : date)
  if (Number.isNaN(d.getTime())) return date
  return `${MONTH_ABBRS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

/**
 * Reading form: relative inside a day ("3h ago"), absolute beyond it. For a
 * source's age only; a "When" column is absolute all the way down.
 * `now === null` (server render, or an unparseable value) always yields the
 * absolute form; a stamp ahead of the clock is never guessed at either.
 */
export function relativeStamp(
  iso: string,
  now: number | null,
  style: StampStyle = SITE_STYLE,
): string {
  const t = new Date(iso).getTime()
  if (now === null || Number.isNaN(t) || !style.relative) return absoluteStamp(iso, style)
  const delta = now - t
  if (delta < 0) return absoluteStamp(iso, style)
  if (delta < MINUTE) return 'just now'
  if (delta < HOUR) return `${Math.floor(delta / MINUTE)}m ago`
  if (delta < DAY) return `${Math.floor(delta / HOUR)}h ago`
  return absoluteStamp(iso, style)
}

/** 'New York', 'UTC', or the zone as a reader names it: 'Asia/Kolkata'. */
export function zoneName(style: StampStyle): string {
  if (style.zone === SITE_ZONE) return 'New York'
  return style.zone === 'UTC' ? 'UTC' : style.zone.replaceAll('_', ' ')
}

/** Tooltip text: the exact stored value, never abbreviated. */
export function exactStamp(iso: string): string {
  return iso
}

/** 'boards-api.greenhouse.io' from a URL; the input itself if unparseable. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * A formatter's input is a figure. A missing one is a stated gap (`Measured`, empty-states.ts)
 * and never gets this far by type. Should one arrive anyway, through a payload that breaks
 * its type, fail loudly: coerced, it would print as $0.00 or 0.0%, a number nobody measured.
 */
function figureOf(v: number, formatter: string): number {
  if (typeof v !== 'number') {
    throw new TypeError(`${formatter}() takes a number: a missing value is a gap, not a figure.`)
  }
  return v
}

/**
 * $/Mtok as printed: '$2.00', '$0.075'. It takes a price, never a missing one: a SKU with
 * no price states its gap (skuPriceGap, priceCellGap) and never reaches a formatter.
 *
 * Two decimals is the default, but never at the cost of a digit the vendor
 * published: a flat toFixed(2) turns Gemini's $0.075 into "$0.07" — a price
 * quoted 7% below the source cited beside it. Values carrying more precision
 * keep it.
 */
export function money(v: number): string {
  figureOf(v, 'money')
  const abs = Math.abs(v)
  if (abs !== 0 && abs < 0.01) return `$${v}`
  const wholeCents = Math.abs(v * 100 - Math.round(v * 100)) < 1e-9
  return wholeCents ? `$${v.toFixed(2)}` : `$${Number(v.toFixed(4))}`
}

/**
 * One end of a price move in words: the price, or 'no price' where the page listed none on
 * that side before or after the change. That is the move itself (a side newly priced, or no
 * longer priced), not a figure we failed to read.
 */
export const movePrice = (v: number | null): string => (v === null ? 'no price' : money(v))

/** Signed percent change, or null when either side is missing or the base is zero. */
export function pctChange(before: number | null, after: number | null): number | null {
  if (before === null || after === null || before === 0) return null
  return ((after - before) / before) * 100
}

/** '+25%' / '−12%' / '0%' — a sign the reader can see, not a color. */
export function pctLabel(pct: number): string {
  const rounded = Math.round(pct * 10) / 10
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : ''
  return `${sign}${Math.abs(rounded)}%`
}

/** '+12' / '−3' / '±0' — a signed count, the sign always visible (U+2212 for minus). */
export function signed(n: number): string {
  return n > 0 ? `+${count(n)}` : n < 0 ? `−${count(Math.abs(n))}` : '±0'
}

/** '1,234' — grouped integer for counts. */
export function count(n: number): string {
  return n.toLocaleString('en-US')
}

/**
 * `toFixed` on the decimal the reader sees, halves rounding up: 4,585,000,000 / 1e9 is
 * 4.58499… in binary, which `toFixed(2)` prints "4.58" while every other figure on the page
 * (and the filing) says 4.585 → "4.59".
 */
export function fixedHalfUp(x: number, digits: number): string {
  if (!Number.isFinite(x) || String(x).includes('e')) return x.toFixed(digits)
  return Number(`${Math.round(Number(`${x}e${digits}`))}e-${digits}`).toFixed(digits)
}

const UNITS: readonly (readonly [number, string])[] = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
]

/**
 * A non-negative magnitude as three significant figures and a unit, or null
 * below a thousand. The digits are chosen after rounding, so 999.6M reads
 * '1.00B' rather than '1000M', and 99.96M '100M' rather than '100.0M'.
 */
function compactMagnitude(abs: number): string | null {
  for (let i = 0; i < UNITS.length; i++) {
    const [value, unit] = UNITS[i]!
    if (abs < value) continue
    const x = abs / value
    const digits = Math.round(x * 10) / 10 >= 100 ? 0 : Math.round(x * 100) / 100 >= 10 ? 1 : 2
    const text = fixedHalfUp(x, digits)
    if (Number(text) >= 1000 && i > 0) {
      const [upValue, upUnit] = UNITS[i - 1]!
      return `${fixedHalfUp(abs / upValue, 2)}${upUnit}`
    }
    return `${text}${unit}`
  }
  return abs >= 999.5 ? '1.00K' : null
}

/** '2.4T' / '910B' / '15.0M' — token counts at the scale a chart axis can carry. */
export function compactTokens(n: number): string {
  const text = compactMagnitude(Math.abs(n))
  return text === null ? String(n) : `${n < 0 ? '-' : ''}${text}`
}

/** '12.3%' from a 0..1 share. A missing share is a gap its resolver states, not an input here. */
export function sharePct(share: number): string {
  return `${(figureOf(share, 'sharePct') * 100).toFixed(1)}%`
}

/** '+1.2 pp' / '−0.4 pp' / '0.0 pp' — a share change in percentage points, sign visible. */
export function ppLabel(pp: number): string {
  const rounded = Math.round(pp * 10) / 10
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : ''
  return `${sign}${Math.abs(rounded).toFixed(1)} pp`
}

/** '$7.81B' / '$412M' / '$20.9M' / '$676K' — a dollar figure at the scale a card can carry; the exact value stays in the markup. */
export function compactUsd(n: number): string {
  const sign = n < 0 ? '−' : ''
  const abs = Math.abs(n)
  return `${sign}$${compactMagnitude(abs) ?? abs.toFixed(0)}`
}

// ── figures ──────────────────────────────────────────────────────────────────

/** A negative figure's sign: U+2212, the minus every delta on the site uses. */
const MINUS = '−'

/**
 * '1,260' / '−1,260' / '4.25': a grouped figure whose minus is U+2212, never
 * the hyphen toLocaleString prints. `digits` fixes the decimals. A value that
 * rounds to zero prints unsigned, because '−0' reads as a loss.
 */
export function grouped(n: number, digits = 0): string {
  const text = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return n < 0 && Number(text.replaceAll(',', '')) !== 0 ? `${MINUS}${text}` : text
}

/**
 * '1,260.5' / '12' / '−0.4': a grouped figure to at most `digits` decimals,
 * with no trailing zeros. For prose and single figures; a column that has to
 * line up takes `grouped()`, which fixes the decimals.
 */
export function trimmed(n: number, digits = 1): string {
  const text = Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: digits })
  return n < 0 && Number(text.replaceAll(',', '')) !== 0 ? `${MINUS}${text}` : text
}

/** '12.3%' / '12%': a figure already in percent. A 0..1 share takes `sharePct()`. */
export function percent(n: number): string {
  return `${trimmed(n)}%`
}

/**
 * '+0.9%' / '−0.9%' / '±0.0%': how far a figure landed from the one it is
 * measured against, at one fixed decimal, the sign always visible. A value
 * that rounds to zero is '±0.0%', whichever side it fell.
 */
export function signedPercent(n: number): string {
  const text = grouped(Math.abs(n), 1)
  const sign = Number(text.replaceAll(',', '')) === 0 ? '±' : n > 0 ? '+' : MINUS
  return `${sign}${text}%`
}

/** '$38B' / '$38.5B': a figure someone stated in round billions (a press report, a company's guidance). */
export function roundBillions(n: number): string {
  return `${n < 0 ? MINUS : ''}$${trimmed(Math.abs(n) / 1e9)}B`
}

/**
 * '$17.00B': two decimals in billions, for a filed figure set beside a
 * reported one. At `compactUsd()`'s three figures $17.0B beside $16.8B hides
 * a 0.9% gap. Under a billion it is `compactUsd()`.
 */
export function preciseUsd(n: number): string {
  if (Math.abs(n) < 1e9) return compactUsd(n)
  return `${n < 0 ? MINUS : ''}$${grouped(Math.abs(n) / 1e9, 2)}B`
}

/**
 * '$6.16': a rental price per GPU-hour at a fixed two decimals, so a column
 * of them lines up. Providers print two to four; `exactUsd` is the value as
 * printed, for the tooltip beside it. A week or provider with no price is a gap, stated by
 * its resolver; it is not an input here.
 */
export function gpuHour(v: number): string {
  figureOf(v, 'gpuHour')
  return `${v < 0 ? MINUS : ''}$${Math.abs(v).toFixed(2)}`
}

/** '$6.155': the value as the vendor printed it, unrounded. Tooltip text. */
export function exactUsd(v: number): string {
  return `${v < 0 ? MINUS : ''}$${Math.abs(v)}`
}

/** '1.24M' / '30.0K' / '640': a count at a scale a cell can carry. Under a thousand it prints whole. */
export function compactCount(n: number): string {
  const body = compactMagnitude(Math.abs(n)) ?? count(Math.round(Math.abs(n)))
  return n < 0 && body !== '0' ? `${MINUS}${body}` : body
}

// ── dates ──────────────────────────────────────────────────────────────────

/** An ISO 8601 instant inside running text: '2026-09-09T12:00:03.352Z'. */
const INSTANT = /\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)/g

export type TextPart = { text: string } | { iso: string }

/**
 * A source's own sentence split around the instants in it, so a page can
 * print each as a stamp and keep the rest byte-identical (a license
 * citation). Joined back, the parts are the input.
 */
export function splitInstants(text: string): TextPart[] {
  const parts: TextPart[] = []
  let at = 0
  for (const m of text.matchAll(INSTANT)) {
    if (m.index > at) parts.push({ text: text.slice(at, m.index) })
    parts.push({ iso: m[0] })
    at = m.index + m[0].length
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}

// ── labels ───────────────────────────────────────────────────────────────────

const ENUM = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/

/**
 * 'Software engineering' from Google's 'SOFTWARE_ENGINEERING'. A board label
 * spelled as an enum reads as a sentence-case phrase. A label a person typed
 * ('Go To Market', 'AI Research') prints as the board wrote it. A
 * comma-separated list is read item by item. Stored values never change.
 */
export function boardLabel(label: string): string {
  return label
    .split(', ')
    .map((part) => {
      if (!ENUM.test(part)) return part
      const words = part.toLowerCase().replaceAll('_', ' ')
      return words.charAt(0).toUpperCase() + words.slice(1)
    })
    .join(', ')
}

/** Tier words that take two tokens of the vendor's key, and how each reads. */
const TIER_PHRASES: readonly (readonly [RegExp, (m: RegExpMatchArray) => string])[] = [
  [/^long_context(?:_|$)/, () => 'long context'],
  [/^off_peak(?:_|$)/, () => 'off-peak'],
  // A prompt-length band: 'input_256k_1m'.
  [
    /^input_(\d+[km])_(\d+[km])(?:_|$)/,
    (m) => `input ${m[1]!.toUpperCase()}–${m[2]!.toUpperCase()}`,
  ],
]

/**
 * 'Batch, long context' from the key 'batch_long_context'; 'Input 256K–1M'
 * from 'input_256k_1m'. Only how the key reads: the stored tier is unchanged.
 */
export function tierLabel(tier: string): string {
  const words: string[] = []
  let rest = tier
  while (rest) {
    const phrase = TIER_PHRASES.find(([re]) => re.test(rest))
    if (phrase) {
      const m = rest.match(phrase[0])!
      words.push(phrase[1](m))
      rest = rest.slice(m[0].length)
      continue
    }
    const i = rest.indexOf('_')
    words.push(i < 0 ? rest : rest.slice(0, i))
    rest = i < 0 ? '' : rest.slice(i + 1)
  }
  const text = words.filter(Boolean).join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** How legal suffixes read once a conformed name is out of capitals. */
const SUFFIX: Readonly<Record<string, string>> = {
  CORP: 'Corp',
  INC: 'Inc',
  CO: 'Co',
  LTD: 'Ltd',
  PLC: 'plc',
  LLC: 'LLC',
  LP: 'LP',
  PBC: 'PBC',
  AG: 'AG',
  SE: 'SE',
}

/** Words EDGAR spells in capitals that the company does too. */
const ACRONYMS = new Set(['NVIDIA', 'ASML', 'TSMC', 'AMD', 'IBM', 'ARM', 'AI', 'USA', 'US'])

/**
 * 'NVIDIA Corp' from EDGAR's conformed 'NVIDIA CORP'; 'Amazon Com Inc' from
 * 'AMAZON COM INC'. EDGAR stores names in capitals and a reader expects the
 * company's case. A name with any lower-case letter is already the filer's
 * own and prints as is.
 */
export function edgarName(name: string): string {
  if (/[a-z]/.test(name)) return name
  return name.replace(/[A-Z][A-Z0-9']*/g, (w) => {
    if (SUFFIX[w]) return SUFFIX[w]
    if (ACRONYMS.has(w) || w.length <= 2 || /\d/.test(w)) return w
    return w.charAt(0) + w.slice(1).toLowerCase()
  })
}

/** A run of capitals ending in a legal suffix: an EDGAR conformed name inside a sentence. */
const CONFORMED =
  /\b[A-Z][A-Z0-9&'.-]*(?:,? [A-Z0-9&'.-]+)*,? (?:CORP|INC|CO|LTD|PLC|LLC|LP|PBC)\b\.?/g

/** A sentence with each EDGAR conformed name in it read as `edgarName` does. */
export function readableEdgarNames(text: string): string {
  return text.replace(CONFORMED, edgarName)
}

/** '1 Apr → 30 Jun 2026' style period label from two ISO dates, with the span named. */
export function periodLabel(days: number): string {
  if (days >= 350) return 'year'
  if (days >= 260) return 'nine months'
  if (days >= 170) return 'half'
  if (days >= 80) return 'quarter'
  return `${days} days`
}

/** "Jan ’26" from 2026-01-…: a chart's month tick. */
export function monthTick(day: string): string {
  return `${MONTH_ABBRS[Number(day.slice(5, 7)) - 1]} ’${day.slice(2, 4)}`
}

/** 'Oct 2026' from '2026-10-01': a monthly series' month, never moved by a zone. */
export function monthYear(day: string): string {
  const [year, month] = day.split('-').map(Number)
  if (!year || !month || month > 12) return day
  return `${MONTH_ABBRS[month - 1]} ${year}`
}

/** '$4.00 per million input tokens and $20.00 per million output tokens'; null when neither is set. */
export function pricePhrase(input: number | null, output: number | null): string | null {
  const parts = [
    input === null ? null : `${money(input)} per million input tokens`,
    output === null ? null : `${money(output)} per million output tokens`,
  ].filter((p): p is string => p !== null)
  return parts.length ? parts.join(' and ') : null
}
