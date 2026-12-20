// What the UI knows about each source beyond its rows: a label, a role, and the
// audit's caveat.
//
// Caveats are read from sources.yaml (which transcribes docs/source-audit.md),
// never retyped: a paraphrase would be a third copy that drifts. Only the
// label/role map is hand-kept, and layers/core/test/terminal-sources.test.ts
// fails when sources.yaml gains an include source the map lacks.
//
// Pure functions of the YAML text, so the same code runs in the Worker (a `raw:`
// import) and in the workerd suite (a `?raw` import). The reader is narrow, like
// layers/core/server/utils/pipeline-sources.ts, since a YAML dependency for one
// flat file isn't worth carrying.

import {
  SOURCE_RIGHTS,
  type LabId,
  type ProviderId,
  type SourceAxis,
  type SourceRights,
  type SourceRole,
} from '../../shared/types/common'
import { EMPTY, type GapLabel } from '../../shared/utils/empty-states'

export interface SourceLabel {
  label: string
  role: SourceRole
}

/** Human labels and roles per source id. Everything else comes from sources.yaml. */
export const SOURCE_LABELS: Readonly<Record<string, SourceLabel>> = {
  'openai-models-md': { label: 'OpenAI models.md', role: 'primary' },
  'openai-pricing-md': { label: 'OpenAI pricing.md', role: 'primary' },
  'anthropic-models-md': { label: 'Anthropic models overview.md', role: 'primary' },
  'anthropic-pricing-md': { label: 'Anthropic pricing.md', role: 'primary' },
  'xai-models-md': { label: 'xAI models.md', role: 'primary' },
  'meta-models-md': { label: 'Meta models.md', role: 'primary' },
  'meta-muse-wonder-md': { label: 'Meta Muse Wonder.md (availability)', role: 'join' },
  'meta-muse-spark-md': { label: 'Meta Muse Spark.md (availability)', role: 'join' },
  'meta-muse-ember-md': { label: 'Meta Muse Ember.md (availability)', role: 'join' },
  'meta-pricing-md': { label: 'Meta pricing and rate limits.md', role: 'primary' },
  'mistral-models-md': { label: 'Mistral models page', role: 'primary' },
  'mistral-pricing-md': { label: 'Mistral API pricing page', role: 'primary' },
  'deepseek-pricing-md': { label: 'DeepSeek models and pricing.md', role: 'primary' },
  'alibaba-pricing-html': {
    label: 'Alibaba Cloud Model Studio pricing (Singapore, international)',
    role: 'primary',
  },
  'alibaba-models-html': {
    label: 'Alibaba Cloud Model Studio recommended models',
    role: 'primary',
  },
  'moonshot-models-md': { label: 'Moonshot AI (Kimi) model list.md', role: 'primary' },
  'google-pricing-html': { label: 'Google Gemini API pricing', role: 'primary' },
  'google-models-md': { label: 'Google Gemini API models.md', role: 'primary' },
  'openrouter-models': { label: 'OpenRouter /api/v1/models', role: 'cross-check' },
  'openrouter-rankings-daily': { label: 'OpenRouter usage rankings (daily)', role: 'primary' },
  'openai-ashby': { label: 'OpenAI Ashby job board', role: 'primary' },
  'mistral-ashby': { label: 'Mistral Ashby job board', role: 'primary' },
  'google-careers': { label: 'Google careers feed (DeepMind roles only)', role: 'primary' },
  'anthropic-greenhouse': { label: 'Anthropic Greenhouse jobs', role: 'primary' },
  'anthropic-greenhouse-departments': {
    label: 'Anthropic Greenhouse departments',
    role: 'join',
  },
  'xai-greenhouse': { label: 'xAI Greenhouse jobs (retired board)', role: 'primary' },
  'xai-greenhouse-departments': {
    label: 'xAI Greenhouse departments (retired board)',
    role: 'join',
  },
  'xai-spacex-greenhouse': {
    label: 'SpaceX Greenhouse jobs (SpaceXSI roles only)',
    role: 'primary',
  },
  'xai-spacex-greenhouse-departments': { label: 'SpaceX Greenhouse departments', role: 'join' },
  'edgar-fts': { label: 'EDGAR full-text search for S-1s (“Anthropic”)', role: 'sec' },
  'edgar-fts-openai': { label: 'EDGAR full-text search for S-1s (“OpenAI”)', role: 'sec' },
  'edgar-submissions-spcx': { label: 'EDGAR submissions (SPCX, xAI’s parent)', role: 'sec' },
  'edgar-submissions-msft': { label: 'EDGAR submissions (MSFT)', role: 'sec' },
  'edgar-submissions-amzn': { label: 'EDGAR submissions (AMZN)', role: 'sec' },
  'edgar-submissions-nvda': { label: 'EDGAR submissions (NVDA)', role: 'sec' },
  'edgar-submissions-googl': { label: 'EDGAR submissions (GOOGL)', role: 'sec' },
  'edgar-submissions-meta': { label: 'EDGAR submissions (META)', role: 'sec' },
  'edgar-submissions-orcl': { label: 'EDGAR submissions (ORCL)', role: 'sec' },
  'edgar-submissions-baba': { label: 'EDGAR submissions (BABA, Qwen’s parent)', role: 'sec' },
  'edgar-companyfacts-spcx': {
    label: 'EDGAR XBRL company facts (SPCX, xAI’s parent)',
    role: 'sec',
  },
  'openai-status': { label: 'OpenAI status page incidents', role: 'status' },
  'openai-status-feed': {
    label: 'OpenAI status page incident history (RSS, for component names)',
    role: 'join',
  },
  'anthropic-status': { label: 'Anthropic (Claude) status page incidents', role: 'status' },
  'google-cloud-status': {
    label: 'Google Cloud status incidents (Gemini / Vertex AI only)',
    role: 'status',
  },
  'mistral-status': { label: 'Mistral status page incidents', role: 'status' },
  'deepseek-status': { label: 'DeepSeek status page incident history (RSS)', role: 'status' },
  'deepseek-status-atom': {
    label: 'DeepSeek status page incident history (Atom, for end times)',
    role: 'join',
  },
  'xai-status': { label: 'xAI status page incident history (RSS)', role: 'status' },
  'openai-misalignment-reports': {
    label: 'OpenAI misalignment reports and notices',
    role: 'primary',
  },
}

export const PROVIDER_DISPLAY: Readonly<Record<ProviderId, string>> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  xai: 'xAI',
  meta: 'Meta',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  alibaba: 'Alibaba',
  moonshot: 'Moonshot AI',
  other: 'Other',
}

/** The tracked labs, in the order every panel lists them. */
export const PROVIDER_ORDER = [
  'openai',
  'anthropic',
  'google',
  'xai',
  'meta',
  'mistral',
  'deepseek',
  'alibaba',
  'moonshot',
] as const

// Each per-axis map below names, for every lab, either the feed that backs
// it or the sources.yaml cut that says why none does. A lab with no feed
// reads as the audit's reason and never as a zero.

/**
 * A sources.yaml cut, and which of the four gap labels it states (DESIGN.md › Empty states
 * and gaps): Not covered (the default) where we don't read the axis for this lab, Not
 * disclosed where the lab publishes no such source, Not readable where it does and we can't
 * read it.
 */
export interface CutBacking {
  cut_id: string
  gap?: GapLabel
}

/** The gap label a cut states. */
export const cutGap = (backing: CutBacking): GapLabel => backing.gap ?? EMPTY.notCovered

/**
 * A lab's job board: `source_ids` is the board read now, its primary first, then its
 * join. `earlier` lists the boards it replaced, oldest first, when a lab's roles moved
 * to a board whose job ids did not carry over (hiringBoardAt).
 */
export type HiringBacking =
  | { source_ids: readonly string[]; earlier?: readonly (readonly string[])[] }
  | CutBacking

/** Which hiring feeds back each lab: the board first, then its join. */
export const HIRING_SOURCES: Readonly<Record<LabId, HiringBacking>> = {
  openai: { source_ids: ['openai-ashby'] },
  anthropic: { source_ids: ['anthropic-greenhouse', 'anthropic-greenhouse-departments'] },
  google: { source_ids: ['google-careers'] },
  // xAI's own board has answered 404 since 2026-12-01; its roles were reposted, under
  // new ids, on SpaceX's board, read for its SpaceXSI roles (sources.yaml).
  xai: {
    source_ids: ['xai-spacex-greenhouse', 'xai-spacex-greenhouse-departments'],
    earlier: [['xai-greenhouse', 'xai-greenhouse-departments']],
  },
  meta: { cut_id: 'meta-hiring' },
  mistral: { source_ids: ['mistral-ashby'] },
  // Meta forbids automated collection: we don't read it (Not covered).
  // DeepSeek publishes no board; Alibaba's and Moonshot's are drawn by scripts.
  deepseek: { cut_id: 'deepseek-hiring', gap: EMPTY.notDisclosed },
  alibaba: { cut_id: 'alibaba-hiring', gap: EMPTY.notReadable },
  moonshot: { cut_id: 'moonshot-hiring', gap: EMPTY.notReadable },
}

/** Every board a lab's roles have been read from, oldest first; none for a cut. */
export function hiringBoards(lab: LabId): (readonly string[])[] {
  const backing = HIRING_SOURCES[lab]
  return 'source_ids' in backing ? [...(backing.earlier ?? []), backing.source_ids] : []
}

/** The primary of every board of a lab that has changed boards: hiringBoardAt reads their first reads. */
export const switchedHiringPrimaries = (): string[] =>
  PROVIDER_ORDER.flatMap((lab) => {
    const boards = hiringBoards(lab)
    return boards.length > 1 ? boards.map((b) => b[0]!) : []
  })

/** The board that answers for a lab at an instant (hiringBoardAt). */
export interface HiringBoardAt {
  /** Its source ids, primary first. */
  source_ids: readonly string[]
  /** The board it replaced and the instant it took over; null when it replaced none we read. */
  replaced: { source_ids: readonly string[]; at: string } | null
  /** Every other board's source ids: their rows do not count at that instant. */
  excluded: string[]
}

/**
 * Which of a lab's boards answers at an instant: the newest one read by then, or the
 * newest of all when none was. `firstRead(primary)` is a board's first fetch, or null
 * when it had none by the instant asked about. A board takes over at its first
 * read, so the one before it answers until then and never after. The rows of a board
 * not in force are left out, neither closed nor opened: a move to a board whose job ids
 * did not carry over says nothing about hiring, so the series starts again there.
 */
export function hiringBoardAt(
  lab: LabId,
  firstRead: (primary: string) => string | null | undefined,
): HiringBoardAt | null {
  const boards = hiringBoards(lab)
  if (boards.length === 0) return null
  const read = boards.map((b) => firstRead(b[0]!) ?? null)
  const i = read.findLastIndex((at) => at !== null)
  const now = i === -1 ? boards.length - 1 : i
  const before = read.slice(0, now).findLastIndex((at) => at !== null)
  return {
    source_ids: boards[now]!,
    replaced: before === -1 ? null : { source_ids: boards[before]!, at: read[now]! },
    excluded: boards.filter((_, j) => j !== now).flat(),
  }
}

/** Which status feed backs each lab. */
export const INCIDENT_SOURCES: Readonly<Record<LabId, { source_id: string } | CutBacking>> = {
  openai: { source_id: 'openai-status' },
  anthropic: { source_id: 'anthropic-status' },
  google: { source_id: 'google-cloud-status' },
  xai: { source_id: 'xai-status' },
  // Meta's API reports only its current state, no history. Alibaba's page is drawn by
  // scripts. Moonshot's robots.txt disallows the only machine-readable path: not read.
  meta: { cut_id: 'meta-status', gap: EMPTY.notDisclosed },
  mistral: { source_id: 'mistral-status' },
  deepseek: { source_id: 'deepseek-status' },
  alibaba: { cut_id: 'alibaba-status', gap: EMPTY.notReadable },
  moonshot: { cut_id: 'moonshot-status' },
}

/** Which disclosure index backs each lab. */
// No lab but OpenAI publishes a disclosure index, except xAI, whose safety page answers
// a non-browser client with a challenge page, so we can't tell.
export const DISCLOSURE_SOURCES: Readonly<Record<LabId, { source_id: string } | CutBacking>> = {
  openai: { source_id: 'openai-misalignment-reports' },
  anthropic: { cut_id: 'anthropic-disclosures', gap: EMPTY.notDisclosed },
  google: { cut_id: 'google-disclosures', gap: EMPTY.notDisclosed },
  xai: { cut_id: 'xai-disclosures', gap: EMPTY.notReadable },
  meta: { cut_id: 'meta-disclosures', gap: EMPTY.notDisclosed },
  mistral: { cut_id: 'mistral-disclosures', gap: EMPTY.notDisclosed },
  deepseek: { cut_id: 'deepseek-disclosures', gap: EMPTY.notDisclosed },
  alibaba: { cut_id: 'alibaba-disclosures', gap: EMPTY.notDisclosed },
  moonshot: { cut_id: 'moonshot-disclosures', gap: EMPTY.notDisclosed },
}

export interface RegisteredSource {
  /** The key in sources.yaml. The manifest source_id differs for one entry
   * (`edgar-submissions` -> `edgar-submissions-spcx`); `sourceIdOf` maps it. */
  yaml_id: string
  source_id: string
  axis: SourceAxis
  provider: ProviderId | 'all'
  url: string
  verdict: string
  caveat: string | null
  /** Data license, where the source states one (the rankings feed: CC BY 4.0). */
  license: string | null
  /** Required citation template; `{meta.as_of}` is filled by the query that serves it. */
  citation: string | null
  /** The audit's terms and robots.txt reading; what is taken and how often. */
  terms: string | null
  rights: SourceRights | null
  /** The date it stopped being polled (sources.yaml `retired`); its stored rows still answer for before then. */
  retired: string | null
}

export interface CutSourceEntry {
  id: string
  verdict: string
  reason: string
}

/** A thesis recipe's audit entry (sources.yaml `recipe_sources`). */
export interface RecipeSourceEntry {
  recipe_id: string
  url: string | null
  verdict: string
  terms: string | null
  rights: SourceRights | null
  caveat: string | null
}

/** A source the track record queries per alert (sources.yaml `track_record_sources`). */
export interface TrackRecordSourceEntry {
  id: string
  url: string | null
  verdict: string
  terms: string | null
  rights: SourceRights | null
  caveat: string | null
}

export interface SourceRegistry {
  sources: RegisteredSource[]
  cuts: CutSourceEntry[]
  recipes: RecipeSourceEntry[]
  track_record: TrackRecordSourceEntry[]
}

// sources.yaml keys whose fixture id (the id every table row carries) is spelt
// differently. Joined on the fixture path in layers/core/server/utils/pipeline-sources.ts; here
// the fixture filename is enough to recover it.
function sourceIdOf(yamlId: string, fixture: string | null): string {
  const stem = fixture?.match(/\/([^/]+)\.[^./]+$/)?.[1]
  if (yamlId === 'edgar-submissions' && stem) return stem
  return yamlId
}

interface Block {
  id: string
  fields: Record<string, string | null>
}

/**
 * Parse one top-level block (`sources:`, `cut:`, `recipe_sources:`) into its
 * entries. Handles the file's three value shapes: a scalar on the key's line,
 * `null`, and a `>-` folded block whose continuation lines are indented deeper
 * than the key. Folding joins lines with one space, as YAML does for `>-` with
 * no blank lines (the file has none inside a caveat).
 */
function readBlock(lines: string[], name: string): Block[] {
  const start = lines.findIndex((l) => new RegExp(`^${name}:\\s*(#.*)?$`).test(l))
  if (start === -1) return []

  const blocks: Block[] = []
  let current: Block | null = null
  let folding: { key: string; parts: string[] } | null = null

  const flush = () => {
    if (current && folding) {
      current.fields[folding.key] = folding.parts.join(' ').trim() || null
    }
    folding = null
  }

  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!
    if (/^\S/.test(line)) break // next top-level key ends the block
    if (/^\s*(#.*)?$/.test(line)) continue

    const idMatch = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(#.*)?$/)
    if (idMatch) {
      flush()
      current = { id: idMatch[1]!, fields: {} }
      blocks.push(current)
      continue
    }
    if (!current) continue

    const kv = line.match(/^ {4}([A-Za-z_]+):\s*(.*?)\s*$/)
    if (kv) {
      flush()
      const key = kv[1]!
      const raw = kv[2]!.replace(/\s+#.*$/, '')
      if (raw === '>-' || raw === '>') {
        folding = { key, parts: [] }
      } else {
        current.fields[key] = raw === 'null' || raw === '' ? null : raw.replace(/^"(.*)"$/, '$1')
      }
      continue
    }
    if (folding && /^ {6,}\S/.test(line)) folding.parts.push(line.trim())
  }
  flush()
  return blocks
}

const AXES: readonly SourceAxis[] = [
  'pricing-catalog',
  'pricing-cross-check',
  'hiring',
  'sec',
  'revenue',
  'status',
  'disclosures',
  'demand-share',
]
const PROVIDERS: readonly (ProviderId | 'all')[] = [
  'openai',
  'anthropic',
  'google',
  'xai',
  'meta',
  'mistral',
  'deepseek',
  'alibaba',
  'moonshot',
  'other',
  'all',
]

function rightsOf(id: string, value: string | null | undefined): SourceRights | null {
  if (value == null) return null
  if (!(SOURCE_RIGHTS as readonly string[]).includes(value)) {
    throw new Error(`sources.yaml ${id}: unknown rights ${value}`)
  }
  return value as SourceRights
}

/** An archive read once to backfill history (sources.yaml `archive_sources`). */
export type ArchiveSourceEntry = TrackRecordSourceEntry

/** sources.yaml `archive_sources`: what a backfill read, under what terms. */
export function readArchiveSources(sourcesYaml: string): ArchiveSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'archive_sources').map((block) => ({
    id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    caveat: block.fields.caveats ?? null,
  }))
}

/** Where the identifier registry was read from (sources.yaml `identifier_sources`). */
export interface IdentifierSourceEntry extends TrackRecordSourceEntry {
  /** The licence the source states, verbatim, or null. */
  license: string | null
}

/** sources.yaml `identifier_sources`: who publishes each identifier, under what terms. */
export function readIdentifierSources(sourcesYaml: string): IdentifierSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'identifier_sources').map((block) => ({
    id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    license: block.fields.license ?? null,
    caveat: block.fields.caveats ?? null,
  }))
}

/** sources.yaml `power_site_sources`: the pages the power-site ties are read from, under what terms. */
export function readPowerSiteSources(sourcesYaml: string): ArchiveSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'power_site_sources').map((block) => ({
    id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    caveat: block.fields.caveats ?? null,
  }))
}

/** sources.yaml `credit_sources`: the filings and the Treasury curve the credit tables are read from. */
export function readCreditSources(sourcesYaml: string): ArchiveSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'credit_sources').map((block) => ({
    id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    caveat: block.fields.caveats ?? null,
  }))
}

/** sources.yaml `grid_load_sources`: EIA's and ERCOT's files behind /api/grid-load, under what terms. */
export function readGridLoadSources(sourcesYaml: string): ArchiveSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'grid_load_sources').map((block) => ({
    id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    caveat: block.fields.caveats ?? null,
  }))
}

/** sources.yaml `print_sources`: the feeds, pages and filings the hardware prints and their ties are read from. */
export function readPrintSources(sourcesYaml: string): IdentifierSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'print_sources').map((block) => ({
    id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    license: block.fields.license ?? null,
    caveat: block.fields.caveats ?? null,
  }))
}

/** sources.yaml `call_sources`: the hosts earnings-call documents and replays are read from, and AssemblyAI. */
export function readCallSources(sourcesYaml: string): ArchiveSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'call_sources').map((block) => ({
    id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    caveat: block.fields.caveats ?? null,
  }))
}

/** A listed company's job board, read or cut (sources.yaml `listed_hiring_sources`). */
export interface ListedHiringSourceEntry extends ArchiveSourceEntry {
  ticker: string
  company: string
  /** Why a board is not read, on a cut. */
  reason: string | null
}

/** sources.yaml `listed_hiring_sources`: every board looked at for /api/hiring/listed, with its verdict. */
export function readListedHiringSources(sourcesYaml: string): ListedHiringSourceEntry[] {
  return readBlock(sourcesYaml.split('\n'), 'listed_hiring_sources').map((block) => ({
    id: block.id,
    ticker: block.fields.ticker ?? '',
    company: block.fields.company ?? '',
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    caveat: block.fields.caveats ?? null,
    reason: block.fields.reason ?? null,
  }))
}

/** The registered sources no longer polled (sources.yaml `retired`). */
export const retiredSourceIds = (registry: SourceRegistry): Set<string> =>
  new Set(registry.sources.filter((s) => s.retired !== null).map((s) => s.source_id))

/** Every include source (retired ones too) and every deliberate cut, as sources.yaml states them. */
export function readSourceRegistry(sourcesYaml: string): SourceRegistry {
  const lines = sourcesYaml.split('\n')

  const sources: RegisteredSource[] = []
  for (const block of readBlock(lines, 'sources')) {
    const verdict = block.fields.verdict ?? ''
    if (!verdict.startsWith('include')) continue
    const axis = block.fields.axis
    const provider = block.fields.provider
    const url = block.fields.url
    if (!axis || !AXES.includes(axis as SourceAxis)) {
      throw new Error(`sources.yaml ${block.id}: unknown axis ${axis}`)
    }
    if (!provider || !PROVIDERS.includes(provider as ProviderId | 'all')) {
      throw new Error(`sources.yaml ${block.id}: unknown provider ${provider}`)
    }
    if (!url) throw new Error(`sources.yaml ${block.id}: no url`)
    sources.push({
      yaml_id: block.id,
      source_id: sourceIdOf(block.id, block.fields.fixture ?? null),
      axis: axis as SourceAxis,
      provider: provider as ProviderId | 'all',
      url,
      verdict,
      caveat: block.fields.caveats ?? null,
      license: block.fields.license ?? null,
      citation: block.fields.citation ?? null,
      terms: block.fields.terms ?? null,
      rights: rightsOf(block.id, block.fields.rights),
      retired: block.fields.retired ?? null,
    })
  }
  if (sources.length === 0) throw new Error('sources.yaml yielded zero include sources')

  const cuts: CutSourceEntry[] = readBlock(lines, 'cut').map((block) => ({
    id: block.id,
    verdict: block.fields.verdict ?? 'cut',
    reason: block.fields.reason ?? '',
  }))

  const recipes: RecipeSourceEntry[] = readBlock(lines, 'recipe_sources').map((block) => ({
    recipe_id: block.id,
    url: block.fields.url ?? null,
    verdict: block.fields.verdict ?? '',
    terms: block.fields.terms ?? null,
    rights: rightsOf(block.id, block.fields.rights),
    caveat: block.fields.caveats ?? null,
  }))

  const track_record: TrackRecordSourceEntry[] = readBlock(lines, 'track_record_sources').map(
    (block) => ({
      id: block.id,
      url: block.fields.url ?? null,
      verdict: block.fields.verdict ?? '',
      terms: block.fields.terms ?? null,
      rights: rightsOf(block.id, block.fields.rights),
      caveat: block.fields.caveats ?? null,
    }),
  )

  return { sources, cuts, recipes, track_record }
}

/** `anthropic-s-1-a-…` -> `S-1/A`: the form slug a registration key carries (parsers/sec/filing-index.ts). */
const registrationForm = (key: string) =>
  (key.match(/^[a-z]+-(s-1-a|s-1|424b4)-/)?.[1] ?? '').toUpperCase().replace(/-A$/, '/A')

const DERIVED_LABELS: readonly {
  prefix: string
  label: (key: string) => string
  role: SourceRole
}[] = [
  {
    prefix: 'edgar-submissions-',
    label: (k) => `EDGAR submissions (${k}, resolved filer)`,
    role: 'sec',
  },
  {
    prefix: 'xbrl-segment-',
    label: (k) =>
      `EDGAR XBRL segment facts (${k.split('-')[0]!.toUpperCase()} filing ${k.slice(-20)})`,
    role: 'sec',
  },
  {
    prefix: 'filing-index-',
    label: (k) => `EDGAR filing index (${k.split('-')[0]} ${registrationForm(k)}, ${k.slice(-20)})`,
    role: 'sec',
  },
  {
    prefix: 'prospectus-revenue-',
    label: (k) =>
      `${registrationForm(k)} statement of operations (${k.split('-')[0]}, ${k.slice(-20)})`,
    role: 'sec',
  },
  {
    prefix: 'edgar-companyfacts-',
    label: (k) => `EDGAR XBRL company facts (${k}, resolved filer)`,
    role: 'sec',
  },
  { prefix: 'openai-model-md-', label: (k) => `OpenAI model page (${k})`, role: 'primary' },
  { prefix: 'google-model-md-', label: (k) => `Google model page (${k})`, role: 'primary' },
  {
    prefix: 'openai-misalignment-report-',
    label: (k) => `OpenAI misalignment report page (${k})`,
    role: 'primary',
  },
]

/**
 * The registered source whose terms a derived template's fetches fall under:
 * the same host, read under the same terms (sources.yaml derived_sources).
 */
export const DERIVED_TERMS_FROM: Readonly<Record<string, string>> = {
  'edgar-submissions': 'edgar-submissions',
  'edgar-companyfacts': 'edgar-companyfacts-spcx',
  'xbrl-segment': 'edgar-submissions',
  'filing-index': 'edgar-submissions',
  'prospectus-revenue': 'edgar-submissions',
  'openai-model-md': 'openai-models-md',
  'google-model-md': 'google-models-md',
  'openai-misalignment-report': 'openai-misalignment-reports',
}

/** The template a derived source id came from, or null for a registered one. */
export function derivedTemplateOf(sourceId: string): string | null {
  if (SOURCE_LABELS[sourceId]) return null
  const d = DERIVED_LABELS.find((x) => sourceId.startsWith(x.prefix))
  return d ? d.prefix.slice(0, -1) : null
}

/** The label for a source id: registered, derived by template, or the id itself so an unlabeled source is still named. */
export function labelOf(sourceId: string): SourceLabel {
  const known = SOURCE_LABELS[sourceId]
  if (known) return known
  const d = DERIVED_LABELS.find((x) => sourceId.startsWith(x.prefix))
  if (d) return { label: d.label(sourceId.slice(d.prefix.length)), role: d.role }
  return { label: sourceId, role: 'primary' }
}

/** A hyperscaler filer whose XBRL facts the exposure series read (sources.yaml `filed_fact_sources`). */
export interface FiledFactSourceEntry {
  id: string
  ticker: string
  /** Company facts: every non-dimensional fact, with its accession. */
  url: string
  /** True when each 10-Q/10-K's own instance is read for the dimensional facts. */
  instances: boolean
  terms: string | null
  rights: SourceRights | null
  caveat: string | null
}

/** The `filed_fact_sources` block. Each url must name the CIK cik_whitelist holds for its ticker. */
export function readFiledFactSources(
  sourcesYaml: string,
  whitelist: ReadonlyMap<string, string | null>,
): (FiledFactSourceEntry & { cik: string })[] {
  return readBlock(sourcesYaml.split('\n'), 'filed_fact_sources').map((block) => {
    const ticker = block.fields.ticker
    const url = block.fields.url
    if (!ticker || !url) throw new Error(`sources.yaml ${block.id}: needs ticker and url`)
    const cik = whitelist.get(ticker)
    if (!cik) throw new Error(`sources.yaml ${block.id}: ${ticker} is not in cik_whitelist`)
    if (url !== `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`) {
      throw new Error(`sources.yaml ${block.id}: url does not name CIK ${cik}`)
    }
    return {
      id: block.id,
      ticker,
      cik,
      url,
      instances: block.fields.instances === 'true',
      terms: block.fields.terms ?? null,
      rights: rightsOf(block.id, block.fields.rights),
      caveat: block.fields.caveats ?? null,
    }
  })
}
