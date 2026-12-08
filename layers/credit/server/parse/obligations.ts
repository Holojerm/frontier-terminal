// The obligations a 10-Q, 10-K or 20-F discloses but keeps off the balance sheet, read
// from the filing's primary document. Every filer here files inline XBRL, so each figure
// is a tagged fact inside the filing's own words: the reader takes the fact's value and
// date from its tag and its sentence (or table row) from the text around it.
//
// Filers tag these figures in different ways. Oracle and AMD use a concept of their own
// for leases not yet commenced. Amazon, Alphabet and NVIDIA put a standard concept on a
// member that names them. Microsoft, Meta and CoreWeave use the generic
// UnrecordedUnconditionalPurchaseObligationBalanceSheetAmount, which other filers use
// for supply contracts. So a generic concept counts as a lease only when its sentence,
// or one of the two before it, says the leases have not commenced.
//
// Pure, and throws on a document that isn't the
// filing it was fetched as: a wrong document must fail the read, never store another
// company's numbers.

import { pageText } from '#layers/core/server/utils/quote-match'

// The kinds (ObligationKind, shared/types/credit.ts):
//   lease-not-commenced       leases the filer signed that start later (it is the lessee)
//   lease-for-others          leases it signed to hand on (assign, sublease, reassign)
//   guarantee                 the most it could pay under its guarantees
//   residual-value-guarantee  what it guarantees a leased campus will be worth at the end
//   credit-backstop           backstops of others' leases and power contracts
//   vie-exposure              the most it could lose in entities it doesn't consolidate

export interface ObligationFact {
  kind: ObligationKind
  /**
   * Prefixed concept as tagged, e.g. orcl:LesseeOperatingLeaseLeaseNotYetCommencedLeaseCommitments;
   * null for a figure the filing states only in words.
   */
  concept: string | null
  /** `axis=member` pairs, sorted and joined with `;`; '' for none. */
  dims: string
  /** The context's instant (or end): the date the figure is as of. */
  as_of: string
  /** US dollars. */
  value: number
  /** The filing's words: the sentence or table row holding the figure. */
  quote: string
}

export interface ObligationsDocument {
  /** The reporting period's end, from the context of dei:DocumentType. */
  period_end: string
  facts: ObligationFact[]
}

interface Context {
  dims: [string, string][]
  end: string
}

function contexts(html: string): Map<string, Context> {
  const out = new Map<string, Context>()
  for (const m of html.matchAll(
    /<(?:xbrli:)?context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:xbrli:)?context>/g,
  )) {
    const body = m[2]!
    const dims: [string, string][] = [
      ...body.matchAll(/<xbrldi:explicitMember\b[^>]*dimension="([^"]+)"[^>]*>\s*([^<\s]+)\s*</g),
    ].map((d) => [d[1]!, d[2]!])
    const end = /<(?:xbrli:)?(?:instant|endDate)>\s*([^<\s]+)\s*</.exec(body)?.[1]
    if (end) out.set(m[1]!, { dims, end })
  }
  return out
}

/** unit id → 'USD', or the measures as written. */
function units(html: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const u of html.matchAll(
    /<(?:xbrli:)?unit\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:xbrli:)?unit>/g,
  )) {
    const measures = [...u[2]!.matchAll(/<(?:xbrli:)?measure>\s*([^<\s]+)\s*</g)].map((x) => x[1]!)
    const usd = measures.length === 1 && /^iso4217:USD$/i.test(measures[0]!)
    out.set(u[1]!, usd ? 'USD' : measures.join('/'))
  }
  return out
}

const attr = (attrs: string, name: string) =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1] ?? null

/** A dei fact's text and context: <ix:nonNumeric name="dei:…" contextRef="…">…</ix:nonNumeric>. */
function dei(html: string, name: string): { text: string; context: string } | null {
  const re = new RegExp(
    `<ix:nonNumeric\\b([^>]*\\bname="dei:${name}"[^>]*)>([\\s\\S]*?)</ix:nonNumeric>`,
  )
  const m = re.exec(html)
  if (!m) return null
  return { text: fold(pageText(m[2]!)), context: attr(m[1]!, 'contextRef') ?? '' }
}

const LEASE_WORDS =
  /\b(?:not yet commenced|ha(?:ve|s|d) not (?:yet )?commenced|not commenced|will commence|expect(?:ed|s)? to (?:commence|begin)|yet to commence)\b/i
const FOR_OTHERS = /\b(?:assign|sublease|reassign|for third part(?:y|ies)|to third parties)\b/i
const LESSOR = /\b(?:lessor|to be received|expected to receive|we will receive)\b/i
const BACKSTOP_DERIVATIVES = /backstop[^.]{0,300}\.\s*We account for these as credit derivatives/i

const local = (qname: string) => qname.slice(qname.indexOf(':') + 1)

/**
 * What kind of obligation a fact is, or null when it isn't one this dataset reads. `near`
 * is the fact's sentence with the two before it; `own` the sentence alone.
 */
export function classify(
  concept: string,
  dims: readonly [string, string][],
  near: string,
  doc: { backstopDerivatives: boolean } = { backstopDerivatives: false },
  own: string = near,
): ObligationKind | null {
  const name = local(concept)
  const members = dims.map(([, m]) => local(m)).join(' ')
  if (/Lessor/.test(name) || /Lessor/.test(members)) return null
  const lease = () =>
    /ThirdParty/.test(members) || FOR_OTHERS.test(near) ? 'lease-for-others' : 'lease-not-commenced'

  if (/ResidualValueGuarantee/.test(name) || /ResidualValueGuarantee/.test(members)) {
    return /Maximum|Exposure/.test(name) ? 'residual-value-guarantee' : null
  }
  if (/CreditBackstop\w*(?:Commitment|Obligation|Exposure)/.test(name)) return 'credit-backstop'
  if (concept === 'us-gaap:CreditDerivativeMaximumExposureUndiscounted') return 'credit-backstop'
  // Alphabet books its backstops of others' data-center leases as credit derivatives and
  // tags their notional on the credit-risk member. Read only in a filing that says so,
  // since a credit default swap held as a hedge is tagged the same way.
  if (
    concept === 'us-gaap:DerivativeNotionalAmount' &&
    /CreditRiskContract|CreditDefaultSwap/.test(members)
  ) {
    return doc.backstopDerivatives ? 'credit-backstop' : null
  }
  // Broadcom tags "our maximum potential liability under the Backstop" with the generic
  // guarantee concept; the filer's own word for it wins.
  if (concept === 'us-gaap:GuaranteeObligationsMaximumExposure') {
    return /\bbackstop/i.test(own) ? 'credit-backstop' : 'guarantee'
  }
  if (concept === 'us-gaap:VariableInterestEntityEntityMaximumLossExposureAmount') {
    return 'vie-exposure'
  }
  if (/^Lessee\w*NotYetCommenced\w*(?:Commitments?|Amount)$/.test(name)) return lease()

  // A standard total on a member that names leases not yet commenced (Amazon, Alphabet,
  // NVIDIA, AMD). The same member's per-year breakdowns are other concepts, not read.
  const generic = concept === 'us-gaap:UnrecordedUnconditionalPurchaseObligationBalanceSheetAmount'
  if (!generic && concept !== 'us-gaap:OtherCommitment') return null
  if (/Leases?NotYetCommenced|LeasesNotCommenced/.test(members)) return lease()
  if (!generic) return null
  if (dims.length > 0 && !/DataCenter|Lease|Building/i.test(members)) return null
  if (!/\blease/i.test(near) || !LEASE_WORDS.test(near) || LESSOR.test(near)) return null
  return lease()
}

// A block ends at each of these; the captured ones also end a table row.
const BLOCK_END = /(<\/(?:tr|table)>)|<\/(?:p|div|li|h[1-6])>|<br\s*\/?>/i
const MARK = (n: number) => `\u0002${n}\u0003`
const MARKS = /\u0002\d+\u0003/g

const fold = (text: string) => text.replace(/[\s ​]+/g, ' ').trim()

/** A block's text: cells spaced apart, entities decoded, whitespace folded. */
const blockText = (block: string) => fold(pageText(block.replace(/<\/t[dh]>/gi, ' ')))

const wordCount = (text: string) => (text.match(/[A-Za-z]{2,}/g) ?? []).length

/** A block's sentences. A table row has none of the stops, so it stays whole. */
const sentences = (text: string) => text.split(/(?<=[a-z0-9)%][.!?])\s+(?=[A-Z(“"$\u0002])/)

function factValue(attrs: string, text: string): number | null {
  const format = attr(attrs, 'format') ?? ''
  const t = text.replace(/[\s,$]/g, '')
  let v: number
  if (/zero/i.test(format) || /^[-—–]?$/.test(t)) v = 0
  else if (/comma-?decimal/i.test(format)) v = Number(t.replace(/\./g, '').replace(',', '.'))
  else v = Number(t)
  if (!Number.isFinite(v)) return null
  const scaled = Math.round(v * 10 ** Number(attr(attrs, 'scale') ?? 0))
  return attr(attrs, 'sign') === '-' ? -scaled : scaled
}

interface RawFact {
  concept: string
  context: string
  unit: string
  value: number | null
}

/**
 * Every off-balance-sheet obligation a filing tags, with its words. A fact tagged twice
 * (in the notes and the MD&A, or nested tags on one number) is kept once, with the first
 * place it appears.
 */
export function parseObligations(
  html: string,
  filing: { cik: string; form: string },
): ObligationsDocument {
  if (!/<ix:header\b/i.test(html)) throw new Error('not an inline XBRL filing')
  const cik = dei(html, 'EntityCentralIndexKey')
  if (!cik || Number(cik.text) !== Number(filing.cik)) {
    throw new Error(`filing names CIK ${cik?.text ?? 'none'}, not ${filing.cik}`)
  }
  const type = dei(html, 'DocumentType')
  if (!type || type.text.replace(/\s/g, '') !== filing.form) {
    throw new Error(`filing is a ${type?.text ?? 'document with no type'}, not a ${filing.form}`)
  }
  const ctx = contexts(html)
  const period_end = ctx.get(type.context)?.end
  if (!period_end) throw new Error('no reporting period on dei:DocumentType')
  const unitOf = units(html)

  // The body without its header, each numeric fact's opening tag swapped for a marker.
  // Nested tags on one number (Microsoft's) each get a marker.
  const raw: RawFact[] = []
  const body = html
    .replace(/<ix:header\b[\s\S]*?<\/ix:header>/i, ' ')
    .replace(
      /<ix:nonFraction\b([^>]*)>((?:\s*<ix:nonFraction\b[^>]*>)*)([^<]*)/gi,
      (_all, attrs: string, inner: string, text: string) => {
        const opens = [
          attrs,
          ...[...inner.matchAll(/<ix:nonFraction\b([^>]*)>/gi)].map((x) => x[1]!),
        ]
        const marks = opens.map((a) => {
          raw.push({
            concept: attr(a, 'name') ?? '',
            context: attr(a, 'contextRef') ?? '',
            unit: unitOf.get(attr(a, 'unitRef') ?? '') ?? '',
            value: factValue(a, text),
          })
          return MARK(raw.length - 1)
        })
        return `${marks.join('')}${text}`
      },
    )

  const pieces = body.split(BLOCK_END)
  const raws: string[] = []
  // The block each table row starts at, per block; -1 for a block outside any row. A
  // cell's own <div>s split a row into several blocks.
  const starts: number[] = []
  let start = -1
  for (let i = 0; i < pieces.length; i += 2) {
    const raw = pieces[i]!
    const end = pieces[i + 1]?.toLowerCase()
    const at = raws.length
    if (/<tr\b/i.test(raw)) start = at
    raws.push(raw)
    starts.push(start >= 0 ? start : end === '</tr>' ? at : -1)
    if (end) start = -1
  }
  const blocks = raws.map((b) =>
    b.includes('\u0002') || /backstop|commence/i.test(b) ? blockText(b) : '',
  )
  const tableQuote = (i: number) => rowQuote(raws, starts, i)
  const doc = {
    backstopDerivatives: blocks.some((b) => BACKSTOP_DERIVATIVES.test(b.replace(MARKS, ''))),
  }

  const facts = new Map<string, ObligationFact>()
  let lastProse = ''
  for (const [at, text] of blocks.entries()) {
    const plain = text.replace(MARKS, '')
    if (text.includes('\u0002')) {
      const parts = sentences(text)
      parts.forEach((sentence, i) => {
        for (const m of sentence.matchAll(/\u0002(\d+)\u0003/g)) {
          const f = raw[Number(m[1])]!
          if (f.unit !== 'USD' || f.value === null) continue
          const c = ctx.get(f.context)
          if (!c) continue
          const window = parts.slice(Math.max(0, i - 2), i + 1).map((s) => s.replace(MARKS, ''))
          const kind = classify(f.concept, c.dims, window.join(' '), doc, window.at(-1))
          if (!kind) continue
          const dims = c.dims
            .map(([axis, member]) => `${axis}=${member}`)
            .sort()
            .join(';')
          const key = `${f.concept}|${dims}|${c.end}`
          if (facts.has(key)) continue
          facts.set(key, {
            kind,
            concept: f.concept,
            dims,
            as_of: c.end,
            value: f.value,
            quote: starts[at]! >= 0 ? tableQuote(at) : quoteFor(window, lastProse),
          })
        }
      })
    }
    if (wordCount(plain) >= 4) lastProse = plain
  }
  const out = [...facts.values()]
  if (!out.some((f) => f.kind.startsWith('lease-'))) {
    const said = leaseInWords(
      blocks.map((b) => b.replace(MARKS, '')),
      period_end,
    )
    if (said) out.push(said)
  }
  return { period_end, facts: out }
}

const AMOUNT = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(billion|million)\b/gi

/**
 * A filing that tags no lease not yet commenced may still state one in words (Alphabet
 * and Blue Owl in 2024, AMD in 2026): the first sentence that says leases have not
 * commenced and names an amount within 100 characters of saying so. Leases signed after
 * the period ("Subsequent to …") are left to the filing that covers them.
 */
function leaseInWords(blocks: readonly string[], period_end: string): ObligationFact | null {
  for (const block of blocks) {
    if (!LEASE_WORDS.test(block)) continue
    for (const sentence of sentences(block)) {
      const said = LEASE_WORDS.exec(sentence)
      if (!said || !/\blease/i.test(sentence) || LESSOR.test(sentence)) continue
      if (/^Subsequent to\b/i.test(sentence) || /revenue/i.test(sentence)) continue
      const at = said.index
      const near = [...sentence.matchAll(AMOUNT)]
        .map((m) => ({ m, gap: m.index! >= at ? m.index! - at : at - m.index! - m[0].length }))
        .filter((x) => x.gap <= 100)
        .sort((a, b) => Number(b.m.index! >= at) - Number(a.m.index! >= at) || a.gap - b.gap)[0]
      if (!near) continue
      const scale = near.m[2]!.toLowerCase() === 'billion' ? 1e9 : 1e6
      return {
        kind: FOR_OTHERS.test(sentence) ? 'lease-for-others' : 'lease-not-commenced',
        concept: null,
        dims: '',
        as_of: period_end,
        value: Math.round(Number(near.m[1]!.replace(/,/g, '')) * scale),
        quote: clip(sentence),
      }
    }
  }
  return null
}

/**
 * The figure's own sentence (the last of `window`), with the ones before it when it leans
 * on them ("The aggregate amount … associated with such leases is $47.4 billion"). A table
 * row with no words of its own ("Total $108.5") takes the last sentence above it.
 */
function quoteFor(window: readonly string[], lastProse: string): string {
  const own = window.at(-1)!
  if (wordCount(own) < 3 && lastProse) return clip(`${sentences(lastProse).at(-1)} … ${own}`)
  const before = window.slice(0, -1)
  if (LEASE_WORDS.test(own) || /\b(?:guarantee|backstop|exposure)/i.test(own)) return clip(own)
  const from = before.findIndex((s) => LEASE_WORDS.test(s))
  return clip([...(from < 0 ? [] : before.slice(from)), own].join(' '))
}

/** How far back a table row looks for the words above its table, in blocks. */
const CAPTION_REACH = 400
/** How many rows above a total its quote carries. */
const TOTAL_PARTS = 8

/**
 * A table row's quote: the last sentence above its table, which says what the table
 * holds and in what units ("… maximum exposure to loss in the unconsolidated data center
 * ventures (in millions):"), then the row. A total carries the rows above it too, so the
 * reader sees what it adds up.
 */
function rowQuote(raws: readonly string[], starts: readonly number[], i: number): string {
  const plainOf = (from: number, to: number) =>
    fold(
      raws
        .slice(from, to + 1)
        .map(blockText)
        .join(' ')
        .replace(MARKS, ''),
    )
  const own = plainOf(starts[i]!, i)
  const above: string[] = []
  let caption = ''
  for (let j = starts[i]! - 1; j >= Math.max(0, starts[i]! - CAPTION_REACH); j--) {
    const s = starts[j]!
    if (s >= 0) {
      above.unshift(plainOf(s, j))
      j = s
      continue
    }
    const text = plainOf(j, j)
    if (wordCount(text) >= 4) {
      caption = sentences(text).at(-1)!
      break
    }
  }
  const parts = /^Total\b/i.test(own)
    ? [...above.filter((r) => /\d/.test(r)).slice(-TOTAL_PARTS), own].join('; ')
    : own
  return clip(caption ? `${caption} … ${parts}` : parts)
}

const QUOTE_MAX = 1200

const clip = (text: string) =>
  text.length <= QUOTE_MAX ? text : `${text.slice(0, QUOTE_MAX - 1)}…`
