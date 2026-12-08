import {
  registerParser,
  VendorMdPricingOutput,
  modelKey,
  type PriceRow,
  type Provenance,
} from '#layers/core/server/utils/contracts'
import { fixtureProvenance } from '#layers/core/server/utils/fixture-provenance'
import { usdAmount } from './md-table'
import { priceRow } from './price-row'

// meta-pricing-md — https://dev.meta.ai/docs/pricing-rate-limits.md
// Meta prices a model LINE, not a version: "### Muse Spark" carries one table for every Muse
// Spark id, and the sentence above it says which ids ("Models: `muse-spark-1.3`, … in Standard
// mode; `muse-spark-1.3-contributor` … in Contributor mode."). Each named id gets its mode's
// column. Contributor mode is a distinct model id the caller selects, so it is a row of its
// own (tier null), not a tier of the Standard id, the same way OpenRouter lists it.
//
// Only the token-priced lines are parsed: a "### " section under "## Model pricing" whose
// table header is the Standard/Contributor $/MTok pair. Columns are found by name, since Meta
// has swapped their order with every price unchanged. Muse Image, Muse Voice Transcribe and
// SAM print per-image, per-hour and per-frame tables with a different header and are skipped
// by that test.
//
// Muse Ember is Standard mode only and prices by request size: "Up to 200K input tokens" /
// "Over 200K input tokens" columns, the larger rate billed on the whole request. The first
// column is the id's row (tier null); the second is its own `long_context` row, the tier name
// openai-pricing-md and anthropic-pricing-md give a long-context price.
//
// A line can print one table per version (Muse Ember since 2026-12-08: a flat Standard-only
// table for `muse-ember-1.1`, the up-to/over table for `muse-ember-1.0`). Then the paragraph
// above each table names its id in parentheses ("Muse Ember 1.1 (`muse-ember-1.1`) rates:"),
// and every id the "Models:" sentence names must be priced by exactly one table.
//
// A free window ("> Muse Ember 1.1 (`muse-ember-1.1`) is free on Model API from December 8
// until 11:59pm Pacific Time on December 15, 2026. After that, the rates below apply.") keeps
// the list price, the rates the page prints, and quotes the window in the row's notes, the way
// alibaba-pricing-md notes a limited-time discount. A note about free use we cannot read fails.

const PRICING_HEADING = '## Model pricing'
const USAGE_HEADER = 'Usage'
const MODE_HEADER: Record<Mode, string> = {
  Standard: 'Standard mode (per 1M tokens)',
  Contributor: 'Contributor mode (per 1M tokens)',
}
// "Model: `muse-wonder-1.0`." | "Models: `a`, `b` in Standard mode; `c` in Contributor mode."
const MODELS_SENTENCE = /^Models?: (.+?\.)(?:\s|$)/
const NOT_AVAILABLE = 'Not available'

type Mode = 'Standard' | 'Contributor'

/** One price column of a token table: the mode it serves and the row it fills. */
type Column = { at: number; mode: Mode; tier: string | null; note: string }

const CONTRIBUTOR_NOTE =
  'Contributor mode: Meta may use the content sent and returned to train future Meta models'
// "Up to 200K input tokens (per 1M tokens)" | "Over 200K input tokens (per 1M tokens)"
const BAND_HEADER = /^(Up to|Over) (\S+) input tokens \(per 1M tokens\)$/

/**
 * The price columns of a token table, or null when the header is neither the
 * Usage + Standard/Contributor $/MTok trio (in either column order) nor the
 * Usage + up-to/over input-size trio (in either column order).
 */
function priceColumns(header: string[]): Column[] | null {
  if (header[0] !== USAGE_HEADER) return null
  // "| Usage | Standard mode (per 1M tokens) |": one mode, one column.
  if (header.length === 2) {
    const mode = (Object.keys(MODE_HEADER) as Mode[]).find((m) => MODE_HEADER[m] === header[1])
    if (!mode) return null
    return [
      {
        at: 1,
        mode,
        tier: null,
        note: mode === 'Contributor' ? CONTRIBUTOR_NOTE : 'Standard mode',
      },
    ]
  }
  if (header.length !== 3) return null
  const standard = header.indexOf(MODE_HEADER.Standard)
  const contributor = header.indexOf(MODE_HEADER.Contributor)
  if (standard !== -1 && contributor !== -1) {
    return [
      { at: standard, mode: 'Standard', tier: null, note: 'Standard mode' },
      { at: contributor, mode: 'Contributor', tier: null, note: CONTRIBUTOR_NOTE },
    ]
  }
  const bands = header.slice(1).map((h) => h.match(BAND_HEADER))
  const upTo = bands.findIndex((m) => m?.[1] === 'Up to')
  const over = bands.findIndex((m) => m?.[1] === 'Over')
  if (upTo === -1 || over === -1 || bands[upTo]![2] !== bands[over]![2]) return null
  const threshold = bands[upTo]![2]!
  return [
    {
      at: upTo + 1,
      mode: 'Standard',
      tier: null,
      note: `Standard mode; up to ${threshold} input tokens`,
    },
    {
      at: over + 1,
      mode: 'Standard',
      tier: 'long_context',
      note: `Standard mode; long context: over ${threshold} input tokens, billed on the whole request`,
    },
  ]
}

/** The `### ` headings directly under `## Model pricing`, in page order. */
function lineHeadings(text: string): string[] {
  const lines = text.split('\n').map((l) => l.trim())
  const start = lines.indexOf(PRICING_HEADING)
  if (start === -1) throw new Error(`heading not found: ${PRICING_HEADING}`)
  const out: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^## /.test(line)) break
    if (/^### /.test(line)) out.push(line)
  }
  return out
}

/** Model ids per mode from the sentence between a line's heading and its table. */
function idsByMode(text: string, heading: string): Map<Mode, string[]> {
  const lines = text.split('\n')
  const at = lines.findIndex((l) => l.trim() === heading)
  const sentence = lines
    .slice(at + 1)
    .map((l) => l.trim())
    .find((l) => MODELS_SENTENCE.test(l))
  const m = sentence?.match(MODELS_SENTENCE)
  if (!m) throw new Error(`${heading}: no "Model:" sentence names the priced ids`)

  const out = new Map<Mode, string[]>()
  for (const clause of m[1]!.split(';')) {
    const ids = [...clause.matchAll(/`([^`]+)`/g)].map((x) => x[1]!)
    if (ids.length === 0) throw new Error(`${heading}: clause names no model id: ${clause}`)
    // A clause with no mode is the single-mode form ("Model: `muse-wonder-1.0`.").
    const mode = (clause.match(/in (Standard|Contributor) mode/)?.[1] ?? 'Standard') as Mode
    out.set(mode, [...(out.get(mode) ?? []), ...ids])
  }
  return out
}

/** Every pipe table in a `### ` section, with the last prose line above it. */
function sectionTables(text: string, heading: string): { table: string[][]; lead: string }[] {
  const lines = text.split('\n').map((l) => l.trim())
  const start = lines.indexOf(heading)
  const out: { table: string[][]; lead: string }[] = []
  let lead = ''
  let current: string[][] | null = null
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break
    if (line.startsWith('|')) {
      const cells = line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim())
      if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue
      if (!current) out.push({ table: (current = []), lead })
      current.push(cells)
      continue
    }
    current = null
    if (line !== '' && !line.startsWith('>')) lead = line
  }
  return out
}

// "Muse Ember 1.1 (`muse-ember-1.1`) rates:"
const LEAD_ID = /\(`([^`]+)`\)/g

/** The ids a per-version table prices: the parenthesized ids in the line above it. */
function idsInLead(heading: string, lead: string, named: Map<Mode, string[]>): Map<Mode, string[]> {
  const ids = [...new Set([...lead.matchAll(LEAD_ID)].map((m) => m[1]!))]
  if (ids.length === 0) throw new Error(`${heading}: a table's lead names no model id: ${lead}`)
  const out = new Map<Mode, string[]>()
  for (const id of ids) {
    const mode = [...named].find(([, list]) => list.includes(id))?.[0]
    if (!mode) throw new Error(`${heading}: ${id} is priced but not named in the Models sentence`)
    out.set(mode, [...(out.get(mode) ?? []), id])
  }
  return out
}

// "> Muse Ember 1.1 (`muse-ember-1.1`) is free on Model API from December 8 until 11:59pm
// Pacific Time on December 15, 2026. After that, the rates below apply."
const FREE_WINDOW =
  /\(`([^`]+)`\) is (free on Model API from [^.]+? until [^.]+?)\. After that, the rates below apply\./

/** Id -> the quoted free window, from the section's notes; throws on a free note it cannot read. */
function freeWindows(text: string, heading: string): Map<string, string> {
  const lines = text.split('\n').map((l) => l.trim())
  const out = new Map<string, string>()
  let mentionsFree = false
  for (const line of lines.slice(lines.indexOf(heading) + 1)) {
    if (/^#{1,6}\s/.test(line)) break
    if (!/\bfree\b/i.test(line)) continue
    mentionsFree = true
    const m = line.match(FREE_WINDOW)
    if (m) out.set(m[1]!, m[2]!)
  }
  if (mentionsFree && out.size === 0) {
    throw new Error(`${heading}: a note about free use names no id and window we can read`)
  }
  return out
}

// One-argument calls read the fixture's provenance, keeping the determinism gate byte-identical.
export function parseMetaPricingMd(
  text: string,
  prov: Provenance = fixtureProvenance('meta-pricing-md'),
) {
  const rows: PriceRow[] = []
  for (const heading of lineHeadings(text)) {
    const tokenTables: { table: string[][]; columns: Column[]; lead: string }[] = []
    for (const { table, lead } of sectionTables(text, heading)) {
      const columns = priceColumns(table[0] ?? [])
      if (!columns) {
        // A reshaped token table must fail loudly, not drop the line's prices.
        const header = table[0]?.join('|') ?? ''
        if (header.includes('per 1M tokens'))
          throw new Error(`${heading}: unrecognized header ${header}`)
        continue
      }
      tokenTables.push({ table, columns, lead })
    }
    if (tokenTables.length === 0) continue // a prose-only or non-token section

    const named = idsByMode(text, heading)
    const promos = freeWindows(text, heading)
    const priced = new Set<string>()
    for (const { table, columns, lead } of tokenTables) {
      const ids = tokenTables.length === 1 ? named : idsInLead(heading, lead, named)
      for (const id of [...ids.values()].flat()) {
        if (priced.has(id)) throw new Error(`${heading}: ${id} is priced by two tables`)
        priced.add(id)
      }
      rows.push(...tableRows(heading, table, columns, ids, prov, promos))
    }
    for (const id of [...named.values()].flat()) {
      if (!priced.has(id)) throw new Error(`${heading}: ${id} is named but no table prices it`)
    }
    for (const id of promos.keys()) {
      if (!priced.has(id)) throw new Error(`${heading}: free window names unpriced id ${id}`)
    }
  }
  if (rows.length === 0) throw new Error('no token-priced model line found')

  rows.sort((a, b) => {
    const ka = modelKey(a.provider, a.model_slug, a.tier)
    const kb = modelKey(b.provider, b.model_slug, b.tier)
    return ka < kb ? -1 : ka > kb ? 1 : 0
  })
  return VendorMdPricingOutput.parse({ rows })
}

/** One token table's rows: each id its mode's column(s). */
function tableRows(
  heading: string,
  table: string[][],
  columns: Column[],
  idsOf: Map<Mode, string[]>,
  prov: Provenance,
  promos: Map<string, string>,
): PriceRow[] {
  const rows: PriceRow[] = []
  {
    const usage = (label: string) => {
      const row = table.find((r) => r[0] === label)
      if (!row || row.length !== table[0]!.length) throw new Error(`${heading}: no "${label}" row`)
      return row
    }
    const input = usage('Input')
    const cached = usage('Cached input')
    const output = usage('Output')

    for (const [mode, ids] of idsOf) {
      const served = columns.filter((c) => c.mode === mode)
      if (served.length === 0) {
        throw new Error(
          `${heading}: ${ids.join(', ')} named in ${mode} mode, a mode the table has no column for`,
        )
      }
      for (const column of served) {
        const col = column.at
        if (input[col] === NOT_AVAILABLE) {
          throw new Error(
            `${heading}: ${ids.join(', ')} named in ${mode} mode, priced "Not available"`,
          )
        }
        for (const slug of ids) {
          const promo = promos.get(slug)
          rows.push(
            priceRow('meta', slug, prov, {
              tier: column.tier,
              context_window: null, // not printed here (catalog: meta-models-md)
              input_per_mtok: usdAmount(input[col]!),
              cached_input_per_mtok: usdAmount(cached[col]!),
              output_per_mtok: usdAmount(output[col]!),
              notes: promo ? `${column.note}; list price shown; ${promo} at the read` : column.note,
            }),
          )
        }
      }
    }
  }
  return rows
}

registerParser({
  name: 'meta-pricing-md',
  fixturePath: 'fixtures/pricing/meta-pricing.md',
  sideFixturePaths: [],
  schema: VendorMdPricingOutput,
  parse: (text) => parseMetaPricingMd(text),
})
