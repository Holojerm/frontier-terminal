import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  actualFor,
  parseCompanyConcept,
  revenueOf,
  score,
  unscorable,
  type ConceptFact,
} from '../server/calls/actuals'
import {
  BACKFILL_SPEND_CAP_USD,
  costOf,
  keytermsFor,
  spendBasis,
  mp3Kbps,
  parseSentences,
  refusalOf,
  speakerMapping,
  MONTHLY_SPEND_CAP_USD,
  transcriptRequest,
} from '../server/calls/assemblyai'
import { CALL_TICKERS, callCompany, curatedCalls } from '../server/calls/curated'
import {
  BACKFILL_SINCE,
  earningsExhibits,
  earningsFilings,
  olderPages,
  pageFilings,
} from '../server/calls/edgar'
import {
  everyAmount,
  extractStatements,
  firstAmount,
  quoteOf,
  QUOTE_MAX_WORDS,
} from '../server/calls/extract'
import {
  assemblySpend,
  discoverExhibits,
  KIND_ASSEMBLYAI_CREDITS,
  LISTED_ROWS_PER_STATEMENT,
  listFilings,
  readConcepts,
  readFilingIndexes,
  readTextDocuments,
  resolveStatements,
  runAudio,
  settleDocument,
  syncCurated,
  type CallDeps,
  upsertListed,
} from '../server/calls/ingest'
import { fiscalPeriod, nextQuarter, periodLabel, reportedQuarter } from '../server/calls/periods'
import {
  applyGuidanceReadings,
  checkStatement,
  guidanceReview,
  JudgeGuidanceReading,
} from '../server/calls/review'
import {
  docxSentences,
  htmlSentences,
  repairWords,
  sentencesOf,
  spokenSentences,
  type DocSentence,
} from '../server/calls/text'
import { restatesRange } from '../server/utils/terminal-call-guidance'
import { disagreeingGuidance } from '../shared/utils/call-guidance-checks'
import { decoded, pdfPages } from '#layers/core/server/pipeline/pdf-text'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { ok } from '#layers/core/test/pipeline/harness'

// The earnings-call reader on committed bytes: EDGAR's submissions feed, an
// 8-K index and release outlook, a company-concept document, excerpts of
// posted transcripts, and a trimmed AssemblyAI transcript; then the reader end
// to end against fake fetchers.

const SUBMISSIONS = fixtureText('fixtures/calls/amd-submissions.json')
const INDEX = fixtureText('fixtures/calls/amd-8k-index.htm')
const OUTLOOK = fixtureText('fixtures/calls/amd-q3-2026-release-outlook.htm')
const CONCEPT = fixtureText('fixtures/calls/amd-revenue-companyconcept.json')
const QCOM_FEED = fixtureText('fixtures/calls/qcom-submissions.json')
const QCOM_PAGE = fixtureText('fixtures/calls/qcom-submissions-001.json')
const QCOM_PAGE_URL = 'https://data.sec.gov/submissions/CIK0000804328-submissions-001.json'
const TSM_INDEX = fixtureText('fixtures/calls/tsm-6k-index-2021.htm')
const OLD = JSON.parse(fixtureText('fixtures/calls/exhibit-excerpts-2018-2022.json')) as {
  calls: {
    ticker: string
    call_date: string
    fy_end_month: number
    sentences: { text: string; page: number | null; at_ms: null; speaker: null }[]
  }[]
}
const DOCX = Uint8Array.from(
  atob(fixtureText('fixtures/calls/msft-fy19-q3-transcript.docx.b64').replace(/\s+/g, '')),
  (c) => c.charCodeAt(0),
)
const SENTENCES = fixtureText('fixtures/calls/assemblyai-amzn-q3-2026-sentences.json')
const JOB = fixtureText('fixtures/calls/assemblyai-amzn-q3-2026-job.json')
const EXCERPTS = JSON.parse(fixtureText('fixtures/calls/transcript-excerpts.json')) as {
  calls: {
    ticker: string
    call_date: string
    fy_end_month: number
    sentences: { text: string; page: number | null; at_ms: null; speaker: null }[]
  }[]
}

const AMD_CIK = '0000002488'
const AMD_ACCESSION = '0000002488-26-000188'
const AMD_INDEX = `https://www.sec.gov/Archives/edgar/data/2488/000000248826000188/${AMD_ACCESSION}-index.html`
const AMD_EXHIBIT = 'https://www.sec.gov/Archives/edgar/data/2488/000000248826000188/q32026991.htm'
const AMD_CONCEPT =
  'https://data.sec.gov/api/xbrl/companyconcept/CIK0000002488/us-gaap/RevenueFromContractWithCustomerExcludingAssessedTax.json'

const statementsOf = (ticker: string) => {
  const c = EXCERPTS.calls.find((x) => x.ticker === ticker)!
  return extractStatements(c.sentences, {
    fyEndMonth: c.fy_end_month,
    reported: reportedQuarter(c.fy_end_month, c.call_date),
  })
}

describe('fiscal calendars', () => {
  it('names a quarter by the fiscal year it ends in', () => {
    expect(periodLabel(1, reportedQuarter(1, '2026-11-17'))).toBe('Q3 FY2027')
    expect(periodLabel(10, reportedQuarter(10, '2026-09-02'))).toBe('Q3 FY2026')
    expect(periodLabel(5, reportedQuarter(5, '2026-01-07'))).toBe('Q2 FY2026')
    expect(periodLabel(12, reportedQuarter(12, '2026-02-03'))).toBe('Q4 2025')
    expect(fiscalPeriod(1, 2027, 3)).toMatchObject({ start: '2026-08-01', end: '2026-10-31' })
    expect(fiscalPeriod(6, 2027, null)).toMatchObject({ start: '2026-07-01', end: '2027-06-30' })
    expect(nextQuarter(12, fiscalPeriod(12, 2026, 4))).toMatchObject({
      fiscal_year: 2027,
      quarter: 1,
    })
  })
})

describe('text repair', () => {
  it('reads a Word transcript, paragraph by paragraph', async () => {
    const s = await docxSentences(DOCX)
    expect(s[0]!.text).toBe('Now let’s move to next quarter’s outlook.')
    // A full-year capex outlook restated in passing doesn't take the quarter's segment guides.
    const out = extractStatements(s, { fyEndMonth: 6, reported: reportedQuarter(6, '2019-04-24') })
    expect(out.map((x) => [x.segment, periodLabel(6, x.period)])).toContainEqual([
      'Intelligent Cloud',
      'Q4 FY2019',
    ])
    expect(out.every((x) => x.period.quarter === 4)).toBe(true)
  })

  it('joins the words a PDF split and closes up letter-spaced runs', () => {
    const doc =
      'We expect revenue. We said it. We know. W e expect revenue of $9 billio n, plus or m inus 2%.'
    expect(repairWords(doc)).toContain('We expect revenue of $9 billion, plus or minus 2%.')
    expect(repairWords("the year - over - year rate, FY ' 26")).toBe(
      "the year-over-year rate, FY '26",
    )
  })

  it('cuts sentences at a full stop, never inside a number or after U.S', () => {
    expect(sentencesOf('Revenue was $9.8 billion. In the U.S. it grew. Next.')).toEqual([
      'Revenue was $9.8 billion.',
      'In the U.S. it grew.',
      'Next.',
    ])
  })

  it('keeps what a Flate stream decoded when it ends without its checksum', async () => {
    const text = 'BT (We expect revenue) Tj ET '.repeat(40)
    const full = new Uint8Array(
      await new Response(
        new Blob([text]).stream().pipeThrough(new CompressionStream('deflate')),
      ).arrayBuffer(),
    )
    const cut = full.subarray(0, full.length - 4)
    const out = await decoded({ head: '<< /Filter /FlateDecode >>', stream: cut })
    expect(new TextDecoder().decode(out)).toBe(text)
  })
})

describe('PDF text', () => {
  it('reads the text a page draws through a form XObject', async () => {
    const pdf = [
      '%PDF-1.6',
      '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
      '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj',
      '3 0 obj <</Type /Page /Parent 2 0 R /Contents 4 0 R /Resources <</XObject <</Fm0 5 0 R>> /Font <</F1 6 0 R>>>>>> endobj',
      '4 0 obj <</Length 12>> stream\nq /Fm0 Do Q\nendstream endobj',
      '5 0 obj <</Type /XObject /Subtype /Form /Length 39>> stream\nBT /F1 12 Tf (We expect revenue.) Tj ET\nendstream endobj',
      '6 0 obj <</Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding>> endobj',
      'trailer <</Root 1 0 R>>',
      '%%EOF',
    ].join('\n')
    const pages = await pdfPages(new TextEncoder().encode(pdf))
    expect(pages[0]).toContain('We expect revenue.')
  })
})

describe('extractStatements', () => {
  it('reads a range, a band and a capex year from a transcript', () => {
    const meta = statementsOf('META')
    expect(meta).toContainEqual(
      expect.objectContaining({
        metric: 'revenue',
        unit: 'USD',
        low: 73e9,
        high: 76e9,
        bound: 'range',
      }),
    )
    expect(meta.find((s) => s.metric === 'capex')).toMatchObject({
      low: 135e9,
      high: 145e9,
      period: { fiscal_year: 2026, quarter: null },
    })
    const nvda = statementsOf('NVDA')
    const rev = nvda.find((s) => s.metric === 'revenue')!
    expect(rev.low).toBeCloseTo(105.84e9, -6)
    expect(rev.high).toBeCloseTo(110.16e9, -6)
    expect(periodLabel(1, rev.period)).toBe('Q3 FY2027')
    expect(nvda.find((s) => s.metric === 'gross_margin')).toMatchObject({
      unit: 'percent',
      low: 73.5,
      high: 74.5,
      basis: 'gaap',
    })
  })

  it('names a segment and keeps total revenue apart from it', () => {
    const qcom = statementsOf('QCOM')
    expect(qcom).toContainEqual(
      expect.objectContaining({ metric: 'revenue', segment: null, low: 10.4e9, high: 11.2e9 }),
    )
    expect(qcom).toContainEqual(
      expect.objectContaining({ metric: 'segment_revenue', segment: 'QCT', low: 9e9, high: 9.6e9 }),
    )
    const msft = statementsOf('MSFT')
    expect(msft).toContainEqual(
      expect.objectContaining({ metric: 'revenue', low: 80.65e9, high: 81.75e9 }),
    )
    expect(msft).toContainEqual(
      expect.objectContaining({ segment: 'More Personal Computing', low: 12.3e9, high: 12.8e9 }),
    )
    expect(msft.every((s) => periodLabel(6, s.period) === 'Q3 FY2026')).toBe(true)
  })

  it('takes the guide, not the raise, and the midpoint figure', () => {
    const dell = statementsOf('DELL')
    expect(dell).toContainEqual(
      expect.objectContaining({ metric: 'revenue', low: 192e9, high: 192e9, bound: 'about' }),
    )
    expect(dell).toContainEqual(expect.objectContaining({ metric: 'ai_revenue', low: 74e9 }))
  })

  it('reads a letter-spaced S&P transcript and a capex range with no period of its own', () => {
    const cien = statementsOf('CIEN')
    expect(cien).toContainEqual(
      expect.objectContaining({ metric: 'revenue', low: 1.7e9, high: 1.8e9 }),
    )
    const crwv = statementsOf('CRWV')
    expect(crwv).toContainEqual(
      expect.objectContaining({
        metric: 'capex',
        low: 37e9,
        high: 39e9,
        period: expect.objectContaining({ quarter: null }),
      }),
    )
  })

  it('takes no level from a gap: "within about $2 billion of our FCF guide"', () => {
    // Intel's Q4 2022 remarks, once read as $2 billion of 2030 revenue.
    expect(statementsOf('INTC').filter((s) => s.unit === 'USD')).toEqual([])
  })

  it('drops a figure for the quarter just reported, and a question', () => {
    const reported = reportedQuarter(12, '2026-11-03')
    const out = extractStatements(
      [
        {
          text: 'Revenue was $9.2 billion in the third quarter, above our guidance.',
          page: 1,
          at_ms: null,
          speaker: null,
        },
        {
          text: 'Do you expect revenue of $20 billion next quarter?',
          page: 1,
          at_ms: null,
          speaker: null,
        },
        {
          text: 'We expect fourth quarter revenue of $17 billion to $18 billion.',
          page: 2,
          at_ms: null,
          speaker: null,
        },
      ],
      { fyEndMonth: 12, reported },
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ low: 17e9, high: 18e9, page: 2 })
  })

  const said = (...texts: string[]) =>
    texts.map((text) => ({ text, page: null, at_ms: null, speaker: null }))

  it('scores the new range a raise or cut announces, not the one it replaces', () => {
    // Super Micro's releases of 2025-02-11 and 2022-05-03.
    const smci = (call: string, text: string) =>
      extractStatements(said(text), { fyEndMonth: 6, reported: reportedQuarter(6, call) })
    expect(
      smci(
        '2025-02-11',
        'For fiscal year 2025, we are updating our revenue guidance from a range of $26 billion to $30 billion to a new range of $23.5 billion to $25 billion.',
      ).map((s) => [s.low, s.high, s.bound]),
    ).toEqual([[23.5e9, 25e9, 'range']])
    expect(
      smci(
        '2022-05-03',
        'For fiscal year 2022, we are raising our revenue guidance range from $4.2 to $4.6 billion to a new range of $4.96 billion to $5.04 billion.',
      ).map((s) => [s.low, s.high]),
    ).toEqual([[4.96e9, 5.04e9]])
  })

  it('keeps "at least" on a figure that comes before the word revenue', () => {
    // Super Micro, 2025-08-05: once stored as about $33B and scored 18.4% above.
    const out = extractStatements(
      said(
        'For fiscal year 2026, I expect at least $33B in total revenue, supported by our expanding customer base.',
      ),
      { fyEndMonth: 6, reported: reportedQuarter(6, '2025-08-05') },
    )
    expect(out.map((s) => [s.metric, s.low, s.bound])).toEqual([['revenue', 33e9, 'at_least']])
  })

  it('lets a guide stated in a sentence win over a slide cell for the same line', () => {
    // Nebius's letter of 2026-11-12: the slide's layout put revenue's $12–13B beside "capex".
    const out = extractStatements(
      said(
        'Financial highlights and guidance $17–20B 2027 preliminary revenue guidance 2027 capex $12–13B 75%-85% covered by prepayments',
        '• We expect revenue of $12-13 billion, reflecting a conservative approach to the pace of our build-out.',
        '• We anticipate capex of $40-45 billion, with a disciplined and diversified funding mix.',
      ),
      { fyEndMonth: 12, reported: reportedQuarter(12, '2026-11-12') },
    )
    expect(out.filter((s) => s.metric === 'capex').map((s) => [s.low, s.high])).toEqual([
      [40e9, 45e9],
    ])
  })

  it('reads a headline’s record results as results, and drops the bullets', () => {
    // Cerebras's release of 2026-11-12, as htmlSentences glues each bullet to its item.
    const out = extractStatements(
      said(
        'Cerebras Systems Delivers Record Revenue in Third Quarter 2026, Raises Full-Year Outlook',
        '•Record GAAP revenue of $210.8 million',
        '•Record Core revenue of $230.9 million',
        '•Core cloud revenue $144.9 million, up 272% from a year ago',
        'Fourth Quarter 2026 Financial Outlook',
        '•Core Non-GAAP Financial Outlook:',
        '◦Core revenue of approximately $310 to $330 million',
        'Full Year 2026 Financial Outlook',
        '•Core Non-GAAP Financial Outlook:',
        'oCore revenue of $940 to $960 million',
      ),
      { fyEndMonth: 12, reported: reportedQuarter(12, '2026-11-12') },
    )
    expect(out.map((s) => [s.segment, periodLabel(12, s.period), s.low, s.high])).toEqual([
      ['Core', 'Q4 2026', 310e6, 330e6],
      ['Core', '2026', 940e6, 960e6],
    ])
    expect(out.map((s) => s.quote)).toEqual([
      'Core revenue of approximately $310 to $330 million',
      'Core revenue of $940 to $960 million',
    ])
  })

  it('reads "the full fiscal year" as the year, not the quarter before it', () => {
    // Super Micro's remarks of 2026-11-03 (fiscal year ends in June).
    const out = extractStatements(
      said(
        'For the second quarter of fiscal 2027, we expect net sales of $19.5 billion to $21.5 billion, and gross margin of 12.0% to 12.5%.',
        'For the full fiscal year, we are raising our revenue outlook to $72 billion to $82 billion, from $65 billion to $72 billion.',
      ),
      { fyEndMonth: 6, reported: reportedQuarter(6, '2026-11-03') },
    )
    const revenue = out.filter((s) => s.metric === 'revenue')
    expect(revenue.map((s) => [periodLabel(6, s.period), s.low, s.high])).toEqual([
      ['Q2 FY2027', 19.5e9, 21.5e9],
      ['FY2027', 72e9, 82e9],
    ])
  })

  it('quotes at most QUOTE_MAX_WORDS words around the figure', () => {
    const long = `${'word '.repeat(40)}we expect revenue of $5 billion ${'more '.repeat(20)}`.trim()
    const q = quoteOf(long, long.indexOf('revenue'))
    expect(q.replace(/…/g, '').split(/\s+/).length).toBeLessThanOrEqual(QUOTE_MAX_WORDS)
    expect(q).toContain('revenue of $5 billion')
    expect(firstAmount('of $73 - 76 billion')).toMatchObject({ low: 73e9, high: 76e9 })
  })

  it('reads a range whose dash is a non-breaking hyphen or a minus sign', () => {
    for (const dash of ['\u2010', '\u2011', '\u2012', '\u2212']) {
      expect(firstAmount(`range to $195${dash}205 billion`)).toMatchObject({
        low: 195e9,
        high: 205e9,
      })
    }
  })

  it('reads every amount in a sentence, in order', () => {
    expect(
      everyAmount(
        'revenue to grow between 11% and 12% in constant currency or $20.3 billion to $20.6 billion, in the mid-70% range, and capex of $5 billion',
      ).map(({ unit, low, high }) => ({ unit, low, high })),
    ).toEqual([
      { unit: 'percent', low: 11, high: 12 },
      { unit: 'USD', low: 20.3e9, high: 20.6e9 },
      { unit: 'USD', low: 5e9, high: 5e9 },
    ])
    expect(everyAmount('no figure here')).toEqual([])
  })
})

describe('EDGAR earnings filings', () => {
  it('lists the earnings 8-K and its EX-99 exhibits', () => {
    const filings = earningsFilings(SUBMISSIONS, AMD_CIK, '2025-10-01')
    expect(filings.map((f) => f.accession_no)).toEqual([AMD_ACCESSION])
    const exhibits = earningsExhibits(INDEX, AMD_CIK, AMD_ACCESSION, '8-K')
    expect(exhibits.map((e) => e.url)).toContain(AMD_EXHIBIT)
    expect(() => earningsExhibits(INDEX, AMD_CIK, '0000002488-26-000001', '8-K')).toThrow()
  })

  it('reads the outlook from the release', () => {
    const out = extractStatements(htmlSentences(OUTLOOK), {
      fyEndMonth: 12,
      reported: reportedQuarter(12, '2026-11-03'),
    })
    expect(out).toContainEqual(
      expect.objectContaining({ metric: 'revenue', low: 16.49e9, high: 17.51e9 }),
    )
    expect(out.find((s) => s.metric === 'gross_margin')).toMatchObject({
      basis: 'non_gaap',
      low: 55,
    })
  })
})

describe('actuals', () => {
  const facts: ConceptFact[] = parseCompanyConcept(CONCEPT, AMD_CIK).map((f) => ({
    ...f,
    source_url: AMD_CONCEPT,
    fetched_at: '2026-11-21T00:00:00Z',
  }))

  it('derives a fourth quarter from the year less the nine months, public at the 10-K', () => {
    const q4 = revenueOf(facts, 12, fiscalPeriod(12, 2025, 4))!
    expect(q4.value).toBe(34_639e6 - 24_369e6)
    expect(q4.filed).toBe('2026-02-04')
    expect(revenueOf(facts, 12, fiscalPeriod(12, 2026, 3))!.value).toBe(13_377e6)
  })

  it('scores a growth guide against the same quarter a year before', () => {
    const g = actualFor(
      'AMD',
      { metric: 'revenue', unit: 'growth_yoy' },
      fiscalPeriod(12, 2026, 3),
      12,
      facts,
    )!
    expect(g.value).toBeCloseTo((13_377 / 9_246 - 1) * 100, 6)
  })

  it('scores a range, a single figure and a bound', () => {
    expect(score({ low: 9.3e9, high: 9.9e9, bound: 'range', unit: 'USD' }, 10.27e9)).toMatchObject({
      state: 'above',
    })
    expect(score({ low: 22e9, high: 22e9, bound: 'about', unit: 'USD' }, 22.2e9)).toMatchObject({
      state: 'met',
    })
    expect(
      score({ low: 12.3e9, high: 12.3e9, bound: 'at_least', unit: 'USD' }, 10.2e9),
    ).toMatchObject({ state: 'below' })
    // A figure three times the guide is some other measure.
    expect(score({ low: 0.65e9, high: 0.65e9, bound: 'at_least', unit: 'USD' }, 10e9)).toBeNull()
  })

  it('leaves segments, non-GAAP margins, Amazon capex and foreign filers unscored', () => {
    const base = { unit: 'USD', basis: null, segment: null }
    expect(unscorable('QCOM', { ...base, metric: 'segment_revenue', segment: 'QCT' })).toMatch(
      /segment/,
    )
    expect(
      unscorable('AMD', { ...base, metric: 'gross_margin', unit: 'percent', basis: 'non_gaap' }),
    ).toMatch(/non-GAAP/)
    expect(unscorable('AMZN', { ...base, metric: 'capex' })).toMatch(/net capex/)
    expect(unscorable('TSM', { ...base, metric: 'revenue' })).toMatch(/foreign/)
    expect(unscorable('AMD', { ...base, metric: 'revenue' })).toBeNull()
  })
})

describe('AssemblyAI', () => {
  it('asks for the flagship model with key terms, a prompt, speakers and spelling', () => {
    const body = transcriptRequest('https://example.com/a.mp3', callCompany('AMZN')) as Record<
      string,
      any
    >
    expect(body.speech_models).toEqual(['assemblyai-stt-3-7'])
    expect(body.speaker_labels).toBe(true)
    expect(body.speaker_options).toEqual({ min_speakers_expected: 5, max_speakers_expected: 17 })
    expect(body.keyterms_prompt).toEqual(
      expect.arrayContaining(['Andy Jassy', 'Trainium', 'Anthropic', 'Claude']),
    )
    expect(
      body.speech_understanding.request.speaker_identification.speakers.map(
        (s: { name: string }) => s.name,
      ),
    ).toContain('Analyst')
    expect(body.disfluencies).toBe(false)
    const terms = keytermsFor(callCompany('AMZN'))
    expect(terms.every((t) => t.split(/\s+/).length <= 6)).toBe(true)
    expect(new Set(terms.map((t) => t.toLowerCase())).size).toBe(terms.length)
  })

  it('reads an MP3 bitrate from the first frame and costs an hour at the rates requested', () => {
    expect(mp3Kbps(new Uint8Array([0, 0xff, 0xfb, 0xb0, 0x00]))).toBe(192)
    expect(
      mp3Kbps(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 2, 9, 9, 0xff, 0xfb, 0x50, 0])),
    ).toBe(64)
    expect(costOf(3600)).toBeCloseTo(0.35, 6)
    expect(refusalOf(401, '{"error":"Your account has insufficient credits"}')).toBe('credits')
    expect(refusalOf(401, '{"error":"Invalid API key"}')).toBe('auth')
    expect(refusalOf(500, 'oops')).toBe('other')
  })

  it('names the speakers and keeps only what the executives said', () => {
    const job = JSON.parse(JOB) as unknown
    expect(speakerMapping(job)).toMatchObject({ C: 'Andy Jassy', D: 'Brian Olsavsky' })
    const spoken = spokenSentences(parseSentences(SENTENCES, speakerMapping(job)))
    const c = callCompany('AMZN')
    const out = extractStatements(spoken, {
      fyEndMonth: 12,
      reported: reportedQuarter(12, '2026-10-29'),
      speakers: c.speakers!.map((s) => s.name),
    })
    expect(out.map((s) => [s.metric, s.low, s.high, s.speaker, s.at_ms])).toEqual([
      ['capex', 220e9, 220e9, 'Andy Jassy', 626910],
      ['revenue', 240e9, 247e9, 'Brian Olsavsky', 1458670],
    ])
  })
})

describe('EDGAR back to 2018', () => {
  it('names the paged files that reach back to 2018, and reads their earnings 8-Ks', () => {
    expect(olderPages(QCOM_FEED, '0000804328', BACKFILL_SINCE)).toEqual([QCOM_PAGE_URL])
    const old = pageFilings(QCOM_PAGE, '0000804328', BACKFILL_SINCE)
    // Item 2.02 only, and nothing filed before 2018.
    expect(old.map((f) => f.filed)).toEqual(['2018-01-31', '2018-04-25', '2018-07-25'])
    expect(old[0]!.index_url).toMatch(/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/804328\//)
    // When EDGAR accepted each, in UTC: 16:05 Eastern, after the close.
    expect(old.map((f) => f.accepted)).toEqual([
      '2018-01-31T21:06:11.000Z',
      '2018-04-25T20:04:05.000Z',
      '2018-07-25T20:05:40.000Z',
    ])
    // A feed without the column has no time to give.
    expect(earningsFilings(QCOM_FEED, '0000804328', BACKFILL_SINCE)[0]!.accepted).toBeNull()
    expect(() => pageFilings('{"form":[]}', '0000804328', BACKFILL_SINCE)).toThrow()
  })

  it('keeps a 6-K exhibit whose description only repeats its type, and skips a subsidiary’s', () => {
    const acc = '0001564590-21-018896'
    const ex = earningsExhibits(TSM_INDEX, '0001046179', acc, '6-K')
    expect(ex.map((e) => e.type)).toEqual(['EX-99.1', 'EX-99.2'])
    expect(earningsExhibits(TSM_INDEX, '0001046179', acc, '6-K', /ex991/)).toHaveLength(1)
  })
})

describe('2018-2022 releases', () => {
  const read = (ticker: string) => {
    const c = OLD.calls.find((x) => x.ticker === ticker)!
    return extractStatements(c.sentences, {
      fyEndMonth: c.fy_end_month,
      reported: reportedQuarter(c.fy_end_month, c.call_date),
    }).map((s) => ({ ...s, label: periodLabel(c.fy_end_month, s.period) }))
  }

  it('reads a spelled-out band, and GAAP and non-GAAP margins given "respectively"', () => {
    const nvda = read('NVDA')
    expect(nvda[0]).toMatchObject({ metric: 'revenue', label: 'Q2 FY2019', bound: 'range' })
    expect(nvda[0]!.low).toBeCloseTo(3.038e9, -5)
    const margins = nvda.filter((s) => s.metric === 'gross_margin')
    expect(margins.map((s) => [s.basis, s.low, s.high])).toEqual([
      ['gaap', 62.8, 63.8],
      ['non_gaap', 63, 64],
    ])
    expect(read('MRVL')[0]).toMatchObject({ low: 1_033_050_000, high: 1_096_950_000 })
  })

  it('takes the guided quarter, not the one compared against or a date’s year', () => {
    expect(read('AMZN')).toEqual([
      expect.objectContaining({ metric: 'revenue', low: 51e9, high: 54e9, label: 'Q2 2018' }),
    ])
    expect(read('CLS')[0]).toMatchObject({ low: 1.575e9, label: 'Q2 2018' })
  })

  it('reads an outlook list and an outlook table under their lead-in', () => {
    expect(read('AAOI').map((s) => [s.metric, s.low, s.high, s.label])).toEqual([
      ['revenue', 75e6, 81e6, 'Q2 2018'],
      ['gross_margin', 39.5, 41, 'Q2 2018'],
    ])
    expect(read('QCOM')).toEqual([
      expect.objectContaining({ metric: 'revenue', low: 4.8e9, high: 5.6e9, label: 'Q3 FY2018' }),
    ])
    expect(read('BE').map((s) => [s.metric, s.low, s.high, s.label])).toEqual([
      ['revenue', 950e6, 1e9, '2021'],
      ['gross_margin', 25, 25, '2021'],
    ])
  })

  it('gives each figure its own basis', () => {
    expect(read('INTC').map((s) => [s.basis, s.low])).toEqual([
      ['gaap', 77e9],
      ['non_gaap', 72.5e9],
    ])
    expect(
      unscorable('INTC', { metric: 'revenue', unit: 'USD', basis: 'non_gaap', segment: null }),
    ).toMatch(/non-GAAP/)
  })

  it('takes no multi-year target, part of capex, backlog now, kilowatt-hours or slide columns', () => {
    for (const t of ['HPE', 'WMB', 'COHR', 'PNW', 'AMD']) expect(read(t), t).toEqual([])
  })
})

describe('the curated list', () => {
  it('covers the 45 companies, each with a reason where it posts nothing we read', () => {
    expect(CALL_TICKERS).toHaveLength(45)
    for (const c of curatedCalls.companies) {
      if (c.posts !== 'transcript') expect(c.gap, c.ticker).not.toBeNull()
    }
    for (const d of curatedCalls.documents) expect(CALL_TICKERS, d.url).toContain(d.ticker)
    for (const d of curatedCalls.documents.filter((x) => x.kind === 'audio'))
      expect(callCompany(d.ticker).speakers, d.ticker).toBeDefined()
  })
})

// ─── the reader against fake fetchers ───────────────────────────────────────

const store = new Map<string, string>()
const fetcherOf =
  (pages: Record<string, string>): SourceFetcher =>
  async (s) =>
    pages[s.url] === undefined ? { ok: false, status: 404, detail: 'HTTP 404' } : ok(pages[s.url]!)

function depsWith(over: Partial<CallDeps> = {}): CallDeps {
  return {
    raw: { put: async (k, b) => void store.set(k, b) },
    readRaw: async (k) => store.get(k) ?? null,
    fetcher: fetcherOf({
      'https://data.sec.gov/submissions/CIK0000002488.json': SUBMISSIONS,
      [AMD_INDEX]: INDEX,
      [AMD_EXHIBIT]: OUTLOOK,
      [AMD_CONCEPT]: CONCEPT,
    }),
    fetch: async () => new Response('not found', { status: 404 }),
    userAgent: () => 'test',
    assemblyKey: '',
    now: new Date('2026-11-21T09:00:00Z'),
    ...over,
  }
}

const audioDeps = (fetch: (url: string | URL | Request, init?: RequestInit) => Promise<Response>) =>
  depsWith({ assemblyKey: 'k', fetch: fetch as typeof globalThis.fetch })

// The first 64 KiB of a 192 kbps MP3, as a ranged GET returns it.
const mp3Head = () => {
  const head = new Uint8Array(65536)
  head.set([0xff, 0xfb, 0xb0, 0x00])
  return new Response(head, { status: 206, headers: { 'content-range': 'bytes 0-65535/76030272' } })
}

// Every other ticker's feed read just now, so `ticker`'s is the stalest.
async function readAllBut(ticker: string) {
  for (const t of CALL_TICKERS.filter((x) => x !== ticker)) {
    await db.insert(schema.filedFactReads).values({
      id: `r-${t}`,
      ticker: t,
      kind: 'call-submissions',
      accession_no: null,
      status: 'ok',
      detail: null,
      content_hash: null,
      facts: 0,
      started_at: '2026-11-21T08:59:00Z',
      source_url: 'x',
    })
  }
}

const docRow = (over: Partial<typeof schema.callDocuments.$inferInsert>) => ({
  id: `doc-${Math.random().toString(36).slice(2)}`,
  ticker: 'AMD',
  call_date: '2025-11-04',
  period_label: 'Q3 2025',
  fiscal_year: 2025,
  fiscal_quarter: 3,
  kind: 'exhibit',
  url: 'https://example.com/doc',
  status: 'pending',
  first_seen_at: '2026-11-21T00:00:00Z',
  source_url: 'https://example.com/doc',
  fetched_at: '2026-11-21T00:00:00Z',
  ...over,
})

beforeEach(async () => {
  store.clear()
  for (const t of [
    schema.callDocuments,
    schema.filedGuidance,
    schema.guidanceResolutions,
    schema.filedFacts,
    schema.filedFactReads,
    schema.opsEvents,
  ]) {
    await db.delete(t)
  }
})

describe('the reader', () => {
  it('lists the curated documents once, a backfilled replay as submitted', async () => {
    const now = new Date('2026-11-21T09:00:00Z')
    expect(await syncCurated(db, now)).toBe(curatedCalls.documents.length)
    expect(await syncCurated(db, now)).toBe(0)
    const audio = await db
      .select()
      .from(schema.callDocuments)
      .where(eq(schema.callDocuments.kind, 'audio'))
    // Every backfill replay was sent from the mini; a newer one waits for the Worker, on the month's cap.
    for (const a of audio) {
      expect(a.status, a.url).toBe(a.job_id ? 'submitted' : 'pending')
      if (spendBasis(a.call_date) === 'backfill') expect(a.job_id, a.url).toBeTruthy()
    }
  })

  it('finds the earnings exhibits, reads them, and stores the outlook', async () => {
    await readAllBut('AMD')
    const deps = depsWith()
    const found = await discoverExhibits(db, deps)
    expect(found.filings).toBe(1)
    const read = await readTextDocuments(db, deps)
    expect(read.statements).toBeGreaterThanOrEqual(2)
    const rows = await db.select().from(schema.filedGuidance)
    expect(rows.find((r) => r.metric === 'revenue')).toMatchObject({
      source: 'exhibit',
      accession_no: AMD_ACCESSION,
      filed: '2026-11-03',
      fiscal_quarter: 4,
      period_end: '2026-12-31',
    })
    // A second run finds nothing new.
    expect((await discoverExhibits(db, deps)).filings).toBe(0)
  })

  it('scores a quarter once its year is filed, and serves it with the filing', async () => {
    const deps = depsWith()
    const [doc] = await db
      .insert(schema.callDocuments)
      .values(docRow({ url: 'https://example.com/amd-q3-2025' }))
      .returning()
    await settleDocument(db, deps, doc!, [
      {
        text: 'For the fourth quarter of 2025, AMD expects revenue to be approximately $9.6 billion, plus or minus $300 million.',
        page: null,
        at_ms: null,
        speaker: null,
      },
    ])
    const open = await db.select().from(schema.filedGuidance)
    expect(await readConcepts(db, deps, open)).toBeGreaterThan(0)
    expect(await resolveStatements(db, open, deps.now)).toBe(1)
    const [r] = await db.select().from(schema.guidanceResolutions)
    expect(r).toMatchObject({ state: 'above', actual: 10_270e6, filed: '2026-02-04' })
    expect(r!.error_share).toBeCloseTo(10.27 / 9.6 - 1, 6)
    const data = await queryCallGuidance(db, queryContext(fixtureText('sources.yaml'), null))
    expect(data.statements[0]).toMatchObject({ ticker: 'AMD', state: 'above', period: 'Q4 2025' })
    expect(data.statements[0]!.actual?.filing_url).toContain('000000248826000018')
    expect(data.tally).toMatchObject({ statements: 1, scored: 1, above: 1 })

    // A lab's scope reads only its tied tickers, and an empty tie set reads nothing.
    const ctx = queryContext(fixtureText('sources.yaml'), null)
    const tied = await queryCallGuidance(db, ctx, { lab: 'openai', tickers: ['AMD', 'MSFT'] })
    expect(tied.lab).toBe('openai')
    expect(tied.companies.map((c) => c.ticker).sort()).toEqual(['AMD', 'MSFT'])
    expect(tied.statements.map((s) => s.ticker)).toEqual(['AMD'])
    const other = await queryCallGuidance(db, ctx, { lab: 'mistral', tickers: ['MSFT'] })
    expect(other.statements).toEqual([])
    expect(other.tally.statements).toBe(0)
    const none = await queryCallGuidance(db, ctx, { lab: 'moonshot', tickers: [] })
    expect(none.companies).toEqual([])
    expect(none.statements).toEqual([])
  })

  it('collects a finished replay once, with its billed cost', async () => {
    await db.insert(schema.callDocuments).values(
      docRow({
        ticker: 'AMZN',
        call_date: '2026-10-29',
        kind: 'audio',
        status: 'submitted',
        job_id: '042832d4-e03a-40ca-af7e-20231166f304',
        url: 'https://example.com/amzn.mp3',
      }),
    )
    const fetch = async (url: string | URL | Request) =>
      String(url).endsWith('/sentences') ? new Response(SENTENCES) : new Response(JOB)
    const out = await runAudio(db, audioDeps(fetch))
    expect(out).toMatchObject({ collected: 1, statements: 2 })
    const [doc] = await db.select().from(schema.callDocuments)
    expect(doc).toMatchObject({ status: 'read', statements: 2 })
    expect(doc!.cost_usd).toBeCloseTo(costOf(JSON.parse(JOB).audio_duration), 6)
    const rows = await db.select().from(schema.filedGuidance)
    expect(rows.find((r) => r.metric === 'revenue')).toMatchObject({
      source: 'audio',
      speaker: 'Brian Olsavsky',
      at_ms: 1458670,
    })
  })

  it('counts only the current UTC month against the spend cap', async () => {
    await db.insert(schema.callDocuments).values([
      docRow({
        ticker: 'AEP',
        kind: 'audio',
        status: 'read',
        cost_usd: 9,
        submitted_at: '2026-10-31T23:00:00Z',
        url: 'https://example.com/october.mp3',
      }),
      docRow({
        ticker: 'AEP',
        kind: 'audio',
        status: 'read',
        cost_usd: 3,
        submitted_at: '2026-11-02T10:00:00Z',
        url: 'https://example.com/november.mp3',
      }),
    ])
    expect(await assemblySpend(db, new Date('2026-11-21T09:00:00Z'))).toBe(3)
    expect(await assemblySpend(db, new Date('2026-12-01T00:00:00Z'))).toBe(0)
  })

  it('stops at the spend cap, and on exhausted credits, with an ops event each', async () => {
    await db.insert(schema.callDocuments).values([
      docRow({
        ticker: 'AEP',
        kind: 'audio',
        status: 'read',
        cost_usd: MONTHLY_SPEND_CAP_USD - 0.1,
        url: 'https://example.com/old.mp3',
      }),
      docRow({
        ticker: 'AEP',
        kind: 'audio',
        status: 'pending',
        url: 'https://example.com/new.mp3',
      }),
    ])
    let posted = 0
    const fetch = async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posted++
        return new Response('{"error":"Your account has insufficient credits"}', { status: 401 })
      }
      return mp3Head()
    }
    await runAudio(db, audioDeps(fetch))
    expect(posted).toBe(0)
    let events = await db.select().from(schema.opsEvents)
    expect(events.map((e) => e.kind)).toEqual([KIND_ASSEMBLYAI_CREDITS])
    expect(events[0]!.detail).toMatch(/spend cap/)

    await db
      .update(schema.callDocuments)
      .set({ cost_usd: 1 })
      .where(eq(schema.callDocuments.status, 'read'))
    await db.delete(schema.opsEvents)
    await runAudio(db, audioDeps(fetch))
    expect(posted).toBe(1)
    events = await db.select().from(schema.opsEvents)
    expect(events.map((e) => e.kind)).toEqual([KIND_ASSEMBLYAI_CREDITS])
    const [pending] = await db
      .select()
      .from(schema.callDocuments)
      .where(eq(schema.callDocuments.url, 'https://example.com/new.mp3'))
    expect(pending!.status).toBe('pending')
  })

  it('lists a full chunk of filings within D1’s bound-parameter cap', () => {
    const row = (i: number) => ({
      id: `f-${i}`,
      ticker: 'QCOM',
      kind: 'call-filing',
      accession_no: `a-${i}`,
      status: 'listed',
      detail: '{}',
      content_hash: null,
      facts: 0,
      started_at: '2026-11-21T16:23:00Z',
      source_url: 'x',
    })
    const rows = Array.from({ length: LISTED_ROWS_PER_STATEMENT }, (_, i) => row(i))
    expect(upsertListed(db, rows).toSQL().params.length).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS)
  })

  it('lists the backfill from the paged files once, then reads index pages newest first', async () => {
    await readAllBut('QCOM')
    const asked: string[] = []
    const pages = fetcherOf({
      'https://data.sec.gov/submissions/CIK0000804328.json': QCOM_FEED,
      [QCOM_PAGE_URL]: QCOM_PAGE,
    })
    const fetcher: SourceFetcher = async (s) => {
      asked.push(s.url)
      return pages(s)
    }
    const deps = depsWith({
      fetcher,
      limits: { submissions: 1, indexPages: 1 },
      now: new Date('2026-12-02T09:00:00Z'),
    })
    expect(await listFilings(db, deps)).toBe(5)
    expect(asked).toEqual(['https://data.sec.gov/submissions/CIK0000804328.json', QCOM_PAGE_URL])
    asked.length = 0
    await readFilingIndexes(db, deps)
    // The newest listed filing first: the feed's own, before the backfill's.
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain('0000804328-26-000127')
    // The page read cleanly once is never read again; nothing is listed twice, but the
    // filing whose index failed is listed again.
    asked.length = 0
    await db
      .delete(schema.filedFactReads)
      .where(
        and(
          eq(schema.filedFactReads.ticker, 'QCOM'),
          eq(schema.filedFactReads.kind, 'call-submissions'),
        ),
      )
    expect(await listFilings(db, { ...deps, now: new Date('2026-12-03T09:00:00Z') })).toBe(1)
    expect(asked).toEqual(['https://data.sec.gov/submissions/CIK0000804328.json'])
  })

  it('reads a page once more for the acceptance times it didn’t keep, and fills the stored documents', async () => {
    await readAllBut('QCOM')
    // A page read, and a document stored, before the acceptance time was kept.
    await db.insert(schema.filedFactReads).values({
      id: 'old-page',
      ticker: 'QCOM',
      kind: 'call-submissions-page',
      accession_no: null,
      status: 'ok',
      detail: null,
      content_hash: null,
      facts: 3,
      started_at: '2026-11-21T09:00:00Z',
      source_url: QCOM_PAGE_URL,
    })
    await db.insert(schema.callDocuments).values([
      docRow({
        id: 'old-doc',
        ticker: 'QCOM',
        call_date: '2018-07-25',
        accession_no: '0001728949-18-000074',
      }),
      docRow({ id: 'other-doc', ticker: 'QCOM', call_date: '2018-07-25', accession_no: 'x' }),
    ])
    const asked: string[] = []
    const pages = fetcherOf({
      'https://data.sec.gov/submissions/CIK0000804328.json': QCOM_FEED,
      [QCOM_PAGE_URL]: QCOM_PAGE,
    })
    const fetcher: SourceFetcher = async (s) => {
      asked.push(s.url)
      return pages(s)
    }
    const deps = depsWith({
      fetcher,
      limits: { submissions: 1 },
      now: new Date('2026-12-02T09:00:00Z'),
    })
    await listFilings(db, deps)
    expect(asked).toContain(QCOM_PAGE_URL)
    const docs = await db
      .select({ id: schema.callDocuments.id, accepted_at: schema.callDocuments.accepted_at })
      .from(schema.callDocuments)
      .where(eq(schema.callDocuments.ticker, 'QCOM'))
    expect(Object.fromEntries(docs.map((d) => [d.id, d.accepted_at]))).toEqual({
      'old-doc': '2018-07-25T20:05:40.000Z',
      'other-doc': null,
    })
    // A filing listed from here on keeps its time for the documents read off it.
    const [listed] = await db
      .select({ detail: schema.filedFactReads.detail })
      .from(schema.filedFactReads)
      .where(eq(schema.filedFactReads.accession_no, '0001728949-18-000038'))
    expect(JSON.parse(listed!.detail!)).toMatchObject({ accepted: '2018-04-25T20:04:05.000Z' })
  })

  it('keeps the backfill’s spend apart from the month’s, and stops it at its ceiling', async () => {
    expect(spendBasis('2025-09-30')).toBe('backfill')
    expect(spendBasis('2025-10-01')).toBe('monthly')
    await db.insert(schema.callDocuments).values([
      docRow({
        ticker: 'AEP',
        kind: 'audio',
        status: 'read',
        call_date: '2019-10-24',
        cost_usd: BACKFILL_SPEND_CAP_USD - 0.1,
        submitted_at: '2026-11-21T08:00:00Z',
        url: 'https://example.com/2019.mp3',
      }),
      docRow({
        ticker: 'AEP',
        kind: 'audio',
        status: 'pending',
        call_date: '2019-07-25',
        url: 'https://example.com/2019-july.mp3',
      }),
      docRow({
        ticker: 'AEP',
        kind: 'audio',
        status: 'pending',
        call_date: '2026-10-28',
        url: 'https://example.com/new.mp3',
      }),
    ])
    const now = new Date('2026-11-21T09:00:00Z')
    expect(await assemblySpend(db, now, 'monthly')).toBe(0)
    expect(await assemblySpend(db, now, 'backfill')).toBeCloseTo(BACKFILL_SPEND_CAP_USD - 0.1, 6)
    const posted: string[] = []
    const fetch = async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)).audio_url)
        return new Response(`{"id":"00000000-0000-4000-8000-00000000000${posted.length}"}`)
      }
      return mp3Head()
    }
    const out = await runAudio(db, audioDeps(fetch))
    // The new call goes on the month's cap; the old one would pass the backfill's ceiling.
    expect(posted).toEqual(['https://example.com/new.mp3'])
    expect(out.backfill_spent_usd).toBeCloseTo(BACKFILL_SPEND_CAP_USD - 0.1, 6)
    const events = await db.select().from(schema.opsEvents)
    expect(events.map((e) => e.detail)).toEqual([expect.stringMatching(/backfill ceiling/)])
  })

  it('sends nothing to AssemblyAI without a key', async () => {
    let calls = 0
    const fetch = async () => {
      calls++
      return new Response('{}')
    }
    await runAudio(db, depsWith({ fetch: fetch as typeof globalThis.fetch }))
    expect(calls).toBe(0)
  })
})

describe('the judge’s guidance review', () => {
  const sentences = [
    { text: 'Thank you, operator.', page: 1, at_ms: null, speaker: null },
    {
      text: 'Our outlook for the next quarter anticipates revenue near $5.1 billion, give or take a little.',
      page: 3,
      at_ms: null,
      speaker: null,
    },
  ]

  it('offers a document the parser found nothing in, and gates what comes back', async () => {
    const raw_key = 'calls/amd/test.json'
    store.set(raw_key, JSON.stringify({ url: 'x', sentences }))
    await db.insert(schema.callDocuments).values(
      docRow({
        id: 'doc-judge',
        kind: 'transcript',
        status: 'read',
        statements: 0,
        raw_key,
        call_date: '2026-11-03',
      }),
    )
    const now = new Date('2026-11-21T09:00:00Z')
    const offered = await guidanceReview(db, async (k) => store.get(k) ?? null, now)
    expect(offered.map((o) => [o.document_id, o.excerpts.length, o.reported])).toEqual([
      ['doc-judge', 1, 'Q3 2025'],
    ])
    const quote = 'anticipates revenue near $5.1 billion, give or take a little.'
    const report = await applyGuidanceReadings(
      db,
      async (k) => store.get(k) ?? null,
      [
        {
          document_id: 'doc-judge',
          statements: [
            {
              metric: 'revenue',
              segment: null,
              unit: 'USD',
              bound: 'about',
              low: 5.1e9,
              high: 5.1e9,
              fiscal_year: 2026,
              fiscal_quarter: 4,
              quote,
            },
            {
              metric: 'revenue',
              segment: null,
              unit: 'USD',
              bound: 'about',
              low: 6e9,
              high: 6e9,
              fiscal_year: 2026,
              fiscal_quarter: 4,
              quote,
            },
            {
              metric: 'revenue',
              segment: null,
              unit: 'USD',
              bound: 'about',
              low: 5.1e9,
              high: 5.1e9,
              fiscal_year: 2026,
              fiscal_quarter: 4,
              quote: 'revenue of $5.1 billion next quarter',
            },
          ],
        },
      ],
      now,
    )
    expect(report.accepted).toBe(1)
    expect(report.rejected.map((r) => r.reason)).toEqual([
      'figure-not-in-quote',
      'quote-not-in-document',
    ])
    const [row] = await db.select().from(schema.filedGuidance)
    expect(row).toMatchObject({
      method: 'judge',
      source: 'transcript',
      page: 3,
      period_end: '2026-12-31',
    })
    expect(await guidanceReview(db, async (k) => store.get(k) ?? null, now)).toEqual([])
  })

  it('grounds each figure of a quote that states two, in its own unit', () => {
    // Microsoft's segment outlook: a growth range, then the dollar range it comes to.
    const quote =
      'In Productivity and Business Processes, we expect revenue to grow between 11% and 12% in constant currency or $20.3 billion to $20.6 billion.'
    const text = `${quote} In Intelligent Cloud, we expect revenue to grow between 19% and 20%.`
    const base = {
      metric: 'segment_revenue',
      segment: 'Productivity and Business Processes',
      bound: 'range',
      fiscal_year: 2025,
      fiscal_quarter: 1,
      quote,
    } as const
    const check = (s: { unit: 'USD' | 'growth_yoy'; low: number; high: number }) =>
      checkStatement({ ...base, ...s }, text, 6, '2024-06-30')
    expect(check({ unit: 'USD', low: 20.3e9, high: 20.6e9 })).toBeNull()
    expect(check({ unit: 'growth_yoy', low: 11, high: 12 })).toBeNull()
    // Every figure is still checked, and against its own unit.
    expect(check({ unit: 'USD', low: 20.3e9, high: 20.9e9 })).toMatchObject({
      reason: 'figure-not-in-quote',
    })
    expect(check({ unit: 'USD', low: 11, high: 12 })).toMatchObject({
      reason: 'figure-not-in-quote',
    })
    expect(check({ unit: 'growth_yoy', low: 19, high: 20 })).toMatchObject({
      reason: 'figure-not-in-quote',
    })
  })

  it('turns away a zero or negative figure as one statement, not the whole body', () => {
    const quote = 'We expect revenue to be flat to up 2% in the first quarter.'
    const statement = {
      metric: 'revenue',
      segment: null,
      unit: 'growth_yoy',
      bound: 'range',
      low: 0,
      high: 0,
      fiscal_year: 2025,
      fiscal_quarter: 1,
      quote,
    } as const
    const reading = { document_id: 'doc', statements: [statement] }
    expect(JudgeGuidanceReading.safeParse(reading).success).toBe(true)
    expect(checkStatement(statement, quote, 6, '2024-06-30')).toMatchObject({
      reason: 'figure-not-in-quote',
    })
  })

  it('rejects a period that is not ahead of the reported quarter', () => {
    expect(
      checkStatement(
        {
          metric: 'capex',
          segment: null,
          unit: 'USD',
          bound: 'about',
          low: 2e10,
          high: 2e10,
          fiscal_year: 2025,
          fiscal_quarter: null,
          quote: 'capex of $20 billion',
        },
        'We expect capex of $20 billion this year.',
        12,
        '2026-09-30',
      ),
    ).toMatchObject({ reason: 'period-not-ahead' })
  })
})

// The lines the daily rule guidance-one-figure-per-call flagged on production on 2026-12-09
// (and nine calls whose lines sat just outside the view it reads), from the documents themselves.
describe('the lines flagged on 2026-12-09', () => {
  const FLAGGED = JSON.parse(fixtureText('fixtures/calls/flagged-guidance-2026-12-09.json')) as {
    stored: Parameters<typeof disagreeingGuidance>[0][number][]
    cut_range: { ticker: string; call_date: string; source_url: string; blocks: string[] }
    documents: {
      ticker: string
      call_date: string
      kind: string
      source_url: string
      sentences: DocSentence[]
    }[]
  }
  const spoken = (text: string): DocSentence => ({ text, page: null, at_ms: null, speaker: null })
  const read = (ticker: string, callDate: string, sentences: readonly DocSentence[]) => {
    const fy = callCompany(ticker).fy_end_month
    return extractStatements(sentences, {
      fyEndMonth: fy,
      reported: reportedQuarter(fy, callDate),
    })
  }
  /** One document's statements, by the last part of its URL. */
  const document = (file: string) => {
    const doc = FLAGGED.documents.find((d) => d.source_url.endsWith(file))!
    return read(doc.ticker, doc.call_date, doc.sentences)
  }
  const cutRange = htmlSentences(FLAGGED.cut_range.blocks.map((b) => `<p>${b}</p>`).join(''))

  it('is eight lines with two figures each, as production stored them', () => {
    const broken = disagreeingGuidance(FLAGGED.stored)
    expect(broken).toHaveLength(8)
    expect(broken).toContain('LITE 2026-08-11 Revenue, Q1 FY2027: $1.225B to $1.275B and $1.25B')
    expect(broken).toContain('COHR 2026-11-04 Revenue, FY2027: $4B and At least $100M and $3B')
  })

  it('keeps the band of a figure spoken without its dollar sign', () => {
    const usd = document('AMD2Q26EarningsCallTranscript.pdf').filter((s) => s.unit === 'USD')
    expect(usd).toMatchObject([{ metric: 'revenue', bound: 'range', low: 12.7e9, high: 13.3e9 }])
    // AMD's Q1 2024 transcript prints the same band as "billion-plus, or minus".
    expect(
      read('AMD', '2024-04-30', [
        spoken('We expect revenue to be approximately $5.7 billion-plus, or minus $300 million.'),
      ]),
    ).toMatchObject([{ bound: 'range', low: 5.4e9, high: 6e9 }])
  })

  it('reads growth against the words before the figure, not any in the sentence', () => {
    for (const [file, yoy, quarter] of [
      ['q22026991.htm', 41, 3],
      ['q32026991.htm', 66, 4],
    ] as const) {
      const growth = document(file).filter((s) => s.unit.startsWith('growth'))
      expect(growth).toMatchObject([
        { unit: 'growth_yoy', low: yoy, period: { fiscal_year: 2026, quarter } },
      ])
    }
    expect(document('AMD_Q3_2026_Earnings_Call.pdf')).toContainEqual(
      expect.objectContaining({ unit: 'growth_qoq', low: 27 }),
    )
  })

  it('gives GAAP and non-GAAP margins their own band, however "respectively" is printed', () => {
    for (const file of [
      'NVDA-Q1-2027-Earnings-Call-20-May-2026-5_00-PM-ET.pdf',
      'NVDA-Q4-2026-Earnings-Call-25-February-2026-5_00-PM-ET.pdf',
    ]) {
      expect(document(file).filter((s) => s.metric === 'gross_margin')).toMatchObject([
        { basis: 'gaap', bound: 'range', low: 74.4, high: 75.4 },
        { basis: 'non_gaap', bound: 'range', low: 74.5, high: 75.5 },
      ])
    }
    const lead = spoken('Total revenue is expected to be $54 billion, plus or minus 2%.')
    for (const text of [
      'GAAP and non-GAAP gross margins are expected to be 73.3%, 73.5%, respectively, plus or minus 50 basis points.',
      'GAAP and non-GAAP gross margins are expected to be 73.3% and 73.5% respectively , plus or minus 50 basis points.',
    ]) {
      const margins = read('NVDA', '2025-08-27', [lead, spoken(text)]).filter(
        (s) => s.metric === 'gross_margin',
      )
      expect(margins).toMatchObject([
        { basis: 'gaap', low: 72.8, high: 73.8 },
        { basis: 'non_gaap', low: 73, high: 74 },
      ])
    }
  })

  it('puts back a range the exhibit’s markup cut in two, and takes no low end alone', () => {
    expect(cutRange).toHaveLength(1)
    expect(read('COHR', '2026-11-04', cutRange)).toMatchObject([
      { metric: 'revenue', bound: 'range', low: 2.55e9, high: 2.75e9 },
    ])
    expect(read('COHR', '2026-11-04', [spoken(FLAGGED.cut_range.blocks[0]!)])).toEqual([])
  })

  it('takes no revenue from a milestone, and names the line a dash sets off', () => {
    const slides = document('d176836dex992.htm').filter((s) => s.unit === 'USD')
    expect(slides).toMatchObject([
      { metric: 'revenue', low: 2.55e9, high: 2.75e9, period: { quarter: 2 } },
      {
        metric: 'segment_revenue',
        segment: 'PhotonLink',
        bound: 'at_least',
        low: 100e6,
        period: { fiscal_year: 2027, quarter: 3, start: '2027-01-01', end: '2027-03-31' },
      },
    ])
  })

  it('reads a business line’s revenue as the line’s, not the company’s', () => {
    const qcom = document('Q4FY26-Earnings-Conference-Call_Transcript_11-5-26_Final.pdf')
    expect(qcom.filter((s) => s.low === 650e6)).toMatchObject([
      { metric: 'segment_revenue', segment: 'data center', bound: 'at_least' },
    ])
    expect(document('ex-991x922026x8k.htm').filter((s) => s.low === 73)).toMatchObject([
      { metric: 'segment_revenue', segment: 'Networking' },
    ])
    expect(
      read('AVGO', '2026-03-04', [
        spoken(
          '“Our AI revenue growth is accelerating, and we expect AI semiconductor revenue to be $10.7 billion in Q2.”',
        ),
      ]),
    ).toMatchObject([{ metric: 'ai_revenue', segment: 'AI semiconductor', low: 10.7e9 }])
  })

  it('takes no guide from a part, a change, another measure or another year', () => {
    const lows = (file: string) => document(file).map((s) => s.low)
    // "which includes approximately $25 billion", "other than the $100 million".
    expect(lows('earnings-fy-2026-q3')).not.toContain(25e9)
    expect(lows('Financial+Results.pdf')).not.toContain(100e6)
    // "grow revenue by more than $6.5 billion", "~$2.9B Net Proceeds".
    expect(lows('cls-20260331prcondensedfs.htm')).toEqual([19e9])
    expect(document('q1fy26earningsdeck.htm')).toEqual([])
    // "$400 million of segment EBITDA losses", "16%-18% segment EBITDA margin".
    expect(document('gevpressrelease4q25.htm').filter((s) => s.segment === null)).toMatchObject([
      { metric: 'revenue', unit: 'USD', low: 44e9, high: 45e9 },
    ])
    expect(
      read('INTC', '2025-10-23', [
        spoken(
          'We continue to anticipate 2025 gross capital investment will be approximately $18 billion, and we expect to deploy more than $27 billion of capex in 2025 vs. $17 billion deployed in 2024.',
        ),
      ]).map((s) => s.low),
    ).not.toContain(17e9)
  })

  it('places a figure in the period its own words name', () => {
    // "our initial 2027 annual outlook, with revenue of $40.0 billion".
    expect(document('cls-20260930prcondensedfs.htm').filter((s) => s.unit === 'USD')).toMatchObject(
      [
        { low: 21e9, period: { fiscal_year: 2026 } },
        { low: 40e9, period: { fiscal_year: 2027 } },
      ],
    )
    // "Q1 represents the trough in our annual margin trajectory … $6 billion to $7 billion … in the quarter".
    expect(
      document('26-February-2026-5-00-PM-ET.pdf').find((s) => s.low === 6e9)?.period,
    ).toMatchObject({ fiscal_year: 2026, quarter: 1 })
  })

  it('folds a single figure into the range it restates, and nothing else', () => {
    const range = { bound: 'range', low: 1.225e9, high: 1.275e9 }
    expect(restatesRange({ bound: 'about', low: 1.25e9, high: 1.25e9 }, range)).toBe(true)
    expect(restatesRange({ bound: 'about', low: 1.3e9, high: 1.3e9 }, range)).toBe(false)
    // A second range is the range a raise replaced as often as a restatement.
    expect(restatesRange({ bound: 'range', low: 1.23e9, high: 1.27e9 }, range)).toBe(false)
    const capex = { bound: 'range', low: 30e9, high: 35e9 }
    expect(restatesRange({ bound: 'at_least', low: 30e9, high: 30e9 }, capex)).toBe(true)
    expect(restatesRange({ bound: 'at_least', low: 6e9, high: 6e9 }, capex)).toBe(false)
  })

  it('serves every flagged call one figure a line once its documents are read', async () => {
    const deps = depsWith()
    const documents = [
      ...FLAGGED.documents,
      { ...FLAGGED.cut_range, kind: 'exhibit', sentences: cutRange },
    ]
    for (const [i, d] of documents.entries()) {
      const [doc] = await db
        .insert(schema.callDocuments)
        .values(
          docRow({
            id: `flagged-${i}`,
            ticker: d.ticker,
            call_date: d.call_date,
            kind: d.kind,
            url: d.source_url,
            source_url: d.source_url,
          }),
        )
        .returning()
      await settleDocument(db, deps, doc!, d.sentences)
    }
    const ctx = queryContext(fixtureText('sources.yaml'), null)
    const statements: CallStatement[] = []
    for (const ticker of new Set(documents.map((d) => d.ticker)))
      statements.push(...(await queryCallGuidance(db, ctx, { ticker })).statements)
    expect(disagreeingGuidance(statements)).toEqual([])

    const line = (ticker: string, callDate: string, unit: CallUnit, period: string) =>
      statements.filter(
        (s) =>
          s.ticker === ticker &&
          s.call_date === callDate &&
          s.metric === 'revenue' &&
          s.unit === unit &&
          s.period === period,
      )
    // The release's range, with the midpoint its CEO quotes folded in: one document, one source.
    const lite = line('LITE', '2026-08-11', 'USD', 'Q1 FY2027')
    expect(lite).toMatchObject([{ bound: 'range', low: 1.225e9, high: 1.275e9 }])
    expect(lite[0]!.sources).toHaveLength(1)
    // The release and the transcript now state the same range: one statement, both sources.
    const amd = line('AMD', '2026-08-04', 'USD', 'Q3 2026')
    expect(amd).toMatchObject([{ bound: 'range', low: 12.7e9, high: 13.3e9 }])
    expect(amd[0]!.sources.map((s) => s.source).sort()).toEqual(['exhibit', 'transcript'])
    // The floor the CEO gave folds into the CFO's range; the quarter's capex is its own line.
    const capex = statements.filter((s) => s.ticker === 'CRWV' && s.metric === 'capex')
    expect(capex.map((s) => [s.period, s.low, s.high])).toEqual([
      ['Q1 2026', 6e9, 7e9],
      ['2026', 30e9, 35e9],
    ])
  })
})

// HPE's 2026-11-23 call, flagged by guidance-one-figure-per-call on 2026-12-11 (#996): two
// segments' growth guides stored as the company's FY2027 revenue beside its own.
describe('the segment lines HPE guided on 2026-11-23', () => {
  const said = (...texts: string[]) =>
    texts.map((text): DocSentence => ({ text, page: null, at_ms: null, speaker: null }))
  const hpe = (...texts: string[]) =>
    extractStatements(said(...texts), {
      fyEndMonth: callCompany('HPE').fy_end_month,
      reported: reportedQuarter(callCompany('HPE').fy_end_month, '2026-11-23'),
    }).map((s) => [s.metric, s.segment, s.unit, s.low, s.high])

  it('reads a lowercase line that ends like a verb as the line', () => {
    expect(
      hpe(
        'For fiscal 2027, we now expect consolidated revenue to grow 27% to 35%, with approximately 46% of revenue in the first half and 54% in the second half.',
        'We expect networking revenue to grow 11% to 13%, with growth accelerating as the year progresses.',
      ),
    ).toEqual([
      ['revenue', null, 'growth_yoy', 27, 35],
      ['segment_revenue', 'networking', 'growth_yoy', 11, 13],
    ])
  })

  it('finds the line a comma lead names when a page header runs into the sentence', () => {
    // The stored quote starts "…In Cloud and AI": the PDF text put words before the lead.
    // The header below stands in for them; the transcript host is not reachable from here.
    expect(
      hpe(
        'For fiscal 2027, we now expect consolidated revenue to grow 27% to 35%.',
        'Hewlett Packard Enterprise Earnings Conference Call 9 In Cloud and AI, we expect revenue to grow 68% to 78%, reflecting sustained demand, higher ASPs in traditional servers, and greater AI revenue conversion.',
      ),
    ).toEqual([
      ['revenue', null, 'growth_yoy', 27, 35],
      ['ai_revenue', 'Cloud and AI', 'growth_yoy', 68, 78],
    ])
  })

  it('keeps a lead out of the next clause', () => {
    expect(
      hpe(
        'For fiscal 2027, in our outlook. In Cloud and AI, demand stays strong; we now expect consolidated revenue to grow 27% to 35%.',
      ),
    ).toEqual([['revenue', null, 'growth_yoy', 27, 35]])
  })
})
