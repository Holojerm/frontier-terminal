import { and, eq, gt } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'

import { callCompany, curatedCalls } from '../server/calls/curated'
import {
  discoverHosted,
  FLAG_AFTER_DAYS,
  KIND_CALL_DOCUMENT_MISSING,
} from '../server/calls/discover'
import {
  CALL_FINDERS,
  fileKey,
  fillCall,
  namesCall,
  pageLinks,
  readFinderPage,
  type SoughtCall,
} from '../server/calls/finders'
import { syncCurated } from '../server/calls/ingest'
import { reportedQuarter } from '../server/calls/periods'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'

// The pages each finder reads, as each answered on 2026-12-10, cut to the lines
// that link a call file. Dell's and HPE's each list a transcript the hand list
// (curated/earnings-calls.json) didn't have that day.
const PAGES = {
  MSFT: fixtureText('fixtures/calls/msft-fy27-q1-event.htm'),
  AMD: fixtureText('fixtures/calls/amd-financial-results.htm'),
  DELL: fixtureText('fixtures/calls/dell-financial-results.htm'),
  HPE: fixtureText('fixtures/calls/hpe-quarterly-results.htm'),
  CORZ: fixtureText('fixtures/calls/corz-financial-results.htm'),
  AEP: fixtureText('fixtures/calls/aep-events.htm'),
  GEV: fixtureText('fixtures/calls/gev-investors.htm'),
} as const

const DELL_Q3 =
  'https://investors.delltechnologies.com/_assets/_1ba1d0f1eda64f9f8c4a7995ba1aef71/delltechnologies/db/3595/34778/webcast_transcript/Q3_FY27_Transcript.pdf'
const HPE_Q4 =
  'https://investors.hpe.com/~/media/Files/H/HP-Enterprise-IR/documents/q4-2026/q4-2026-earnings-transcript.pdf'
const AEP_Q3 = 'https://docs.aep.com/docs/newsroom/resources/earnings/2026-10/2026q3_conf_call.mp3'

const curatedOf = (ticker: string) =>
  curatedCalls.documents
    .filter((d) => d.ticker === ticker)
    .sort((a, b) => a.call_date.localeCompare(b.call_date))
const heldOf = (ticker: string, but?: string) =>
  new Set(
    curatedOf(ticker)
      .filter((d) => d.url !== but)
      .map((d) => fileKey(d.url)),
  )
const callOn = (ticker: string, filed: string): SoughtCall => {
  const q = reportedQuarter(callCompany(ticker).fy_end_month, filed)
  return { fiscal_year: q.fiscal_year, quarter: q.quarter!, filed }
}

describe('the finders', () => {
  it('match the newest file the hand list holds for each company', () => {
    for (const [ticker, finder] of Object.entries(CALL_FINDERS)) {
      const newest = curatedOf(ticker)
        .filter((d) => d.kind === finder.kind)
        .at(-1)!
      const call = callOn(ticker, newest.call_date)
      if (finder.link) expect(newest.url, ticker).toMatch(new RegExp(finder.link.source, 'i'))
      else expect(fillCall(finder.page, call), ticker).toBe(newest.url)
      expect(fillCall(finder.page, call), ticker).toBe(newest.page_url)
    }
  })

  it('tell which call a file on a results page belongs to from its name', () => {
    for (const [ticker, finder] of Object.entries(CALL_FINDERS)) {
      if (!finder.link) continue
      for (const d of curatedOf(ticker).filter((x) => x.call_date >= '2024-01-01')) {
        const call = callOn(ticker, d.call_date)
        expect(namesCall(d.url, call), d.url).toBe(true)
        const next = { ...call, quarter: (call.quarter % 4) + 1, filed: '2020-01-01' }
        expect(namesCall(d.url, next), d.url).toBe(false)
      }
    }
    // Words, an apostrophe year, a date a day after the filing.
    const amd =
      'https://d1io3yog0oux5.cloudfront.net/_x/amd/db/841/9223/webcast_transcript/AMD+Fiscal+Fourth+Quarter+and+Full+Year+2025+Financial+Results.pdf'
    expect(namesCall(amd, { fiscal_year: 2025, quarter: 4, filed: '2026-02-03' })).toBe(true)
    expect(namesCall('https://x.test/Q3%2726_Remarks.pdf', callOn('AMD', '2026-10-29'))).toBe(true)
    expect(
      namesCall('https://x.test/Transcript_4-30-26.pdf', {
        fiscal_year: 2026,
        quarter: 2,
        filed: '2026-04-29',
      }),
    ).toBe(false)
    expect(
      namesCall('https://x.test/call_04302026.pdf', {
        fiscal_year: 2026,
        quarter: 2,
        filed: '2026-04-29',
      }),
    ).toBe(true)
  })

  it('take the one new transcript on a results page that names the quarter', () => {
    const dell = readFinderPage(
      PAGES.DELL,
      CALL_FINDERS.DELL!,
      callOn('DELL', '2026-11-24'),
      heldOf('DELL'),
    )
    expect(dell.found).toEqual([DELL_Q3])
    // The same page read for another call: the new file is not that call's.
    const other = readFinderPage(
      PAGES.DELL,
      CALL_FINDERS.DELL!,
      callOn('DELL', '2027-02-25'),
      heldOf('DELL'),
    )
    expect(other.found).toEqual([])
    expect(other.note).toContain('none names the quarter')
    // HPE writes its links relative, and its page lists older files the hand list never held.
    const hpe = readFinderPage(
      PAGES.HPE,
      CALL_FINDERS.HPE!,
      callOn('HPE', '2026-12-03'),
      heldOf('HPE'),
    )
    expect(hpe.found).toEqual([HPE_Q4])
  })

  it('know a held file under a new address, and find nothing new on a page already read', () => {
    // Equisolve's hosts changed the hash in every address between the hand read and this capture.
    for (const ticker of ['AMD', 'CORZ'] as const) {
      const finder = CALL_FINDERS[ticker]!
      const links = pageLinks(PAGES[ticker], finder, finder.page)
      expect(links.length, ticker).toBeGreaterThan(0)
      expect(curatedOf(ticker).map((d) => d.url)).not.toContain(links[0])
      const newest = curatedOf(ticker).at(-1)!
      const reading = readFinderPage(
        PAGES[ticker],
        finder,
        callOn(ticker, newest.call_date),
        heldOf(ticker),
      )
      expect(reading, ticker).toEqual({ found: [], note: `${links.length} links, none new` })
    }
    expect(
      readFinderPage('<html></html>', CALL_FINDERS.AMD!, callOn('AMD', '2026-11-03'), new Set())
        .note,
    ).toBe('no link on the page matches the pattern')
  })

  it('find a replay in page data and a transcript named by its date', () => {
    const aep = CALL_FINDERS.AEP!
    const call = callOn('AEP', '2026-10-28')
    expect(readFinderPage(PAGES.AEP, aep, call, heldOf('AEP')).found).toEqual([])
    expect(readFinderPage(PAGES.AEP, aep, call, heldOf('AEP', AEP_Q3)).found).toEqual([AEP_Q3])
    const gev = curatedOf('GEV').at(-1)!
    expect(
      readFinderPage(
        PAGES.GEV,
        CALL_FINDERS.GEV!,
        callOn('GEV', gev.call_date),
        heldOf('GEV', gev.url),
      ).found,
    ).toEqual([gev.url])
    // The next quarter's call, before GE Vernova replaces the file: nothing to take.
    expect(
      readFinderPage(
        PAGES.GEV,
        CALL_FINDERS.GEV!,
        callOn('GEV', '2027-01-27'),
        heldOf('GEV', gev.url),
      ).found,
    ).toEqual([])
  })

  it('take an event page as the document once it links the transcript', () => {
    // Intel's terms bar automated reading: its remarks stay on the hand list.
    expect(CALL_FINDERS.INTC).toBeUndefined()
    // Microsoft's page is the transcript, once the page links one for the quarter.
    const msft = curatedOf('MSFT').at(-1)!
    const q1 = callOn('MSFT', msft.call_date)
    expect(
      readFinderPage(PAGES.MSFT, CALL_FINDERS.MSFT!, q1, heldOf('MSFT', msft.url)).found,
    ).toEqual([msft.url])
    const q2 = readFinderPage(
      PAGES.MSFT,
      CALL_FINDERS.MSFT!,
      callOn('MSFT', '2027-01-27'),
      heldOf('MSFT'),
    )
    expect(q2).toEqual({ found: [], note: 'the event page is up, the document is not on it yet' })
  })
})

const exhibit = (ticker: string, call_date: string) => {
  const c = callCompany(ticker)
  const q = reportedQuarter(c.fy_end_month, call_date)
  return {
    id: `exhibit-${ticker}-${call_date}`,
    ticker,
    call_date,
    period_label: 'x',
    fiscal_year: q.fiscal_year,
    fiscal_quarter: q.quarter!,
    kind: 'exhibit',
    url: `https://www.sec.gov/Archives/edgar/data/${ticker}/${call_date}/ex991.htm`,
    status: 'read',
    first_seen_at: `${call_date}T21:00:00Z`,
    source_url: 'https://www.sec.gov/',
    fetched_at: `${call_date}T21:00:00Z`,
  }
}

function depsAt(now: string, pages: Record<string, string | number>) {
  const asked: string[] = []
  return {
    asked,
    deps: {
      now: new Date(now),
      userAgent: () => 'test',
      fetch: (async (url: string | URL | Request) => {
        asked.push(String(url))
        const page = pages[String(url)]
        return typeof page === 'string'
          ? new Response(page)
          : new Response('no', { status: page ?? 404 })
      }) as typeof globalThis.fetch,
    },
  }
}

const missing = async () =>
  (await db.select().from(schema.opsEvents))
    .filter((e) => e.kind === KIND_CALL_DOCUMENT_MISSING)
    .map((e) => e.detail ?? '')

beforeEach(async () => {
  for (const t of [schema.callDocuments, schema.filedFactReads, schema.opsEvents]) {
    await db.delete(t)
  }
  await syncCurated(db, new Date('2026-11-21T09:00:00Z'))
})

describe('the hosted-document step', () => {
  it('finds a new call’s transcript on the company’s page, and reads the page once a day', async () => {
    await db.insert(schema.callDocuments).values(exhibit('DELL', '2026-11-24'))
    const { deps, asked } = depsAt('2026-11-25T14:07:00Z', {
      [CALL_FINDERS.DELL!.page]: PAGES.DELL,
    })
    expect(await discoverHosted(db, deps, 4)).toEqual({ found: 1, missing: 0 })
    const [doc] = await db
      .select()
      .from(schema.callDocuments)
      .where(eq(schema.callDocuments.url, DELL_Q3))
    expect(doc).toMatchObject({
      ticker: 'DELL',
      kind: 'transcript',
      status: 'pending',
      call_date: '2026-11-24',
      period_label: 'Q3 FY2027',
      fiscal_year: 2027,
      fiscal_quarter: 3,
      page_url: CALL_FINDERS.DELL!.page,
      source_url: DELL_Q3,
    })
    // The call has its document: nothing is asked for again.
    expect(await discoverHosted(db, deps, 4)).toEqual({ found: 0, missing: 0 })
    expect(asked).toEqual([CALL_FINDERS.DELL!.page])
    expect(await missing()).toEqual([])
  })

  it('does not look on the day of the filing, nor twice in a day while the file is not up', async () => {
    await db.insert(schema.callDocuments).values(exhibit('DELL', '2027-02-25'))
    const pages = { [CALL_FINDERS.DELL!.page]: PAGES.DELL }
    const sameDay = depsAt('2027-02-25T23:07:00Z', pages)
    await discoverHosted(db, sameDay.deps, 4)
    expect(sameDay.asked).toEqual([])
    const next = depsAt('2027-02-26T14:07:00Z', pages)
    expect((await discoverHosted(db, next.deps, 4)).found).toBe(0)
    await discoverHosted(db, { ...next.deps, now: new Date('2027-02-26T15:07:00Z') }, 4)
    expect(next.asked).toEqual([CALL_FINDERS.DELL!.page])
    const [read] = await db
      .select()
      .from(schema.filedFactReads)
      .where(
        and(
          eq(schema.filedFactReads.kind, 'call-discover'),
          eq(schema.filedFactReads.ticker, 'DELL'),
        ),
      )
    expect(read).toMatchObject({ status: 'unchanged', facts: 0 })
    expect(read!.detail).toContain('none names the quarter')
  })

  it('stores a found replay as a pending audio document, for the spend cap to pass', async () => {
    await db.delete(schema.callDocuments).where(eq(schema.callDocuments.url, AEP_Q3))
    await db.insert(schema.callDocuments).values(exhibit('AEP', '2026-10-28'))
    const { deps } = depsAt('2026-10-30T14:07:00Z', { [CALL_FINDERS.AEP!.page]: PAGES.AEP })
    expect((await discoverHosted(db, deps, 4)).found).toBe(1)
    const [doc] = await db
      .select()
      .from(schema.callDocuments)
      .where(eq(schema.callDocuments.url, AEP_Q3))
    expect(doc).toMatchObject({
      kind: 'audio',
      status: 'pending',
      produced_by: 'AssemblyAI',
      job_id: null,
      cost_usd: null,
    })
  })

  it('flags a call with no document after ten days, once, whoever adds its files', async () => {
    // Qualcomm's site is on Q4 Inc's platform (hand-listed); AMD's page refuses the reader here.
    await db
      .insert(schema.callDocuments)
      .values([exhibit('QCOM', '2027-02-03'), exhibit('AMD', '2027-02-02')])
    const early = depsAt('2027-02-10T14:07:00Z', { [CALL_FINDERS.AMD!.page]: 403 })
    await discoverHosted(db, early.deps, 4)
    expect((await missing()).filter((d) => /^(QCOM|AMD) /.test(d))).toEqual([])
    const late = depsAt(`2027-02-${3 + FLAG_AFTER_DAYS}T14:07:00Z`, {
      [CALL_FINDERS.AMD!.page]: 403,
    })
    await discoverHosted(db, late.deps, 4)
    await discoverHosted(db, { ...late.deps, now: new Date('2027-02-14T14:07:00Z') }, 4)
    const flagged = (await missing()).filter((d) => /^(QCOM|AMD) /.test(d)).sort()
    expect(flagged).toHaveLength(2)
    expect(flagged[0]).toContain('AMD Q4 2026: results were filed 2027-02-02 and no transcript')
    expect(flagged[0]).toContain(`${CALL_FINDERS.AMD!.page} (last: HTTP 403)`)
    expect(flagged[1]).toContain('QCOM Q1 FY2027: results were filed 2027-02-03')
    expect(flagged[1]).toContain('Its files are added by hand.')
    expect(flagged[1]).toContain(callCompany('QCOM').ir_url)
    // IREN's one transcript is an EDGAR exhibit, so IREN is not expected to post one.
    await db.insert(schema.callDocuments).values(exhibit('IREN', '2027-02-01'))
    await discoverHosted(db, { ...late.deps, now: new Date('2027-02-20T14:07:00Z') }, 4)
    expect((await missing()).filter((d) => d.startsWith('IREN'))).toEqual([])
  })

  it('flags a quarter long over with neither a filing nor a document held', async () => {
    // Without the files added since 2026-11-21, these four have none for the quarter that ended by October.
    await db.delete(schema.callDocuments).where(gt(schema.callDocuments.call_date, '2026-11-21'))
    const { deps, asked } = depsAt('2027-01-20T14:07:00Z', {})
    expect(await discoverHosted(db, deps, 4)).toEqual({ found: 0, missing: 4 })
    expect(asked).toEqual([])
    const flagged = (await missing()).sort()
    expect(flagged.map((d) => d.split(':')[0])).toEqual([
      'CIEN Q4 FY2026',
      'DELL Q3 FY2027',
      'HPE Q4 FY2026',
      'HUT Q3 2026',
    ])
    expect(flagged[3]).toContain('the quarter ended 2026-09-30')
    expect(await discoverHosted(db, deps, 4)).toEqual({ found: 0, missing: 0 })
  })
})
