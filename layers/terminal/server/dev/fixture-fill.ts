// Fill a store from the committed fixtures, offline, each source answered from fixtures/
// by URL. dev:fixtures, test/server/fill.ts (the browser suites) and fixture-fill.test.ts
// share it, so a page that would sweep empty in the browser suites fails a unit test first.

import { runFiledFacts, type FiledFactsReport } from '../../../companies/server/exposure/ingest'
import type { FetchOutcome, SourceFetcher } from '#layers/core/server/utils/pipeline-fetch'
import type { RawReader, RawStore } from '#layers/core/server/utils/pipeline-raw'
import type { LockRetry, LockStore } from '#layers/core/server/utils/pipeline-lock'
import {
  manifestFixtures,
  type ManifestFixture,
} from '#layers/core/server/utils/fixture-provenance'
import { runPoll, type PollOutcome } from '#layers/core/server/pipeline/poll'
import type { FetchSource } from '#layers/core/server/utils/pipeline-sources'
import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { runPowerSiteReads, type PowerReadReport } from '#layers/compute/server/power/ingest'
import { runPrintReads, type PrintReadReport } from '#layers/compute/server/prints/ingest'
import { runCreditReads, type CreditReadReport } from '#layers/credit/server/ingest'
import { runObligationReads, type ObligationReadReport } from '#layers/credit/server/obligations'
import { runCashFlowReads, type CashFlowReadReport } from '#layers/credit/server/cash-flow'
import { runFormDReads, type FormDReadReport } from '#layers/credit/server/form-d'
import { runSpvReads, type SpvReadReport } from '#layers/credit/server/spv-reads'
import { SPV_VEHICLES } from '#layers/credit/server/spv'
import { runRaiseReads, type RaiseReadReport } from '#layers/credit/server/raises'
import {
  runSupplierReads,
  type SupplierReadReport,
} from '../../../companies/server/suppliers/ingest'
import { evaluateTheses } from '../../../theses/server/theses/evaluate'
import { runRecipes } from '../../../core/server/recipes/run'

/** A source with no committed fixture answers like a 404: the run records it as absent. */
const NO_FIXTURE: FetchOutcome = { ok: false, status: 404, detail: 'no fixture for this URL' }

/**
 * The committed edgar-fts capture (2026-08-25) predates Anthropic's S-1, so no
 * lab resolves from it and nothing derives a prospectus. The fill answers the
 * feed from the capture taken after the filing; the parser tests keep the
 * older one.
 */
const LATER_CAPTURE: Readonly<Record<string, string>> = { 'edgar-fts': 'edgar-fts-anthropic-s-1' }

/**
 * What the filed-facts reader is answered from. Its submissions feeds share a
 * URL with the poll's (fixtures/sec/), which were captured before the 10-Qs
 * these instances come from and list filings no instance is committed for.
 */
const FILED_FACT_DIRS = ['fixtures/filed-facts/', 'fixtures/guidance/']

/**
 * The polls, in order. A derived source exists only once the row naming it is
 * stored, so a lab's prospectus takes four: edgar-fts resolves the filer, the
 * next survey reads its submissions feed, the next filings tick each filing's
 * index page, and the one after that the document. The fast tick holds the
 * status feeds, so /incidents is empty without it.
 */
const POLLS = ['survey', 'fast', 'careers', 'filings', 'survey', 'filings', 'filings'] as const

type Choose = (
  candidates: readonly ManifestFixture[],
  source: FetchSource,
) => ManifestFixture | null

/** Several fixtures can share a URL: the one captured for this source id wins, else the last one the manifest lists. */
const forPoll: Choose = (candidates, source) =>
  candidates.find((f) => f.source_id === LATER_CAPTURE[source.source_id]) ??
  candidates.find((f) => f.source_id === source.source_id) ??
  candidates.at(-1) ??
  null

const forFiledFacts: Choose = (candidates) =>
  candidates.find((f) => FILED_FACT_DIRS.some((dir) => f.path.startsWith(dir))) ?? null

/** A recipe that finds a filer’s newest instance through its submissions feed needs the feed that lists it. */
const forRecipes: Choose = (candidates, source) =>
  candidates.find((f) => f.source_id === source.source_id) ??
  forFiledFacts(candidates, source) ??
  candidates.at(-1) ??
  null

interface FixtureFillDeps {
  db: PipelineDb
  raw: RawStore
  /** Reads back what `raw` stored (FiledFactsDeps.readRaw). */
  readRaw: RawReader
  lock: LockStore
  sourcesYaml: string
  /** Text of a committed file by repo-relative path. */
  read: (path: string) => string | Promise<string>
  now?: () => Date
  /** Tests only, as on PollDeps. */
  surveyLockRetry?: LockRetry
}

export interface FixtureFillReport {
  polls: PollOutcome[]
  filed_facts: FiledFactsReport
  /** The hand-read rows seeded; no supplier filing has a fixture, so none is read. */
  suppliers: SupplierReadReport
  recipes: number
  /** The hand-read rows seeded; no site search has a fixture, so no filing is read. */
  power: PowerReadReport
  /** The exchange feed, Accton’s page, the three committed TSMC 6-Ks and the four KCS releases. */
  prints: PrintReadReport
  /** The committed term sheets and 8-K releases (fixtures/credit/), found by a search built from them. */
  credit: CreditReadReport
  /** The committed 10-Qs (fixtures/credit/obligations/), listed by feeds built from them. */
  obligations: ObligationReadReport
  /** The committed 8-Ks and prospectus supplements (fixtures/credit/raises/), listed by feeds built from them. */
  raises: RaiseReadReport
  /** The committed 10-Qs' cash-flow statements and at-the-market sales (fixtures/credit/cash-flow/, atm-sales/). */
  financing: CashFlowReadReport
  /** The committed Form D notices of the private companies (fixtures/credit/form-d/). */
  form_d: FormDReadReport
  spv: SpvReadReport
  theses: Awaited<ReturnType<typeof evaluateTheses>>
}

/**
 * A source whose query carries the run's dates (Radar's trailing year) never asks for the URL
 * its fixture was captured at: the capture under its own id on the same path answers.
 */
function datedCapture(source: FetchSource): ManifestFixture[] {
  const path = (url: string) => url.split('?')[0]
  return manifestFixtures.filter(
    (f) => f.source_id === source.source_id && path(f.source_url) === path(source.url),
  )
}

function fixtureFetcher(read: FixtureFillDeps['read'], pick: Choose): SourceFetcher {
  const byUrl = new Map<string, ManifestFixture[]>()
  for (const f of manifestFixtures) byUrl.set(f.source_url, [...(byUrl.get(f.source_url) ?? []), f])
  return async (source) => {
    const fixture = pick(byUrl.get(source.url) ?? datedCapture(source), source)
    if (!fixture) return NO_FIXTURE
    const text = await read(fixture.path)
    return { ok: true, status: 200, text, bytes: text.length }
  }
}

/**
 * EDGAR submissions feeds answered from the committed 10-Qs under fixtures/credit/obligations/:
 * each company's feed lists its own, filed (for this fill) on the period date in the file
 * name. Everything else is answered by URL.
 */
function obligationsFetcher(read: FixtureFillDeps['read']): SourceFetcher {
  const byUrl = fixtureFetcher(read, forPoll)
  const filings = manifestFixtures.filter(
    (f) => f.path.startsWith('fixtures/credit/obligations/') && f.path.endsWith('.html'),
  )
  return async (source) => {
    const cik = /^https:\/\/data\.sec\.gov\/submissions\/CIK(\d{10})\.json$/.exec(source.url)?.[1]
    if (!cik) return byUrl(source)
    const recent = {
      form: [],
      accessionNumber: [],
      filingDate: [],
      reportDate: [],
      primaryDocument: [],
    } as Record<string, string[]>
    for (const f of filings) {
      const m = /edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/([^/]+)$/.exec(f.source_url)
      const date = /(\d{4}-\d{2}-\d{2})/.exec(f.path)?.[1]
      if (!m || !date || Number(m[1]) !== Number(cik)) continue
      recent.form!.push('10-Q')
      recent.accessionNumber!.push(`${m[2]}-${m[3]}-${m[4]}`)
      recent.filingDate!.push(date)
      recent.reportDate!.push(date)
      recent.primaryDocument!.push(m[5]!)
    }
    const text = JSON.stringify({ cik, filings: { recent } })
    return { ok: true, status: 200, text, bytes: text.length }
  }
}

/**
 * EDGAR submissions feeds answered from the committed raise filings under
 * fixtures/credit/raises/: each company's feed lists one row per accession, filed on the date
 * in the file name, an 8-K with Item 2.03 or 3.02, or the 424B its name says. A supplement
 * whose fee exhibit is committed lists that as its primary document, so the fill reads the
 * prospectus through the committed index page, as EDGAR serves it. Everything else is
 * answered by URL.
 */
function raisesFetcher(read: FixtureFillDeps['read']): SourceFetcher {
  const byUrl = fixtureFetcher(read, forPoll)
  const rows = new Map<
    string,
    { cik: number; form: string; items: string; date: string; primary: string; fees: boolean }
  >()
  for (const f of manifestFixtures) {
    if (!f.path.startsWith('fixtures/credit/raises/') || f.path.includes('-index-')) continue
    // A 6-K is read through its filing index, which isn't committed: its parser has its own tests.
    if (f.path.includes('-6-k-')) continue
    const m = /edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/([^/]+)$/.exec(f.source_url)
    const date = /(\d{4}-\d{2}-\d{2})/.exec(f.path)?.[1]
    if (!m || !date) continue
    const accession = `${m[2]}-${m[3]}-${m[4]}`
    const fees = f.path.includes('-fees-')
    if (rows.get(accession)?.fees) continue
    const form = /-(424b\d)-/.exec(f.path)?.[1]?.toUpperCase() ?? '8-K'
    rows.set(accession, {
      cik: Number(m[1]),
      form,
      items:
        form !== '8-K' ? '' : f.path.includes('-placement-') ? '3.02,7.01,9.01' : '1.01,2.03,9.01',
      date,
      primary: m[5]!,
      fees,
    })
  }
  return async (source) => {
    const cik = /^https:\/\/data\.sec\.gov\/submissions\/CIK(\d{10})\.json$/.exec(source.url)?.[1]
    if (!cik) return byUrl(source)
    const recent = {
      form: [],
      accessionNumber: [],
      filingDate: [],
      primaryDocument: [],
      items: [],
    } as Record<string, string[]>
    for (const [accession, r] of rows) {
      if (r.cik !== Number(cik)) continue
      recent.form!.push(r.form)
      recent.accessionNumber!.push(accession)
      recent.filingDate!.push(r.date)
      recent.primaryDocument!.push(r.primary)
      recent.items!.push(r.items)
    }
    const text = JSON.stringify({ cik, filings: { recent } })
    return { ok: true, status: 200, text, bytes: text.length }
  }
}

/**
 * EDGAR submissions feeds answered from the committed periodic reports under
 * fixtures/credit/cash-flow/ and fixtures/credit/atm-sales/: a company's feed lists each report
 * whose primary document is committed, filed on the date in its file name. The summary, the
 * statement and the primary document are answered by URL.
 */
function cashFlowFetcher(read: FixtureFillDeps['read']): SourceFetcher {
  const byUrl = fixtureFetcher(read, forPoll)
  const docs = manifestFixtures.filter((f) => f.path.startsWith('fixtures/credit/atm-sales/'))
  return async (source) => {
    const cik = /^https:\/\/data\.sec\.gov\/submissions\/CIK(\d{10})\.json$/.exec(source.url)?.[1]
    if (!cik) return byUrl(source)
    const recent = {
      form: [],
      accessionNumber: [],
      filingDate: [],
      reportDate: [],
      primaryDocument: [],
    } as Record<string, string[]>
    for (const f of docs) {
      const m = /edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/([^/]+)$/.exec(f.source_url)
      const date = /(\d{4}-\d{2}-\d{2})/.exec(f.path)?.[1]
      const form = /-(10-q|10-k|20-f)-/.exec(f.path)?.[1]?.toUpperCase()
      if (!m || !date || !form || Number(m[1]) !== Number(cik)) continue
      recent.form!.push(form)
      recent.accessionNumber!.push(`${m[2]}-${m[3]}-${m[4]}`)
      recent.filingDate!.push(date)
      recent.reportDate!.push(date)
      recent.primaryDocument!.push(m[5]!)
    }
    const text = JSON.stringify({ cik, filings: { recent } })
    return { ok: true, status: 200, text, bytes: text.length }
  }
}

/**
 * EDGAR submissions feeds answered from the committed Form D notices under
 * fixtures/credit/form-d/: a filer's feed lists each, a D or D/A as its file name says, filed
 * on the date in it. The notice itself is answered by URL.
 */
function formDFetcher(read: FixtureFillDeps['read']): SourceFetcher {
  const byUrl = fixtureFetcher(read, forPoll)
  const notices = manifestFixtures.filter((f) => f.path.startsWith('fixtures/credit/form-d/'))
  return async (source) => {
    const cik = /^https:\/\/data\.sec\.gov\/submissions\/CIK(\d{10})\.json$/.exec(source.url)?.[1]
    if (!cik) return byUrl(source)
    const recent = {
      form: [],
      accessionNumber: [],
      filingDate: [],
      reportDate: [],
      primaryDocument: [],
    } as Record<string, string[]>
    for (const f of notices) {
      const m = /edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/primary_doc\.xml$/.exec(f.source_url)
      const date = /(\d{4}-\d{2}-\d{2})/.exec(f.path)?.[1]
      if (!m || !date || Number(m[1]) !== Number(cik)) continue
      recent.form!.push(f.path.includes('-d-a-') ? 'D/A' : 'D')
      recent.accessionNumber!.push(`${m[2]}-${m[3]}-${m[4]}`)
      recent.filingDate!.push(date)
      recent.reportDate!.push('')
      recent.primaryDocument!.push('xslFormDX01/primary_doc.xml')
    }
    const text = JSON.stringify({ cik, filings: { recent } })
    return { ok: true, status: 200, text, bytes: text.length }
  }
}

/**
 * A campus vehicle's search for its holders' N-PORT reports, answered by the committed search
 * (fixtures/credit/spv/efts-<vehicle>-nport.json) whatever its dates; the reports by URL.
 */
function spvFetcher(read: FixtureFillDeps['read']): SourceFetcher {
  const byUrl = fixtureFetcher(read, forPoll)
  const searches = manifestFixtures.filter(
    (f) => f.path.startsWith('fixtures/credit/spv/efts-') && f.path.endsWith('-nport.json'),
  )
  return async (source) => {
    if (!source.url.startsWith('https://efts.sec.gov/')) return byUrl(source)
    const q = new URL(source.url).searchParams.get('q')
    const v = SPV_VEHICLES.find((x) => q === `"${x.search}"`)
    const f = v && searches.find((x) => x.path === `fixtures/credit/spv/efts-${v.id}-nport.json`)
    if (!f) return { ok: false, status: 404, detail: 'HTTP 404' }
    const text = await read(f.path)
    return { ok: true, status: 200, text, bytes: text.length }
  }
}

/**
 * EDGAR full-text search answered from the committed credit filings: a term-sheet search
 * lists every Form FWP under fixtures/credit/, a pricing-release search every 8-K exhibit,
 * each dated by the date in its file name. Everything else is answered by URL.
 */
function creditFetcher(read: FixtureFillDeps['read']): SourceFetcher {
  const byUrl = fixtureFetcher(read, forPoll)
  const credit = manifestFixtures.filter((f) => f.path.startsWith('fixtures/credit/'))
  const hit = (f: ManifestFixture, form: string, file_type: string) => {
    const m = /edgar\/data\/(\d+)\/(\d{10})(\d{2})(\d{6})\/([^/]+)$/.exec(f.source_url)
    const date = /(\d{4}-\d{2}-\d{2})/.exec(f.path)?.[1]
    if (!m || !date) return null
    const [, cik, a, b, c, file] = m
    return {
      _id: `${a}-${b}-${c}:${file}`,
      _source: {
        ciks: [cik!.padStart(10, '0')],
        display_names: [`CIK ${cik}`],
        form,
        file_type,
        file_date: date,
      },
    }
  }
  const answer = (hits: unknown[]) => {
    const text = JSON.stringify({ hits: { total: { value: hits.length }, hits } })
    return { ok: true as const, status: 200, text, bytes: text.length }
  }
  return async (source) => {
    if (!source.url.startsWith('https://efts.sec.gov/')) return byUrl(source)
    if (source.url.includes('from=')) return answer([])
    if (source.url.includes('forms=FWP&ciks=')) {
      return answer(
        credit
          .filter((f) => f.path.includes('-fwp-'))
          .map((f) => hit(f, 'FWP', 'FWP'))
          .filter(Boolean),
      )
    }
    if (source.url.includes('forms=8-K,6-K')) {
      return answer(
        credit
          .filter((f) => f.path.includes('-8k-'))
          .map((f) => hit(f, '8-K', 'EX-99.1'))
          .filter(Boolean),
      )
    }
    return answer([])
  }
}

export async function fillFromFixtures(deps: FixtureFillDeps): Promise<FixtureFillReport> {
  const { db, raw, lock, sourcesYaml, surveyLockRetry } = deps
  const now = deps.now ?? (() => new Date())
  const fetcher = fixtureFetcher(deps.read, forPoll)
  const polls: PollOutcome[] = []
  for (const scope of POLLS) {
    polls.push(await runPoll(scope, { db, raw, lock, fetcher, sourcesYaml, now, surveyLockRetry }))
  }
  const filed_facts = await runFiledFacts(db, {
    raw,
    readRaw: deps.readRaw,
    fetcher: fixtureFetcher(deps.read, forFiledFacts),
    now: now(),
    sourcesYaml,
  })
  const suppliers = await runSupplierReads(db, {
    raw,
    fetcher: fixtureFetcher(deps.read, forPoll),
    now: now(),
  })
  const recipes = await runRecipes(db, {
    raw,
    fetcher: fixtureFetcher(deps.read, forRecipes),
    now,
  })
  const power = await runPowerSiteReads(db, {
    raw,
    fetcher: fixtureFetcher(deps.read, forPoll),
    now: now(),
  })
  const prints = await runPrintReads(db, {
    raw,
    fetcher: fixtureFetcher(deps.read, forPoll),
    now: now(),
  })
  const credit = await runCreditReads(db, {
    raw,
    fetcher: creditFetcher(deps.read),
    now: now(),
    trackedPerRun: 50,
    sweep: false,
  })
  const obligations = await runObligationReads(db, {
    raw,
    fetcher: obligationsFetcher(deps.read),
    now: now(),
    allFeeds: true,
    filingsPerRun: 50,
  })
  const raises = await runRaiseReads(db, {
    raw,
    fetcher: raisesFetcher(deps.read),
    now: now(),
    allFeeds: true,
    filingsPerRun: 50,
  })
  const financing = await runCashFlowReads(db, {
    raw,
    fetcher: cashFlowFetcher(deps.read),
    now: now(),
    allFeeds: true,
    filingsPerRun: 50,
  })
  const form_d = await runFormDReads(db, {
    raw,
    fetcher: formDFetcher(deps.read),
    now: now(),
    filingsPerRun: 50,
  })
  const spv = await runSpvReads(db, {
    raw,
    fetcher: spvFetcher(deps.read),
    now: now(),
    searchAll: true,
    reportsPerRun: 50,
  })
  const theses = await evaluateTheses(db, { sourcesYaml, now })
  return {
    polls,
    filed_facts,
    suppliers,
    recipes: recipes.length,
    power,
    prints,
    credit,
    obligations,
    raises,
    financing,
    form_d,
    spv,
    theses,
  }
}
