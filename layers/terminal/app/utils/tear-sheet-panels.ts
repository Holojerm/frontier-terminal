// The tear sheet's lab-page panels, cut to what fits on paper. A lab a dataset doesn't
// cover gets a stated gap, never a zero.

import { NOT_LOADED, absent, measured, type Measured } from '#layers/core/shared/utils/empty-states'
import { frontierPlace } from '#layers/models/shared/utils/frontier-place'

/** How many new SKUs the sheet lists, newest first; the rest are on the lab page. */
export const SHEET_RELEASES = 5

/** One model's new SKUs on one day: its tiers fold into one row, priced as a range. */
export interface SheetRelease {
  key: string
  date: string
  model: string
  /** The tier, how many tiers listed together ('9 tiers'), or 'Listed' for a price with no tier named. */
  tier: string
  /** The launch price, a range across tiers; a model listed with no price states why. */
  input: Measured<string>
  output: Measured<string>
  /** Set on the rows the sheet prints; the page's longer list credits `source` instead. */
  ref: number | null
  source: Prov
}

/** What the sheet reads from /api/releases: the lab's newest SKUs, and how many it has. */
export interface SheetReleasesInput {
  rows: ReleaseView[]
  total: number
  /** When we began reading this lab's pages (ReleasesData.lab_from), else the store's first read. */
  log_from: string | null
}

export interface SheetPanels {
  /** `rows` are the sheet's newest SHEET_RELEASES models, `all` every one the page lists. */
  releases: { rows: SheetRelease[]; all: SheetRelease[]; more: number; gap: SheetGap | null }
  /** Implied spend share, read beside the OpenRouter share. */
  spend: SheetFigure
  probes: SheetFigure
  disclosures: SheetFigure
  /** The newest model on Epoch's Capabilities Index against the closed frontier. */
  capability: SheetFigure
  /** The newest token volume the lab stated, on a call or its own site. */
  tokens: SheetFigure
  caveats: SheetCaveat[]
}

export interface PanelInputs {
  /** /api/releases, narrowed and capped by releasesInput. */
  releases?: SheetReleasesInput | null
  /** /api/spend narrowed to the lab; the rankings keep only their provenance. */
  spend?:
    | (Pick<SpendData, 'status' | 'window' | 'providers' | 'excluded' | 'caveat'> & {
        rankings: Pick<SpendData['rankings'], 'provenance'>
      })
    | null
  /** /api/probes?lab=, each day list cut to its newest complete day. */
  probes?: Pick<ProbesData, 'labs' | 'placement' | 'caveat'> | null
  /** /api/disclosures?lab=, without its entries. */
  disclosures?: Pick<DisclosuresData, 'providers'> | null
  /** /api/capability?lab=, its summary only. */
  capability?: Pick<CapabilityData, 'labs' | 'source' | 'caveat'> | null
  /** /api/token-claims?lab=, its company lines only. */
  tokens?: Pick<TokenClaimsData, 'companies' | 'caveat'> | null
}

type Cite = (prov: Prov, label: string) => number

const day = (iso: string) => dayStamp(iso)

/** The lab's SKUs, newest first, and how many it has. */
export function releasesInput(d: ReleasesData, lab: LabId): SheetReleasesInput {
  const rows = d.rows.filter((r) => r.provider === lab)
  return { rows, total: rows.length, log_from: d.lab_from?.[lab] ?? d.log_from }
}

/** The prices the tiers list, low to high; the SKU's own gap when none of them lists one. */
const priceSpan = (provider: string, xs: (number | null)[]): Measured<string> => {
  const ps = xs.filter((x): x is number => x !== null)
  return measured(ps.length ? null : skuPriceGap(provider), () => {
    const [low, high] = [Math.min(...ps), Math.max(...ps)]
    return low === high ? money(low) : `${money(low)}–${money(high)}`
  })
}

function releasesSection(display: string, input: SheetReleasesInput | null, cite: Cite) {
  // A model listed in nine tiers on one day is one release, not nine rows.
  const groups = new Map<string, ReleaseView[]>()
  for (const r of input?.rows ?? []) {
    const k = `${r.model_slug}|${day(r.first_seen_at)}`
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const all: SheetRelease[] = [...groups.values()].map((rs) => {
    const r = rs[0]!
    return {
      key: r.change_id,
      date: day(r.first_seen_at),
      model: r.model_slug,
      // 'Listed' is /releases' word for a price the page puts under no tier (release-models.ts).
      tier: rs.length > 1 ? `${rs.length} tiers` : r.tier ? tierLabel(r.tier) : 'Listed',
      input: priceSpan(r.provider, rs.map((x) => x.input_per_mtok)),
      output: priceSpan(r.provider, rs.map((x) => x.output_per_mtok)),
      ref: null,
      source: { source_url: r.source_url, fetched_at: r.fetched_at },
    }
  })
  const rows = all
    .slice(0, SHEET_RELEASES)
    .map((r) => ({ ...r, ref: cite(r.source, `${display} pricing`) }))
  const since = input?.log_from ? ` since we began reading its pages, ${day(input.log_from)}` : ''
  return {
    rows,
    all,
    more: all.length - rows.length,
    gap: rows.length
      ? null
      : {
          title: input?.log_from
            ? `No new SKU since ${day(input.log_from)}`
            : 'No new SKU since tracking began',
          reason: `No price page we read has listed a new ${display} SKU${since}. A model can ship before its API price is listed.`,
        },
  }
}

const SPEND_LABEL = 'Implied share of priced labs’ spend'

// Dollars are ordered by construction (input ≤ output price); a share is not, so sort both ends.
function span(a: number, b: number, f: (n: number) => string): string {
  const [low, high] = a <= b ? [a, b] : [b, a]
  return f(low) === f(high) ? f(low) : `${f(low)}–${f(high)}`
}

function spendFigure(
  lab: LabId,
  display: string,
  spend: PanelInputs['spend'],
  cite: Cite,
): SheetFigure {
  if (!spend) return gapFigure(SPEND_LABEL, absent('notReadable', NOT_LOADED))
  if (spend.status !== 'ok') return gapFigure(SPEND_LABEL, absent('notReadable'))
  const excluded = spend.excluded.find((e) => e.provider === lab)
  if (excluded) {
    return gapFigure(
      SPEND_LABEL,
      absent(
        UNREADABLE_PRICE_PAGES.includes(lab) ? 'notReadable' : 'notDisclosed',
        `${display}: ${excluded.reason.replace(/\.$/, '')}.`,
      ),
    )
  }
  const p = spend.providers.find((x) => x.provider === lab)
  const window = spend.window
    ? `${day(spend.window.from)} to ${day(spend.window.to)}`
    : 'the window'
  if (!p || p.tokens === 0) {
    // No row in the window is the top-50 cut, not zero spend (below-cut.ts).
    return gapFigure(SPEND_LABEL, {
      title: BELOW_CUT_GAP.title,
      reason: `${BELOW_CUT_REASON} Window: ${window}.`,
    })
  }
  if (p.share_low === null || p.share_high === null || p.priced_tokens === 0) {
    return gapFigure(
      SPEND_LABEL,
      absent(
        'notDisclosed',
        `No ${display} model on OpenRouter matched a SKU with a published price.`,
      ),
    )
  }
  // Each bound is the rankings' tokens times a list price, so both reads are footnoted.
  const ref = spend.rankings.provenance
    ? cite(spend.rankings.provenance, 'OpenRouter rankings')
    : null
  const prices = [
    ...new Set(
      p.models.flatMap((m) =>
        m.price_source_url && m.price_fetched_at
          ? [
              cite(
                { source_url: m.price_source_url, fetched_at: m.price_fetched_at },
                `${display} pricing`,
              ),
            ]
          : [],
      ),
    ),
  ].sort((a, b) => a - b)
  return {
    label: SPEND_LABEL,
    value: span(p.share_low, p.share_high, sharePct),
    delta: null,
    lines: [
      `${span(p.spend_low, p.spend_high, compactUsd)} at list prices, ${window}.`,
      `${sharePct(p.coverage)} of its tokens matched a priced SKU.`,
    ],
    gap: null,
    ref,
    refs: prices,
  }
}

const plural = (n: number, one: string) => `${count(n)} ${n === 1 ? one : `${one}s`}`

/**
 * Our hourly probes of the lab: how many were rate limited or failed over the trailing window,
 * then the speed line. The lab page, the sheet and compare all print this figure.
 */
export function probesFigure(
  display: string,
  probes: Pick<ProbesData, 'labs' | 'placement'> | null | undefined,
  lab: LabId,
  cite: Cite,
): SheetFigure {
  const label = 'Probes rate limited or failed'
  if (!probes) return gapFigure(label, absent('notReadable', NOT_LOADED))
  const row = probes.labs.find((l) => l.lab === lab)
  if (!row || row.status === 'not_probed')
    return gapFigure(label, absent('notCovered', row?.gap ?? null))
  if (row.status === 'waiting') return gapFigure(label, absent('notReadable', row.gap))
  // The current UTC day is still coming in, so the figure is the newest whole day.
  const d = row.days.find((x) => x.complete)
  if (!d) {
    return gapFigure(
      label,
      absent(
        'notReadable',
        row.other_series.length
          ? `Probes now leave from one place, in ${probes.placement.label}. A reading needs one complete UTC day from there. Earlier probes are kept apart.`
          : 'A reading needs one complete UTC day of probes. The first probes are in.',
      ),
    )
  }
  // The trailing window the lab page's probe table reads, so the two print one figure;
  // the newest complete day is its citation.
  const w = row.window
  const span = w ? `last ${plural(w.days, 'day')}` : day(d.day)
  if (!w || w.strained_share === null)
    return gapFigure(
      `${label}, ${span}`,
      absent('notReadable', 'No probe in the window was counted.'),
    )
  const model = d.model.slice(d.model.indexOf('/') + 1)
  const speed = probeSpeedLine(w)
  // The count leads: a share of 0.0% reads as no reading at all. The speed is its own line, so
  // its change never reads as a change in the count.
  return {
    label: `${label}, ${span}`,
    value: `${count(w.rate_limited + w.failed)} of ${count(w.probes)}`,
    delta: null,
    lines: [
      ...(speed ? [speed] : []),
      `${count(w.rate_limited)} rate limited, ${count(w.failed)} failed, of hourly probes of ${model}.`,
    ],
    gap: null,
    ref: cite(d, `Our hourly probes of ${display}`),
  }
}

function disclosuresFigure(
  display: string,
  data: PanelInputs['disclosures'],
  lab: LabId,
  cite: Cite,
): SheetFigure {
  const label = 'Misalignment reports on its own index'
  const p = data?.providers.find((x) => x.provider === lab)
  if (!p || p.feed !== 'ok') return gapFigure(label, feedFigureGap('disclosures', p))
  const source = p.sources[0] ?? null
  const median = p.median_days_to_disclosure
  return {
    label,
    value: count(p.reports),
    delta: null,
    lines: [
      `And ${count(p.notices)} ${p.notices === 1 ? 'notice' : 'notices'}.`,
      median === null
        ? 'No report prints both its discovery and publication dates.'
        : `Median ${trimmed(median)} days from discovery to publication, over ${count(p.timed_reports)} ${p.timed_reports === 1 ? 'report' : 'reports'}.`,
    ],
    gap: null,
    ref: source ? cite(source, source.label || `${display} disclosures`) : null,
  }
}

/**
 * The lab's newest model on Epoch's Capabilities Index (the best of them when several shipped
 * that day), against the closed frontier. The lab page, the sheet and compare all print this.
 */
export function capabilityFigure(
  data: Pick<CapabilityData, 'labs' | 'source'> | null | undefined,
  lab: LabId,
  cite: Cite,
): SheetFigure {
  const label = 'Newest model, Epoch Capabilities Index'
  if (!data) return gapFigure(label, absent('notReadable', NOT_LOADED))
  if (!data.source) return gapFigure(label, absent('notReadable'))
  const own = data.labs.find((l) => l.lab === lab)
  if (!own) {
    return gapFigure(
      label,
      absent('notDisclosed', 'Epoch’s Capabilities Index scores no model of this lab yet.'),
    )
  }
  const n = own.newest
  const lines = [
    `${n.model}, released ${day(n.released)}.`,
    n.frontier
      ? `${frontierPlace(n.position, 'long')} (${n.frontier.model}, ${grouped(n.frontier.eci, 1)}).`
      : `${frontierPlace(n.position, 'long')}.`,
  ]
  if (own.best.model !== n.model) {
    lines.push(`Best: ${own.best.model}, ${grouped(own.best.eci, 1)}.`)
  }
  return {
    label,
    value: grouped(n.eci, 1),
    delta: null,
    lines,
    gap: null,
    ref: cite(data.source, data.source.label),
  }
}

function tokensFigure(data: PanelInputs['tokens'], cite: Cite): SheetFigure {
  const label = 'Stated token volume'
  const own = data?.companies[0]
  if (!own)
    return gapFigure(
      label,
      absent('notDisclosed', 'The lab states no token volume on its own calls or pages.'),
    )
  const c = own.latest
  return {
    label,
    // The unit and the date ride on the figure: a bare "15.0B" says neither.
    value: `${compactTokens(c.tokens)} ${TOKEN_PER_TEXT[c.per]}`,
    delta: monthYear(c.stated_on),
    lines: [`${tokenClaimText(c)}, stated ${day(c.stated_on)} by ${c.company}.`, `“${c.quote}”`],
    gap: null,
    ref: cite(c, `${c.company}, ${c.origin === 'call' ? 'earnings call' : 'own site'}`),
  }
}

/** The lab-page panels for one lab, citing into the sheet's one source list. */
export function buildLabPanels(
  lab: LabId,
  display: string,
  input: PanelInputs,
  cite: Cite,
): SheetPanels {
  const caveats: SheetCaveat[] = []
  const releases = releasesSection(display, input.releases ?? null, cite)
  const spend = spendFigure(lab, display, input.spend, cite)
  if (input.spend && spend.value !== null) {
    caveats.push({ label: 'Implied spend', text: input.spend.caveat })
  }
  const probes = probesFigure(display, input.probes, lab, cite)
  if (input.probes && probes.value !== null) {
    caveats.push({ label: 'Probes', text: input.probes.caveat })
  }
  const disclosures = disclosuresFigure(display, input.disclosures, lab, cite)
  const own = input.disclosures?.providers.find((p) => p.provider === lab)
  if (disclosures.value !== null && own?.caveat) {
    caveats.push({ label: 'Disclosures', text: own.caveat })
  }
  const capability = capabilityFigure(input.capability, lab, cite)
  if (input.capability && capability.value !== null) {
    caveats.push({ label: 'Capability', text: input.capability.caveat })
  }
  const tokens = tokensFigure(input.tokens, cite)
  if (input.tokens && tokens.value !== null) {
    caveats.push({ label: 'Token volume', text: input.tokens.caveat })
  }
  return { releases, spend, probes, disclosures, capability, tokens, caveats }
}
