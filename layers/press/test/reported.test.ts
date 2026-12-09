import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'

import figureRowsFixture from '~~/fixtures/reported/gkg-figure-rows.tsv?raw'
import gkgFixture from '~~/fixtures/track-record/gkg-20260929183000.gkg.csv?raw'
import { submitJudgeRun } from '../../core/server/pipeline/judge/submit'
import { amountsIn, figureHeadline, labsIn } from '../server/pipeline/reported/figures'
import {
  applyFigureReadings,
  figureFailure,
  figureReview,
  perUnitOfTime,
  reviewId,
  type JudgeFigure,
} from '../server/pipeline/reported/review'
import {
  articleId,
  figureBackfill,
  recordFigureFile,
  storeFigureRows,
} from '../server/pipeline/reported/store'
import { parseGkgRow } from '../server/pipeline/track-record/gkg'
import { recordGkgFile } from '../server/pipeline/track-record/search'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'

// Reported figures: the headline matcher, storing figure rows from a GKG file
// (first read and backfill), the judge's gate, and the /revenue payload. No
// network and no model: the rows are real GDELT rows read 2026-11-07 from
// files between 2026-09-04 and 2026-11-02, and the readings are written here.

const sourcesYaml = fixtureText('sources.yaml')
const NOW = new Date('2026-11-07T12:00:00Z')

const figureRows = figureRowsFixture.split('\n').filter((l) => l.trim())
const articles = figureRows.map((row) => ({ row, article: parseGkgRow(row)! }))
const stampOf = (iso: string) => iso.replace(/[-:TZ]/g, '').slice(0, 14)
/** A file's fixture rows as the job reports them, compacted like a mention. */
const rowsAt = (stamp: string) =>
  articles
    .filter((a) => stampOf(a.article.seen_at) === stamp)
    .map(({ article: { record_id, outlet, url, title } }) => ({ record_id, outlet, url, title }))
const byTitle = (part: string) => articles.find((a) => a.article.title.includes(part))!

async function reset() {
  await db.delete(schema.opsEvents)
  await db.delete(schema.reportedFigures)
  await db.delete(schema.reportedReviews)
  await db.delete(schema.reportedArticles)
  await db.delete(schema.gdeltFiles)
}

/** A file the track record already read, as gdelt_files held it before figures existed. */
async function readBefore(stamp: string, status: 'ok' | 'missing' = 'ok') {
  await db.insert(schema.gdeltFiles).values({
    stamp,
    url: `http://data.gdeltproject.org/gdeltv2/${stamp}.gkg.csv.zip`,
    status,
    rows: 0,
    matched: 0,
    raw_key: null,
    fetched_at: '2026-11-01T00:00:00.000Z',
    recorded_at: '2026-11-01T00:00:00.000Z',
  })
}

/** Every fixture row stored, as the backfill would leave them. */
async function storeAll() {
  const stamps = [...new Set(articles.map((a) => stampOf(a.article.seen_at)))]
  for (const stamp of stamps) {
    await storeFigureRows(db, { stamp, fetched_at: NOW.toISOString(), rows: rowsAt(stamp) }, NOW)
  }
}

beforeEach(reset)

describe('the headline matcher', () => {
  it('reads every amount a headline writes, with its currency and value', () => {
    expect(amountsIn('OpenAI seeks $30bn at a $1.4tn valuation as revenue nears $70bn')).toEqual([
      { text: '$30bn', currency: 'USD', value: 30e9 },
      { text: '$1.4tn', currency: 'USD', value: 1.4e12 },
      { text: '$70bn', currency: 'USD', value: 70e9 },
    ])
    expect(amountsIn('DeepSeek reportedly set to raise more than US$12B ahead of IPO')).toEqual([
      { text: 'US$12B', currency: 'USD', value: 12e9 },
    ])
    expect(amountsIn('Mistral raises €1.7bn, or 2 billion euros by another count')).toEqual([
      { text: '€1.7bn', currency: 'EUR', value: 1.7e9 },
      { text: '2 billion euros', currency: 'EUR', value: 2e9 },
    ])
    expect(amountsIn('Anthropic eyes USD 518 billion AI buildout')[0]).toMatchObject({
      currency: 'USD',
      value: 518e9,
    })
    expect(amountsIn('Anthropic has $40,000,000,000 in the bank')[0]!.value).toBe(40e9)
  })

  it('drops a per-unit price and anything under a million', () => {
    expect(amountsIn('Anthropic makes $2.08 in revenue for every compute dollar')).toEqual([])
    expect(amountsIn('OpenAI offers a $500 bonus')).toEqual([])
  })

  it('names xAI only in its own casing', () => {
    expect(labsIn('xAI raises $20 billion')).toEqual(['xai'])
    expect(labsIn('XAI token rallies')).toEqual([])
    expect(labsIn('OpenAI and Anthropic race to raise')).toEqual(['openai', 'anthropic'])
  })

  it('keeps every fixture headline and none of the track record’s', () => {
    for (const { article } of articles) expect(figureHeadline(article.title)).not.toBeNull()
    for (const row of gkgFixture.split('\n').filter((l) => l.trim())) {
      const article = parseGkgRow(row)
      if (article) expect(figureHeadline(article.title)).toBeNull()
    }
    expect(figureHeadline('OpenAI foundation gifts a cancer center $40 million')).toBeNull()
    expect(figureHeadline('Anthropic revenue grows fast')).toBeNull()
  })
})

describe('storing figure rows', () => {
  it('finds a new file’s figure headlines among the rows it keeps, and marks it read for figures', async () => {
    const stamp = '20261102181500'
    await readBefore('20261102180000')
    const mention = (row: ReturnType<typeof rowsAt>[number]) => ({ ...row, names: ['Anthropic'] })
    const other = { ...rowsAt('20261001160000')[0]!, title: 'Anthropic opens a Tokyo office' }
    const outcome = await recordGkgFile(
      db,
      {
        stamp,
        fetched_at: NOW.toISOString(),
        status: 'ok',
        rows: 1200,
        mentions: [...rowsAt(stamp).map(mention), mention(other)],
      },
      NOW,
    )
    expect(outcome).toMatchObject({ recorded: true, mentions: 3, figures: 2 })
    const [file] = await db
      .select()
      .from(schema.gdeltFiles)
      .where(eq(schema.gdeltFiles.stamp, stamp))
    expect(file!.figures_at).toBe(NOW.toISOString())
    const stored = await db.select().from(schema.reportedArticles)
    expect(stored).toHaveLength(2)
    expect(stored[0]).toMatchObject({
      published_at: '2026-11-02T18:15:00.000Z',
      source_url: `http://data.gdeltproject.org/gdeltv2/${stamp}.gkg.csv.zip`,
    })
    expect(stored.map((a) => a.record_id).sort()).toEqual(
      rowsAt(stamp)
        .map((r) => r.record_id)
        .sort(),
    )
  })

  it('backfills a file read before figures existed, once, and skips a missing one', async () => {
    await readBefore('20261009043000')
    await readBefore('20261001160000')
    await readBefore('20261001161500', 'missing')
    expect((await figureBackfill(db)).map((f) => f.stamp)).toEqual([
      '20261001160000',
      '20261009043000',
    ])
    const post = (stamp: string) =>
      recordFigureFile(db, { stamp, fetched_at: NOW.toISOString(), figures: rowsAt(stamp) }, NOW)
    expect(await post('20261001160000')).toEqual({ recorded: true, articles: 1, rejected: 0 })
    expect(await post('20261001160000')).toEqual({ recorded: false, reason: 'not-pending' })
    expect(await post('20261001161500')).toEqual({ recorded: false, reason: 'not-pending' })
    expect(await post('20261104120000')).toEqual({ recorded: false, reason: 'not-pending' })
    expect((await figureBackfill(db)).map((f) => f.stamp)).toEqual(['20261009043000'])
  })

  it('refuses a posted row whose headline is no figure', async () => {
    await readBefore('20261009043000')
    const [row] = rowsAt('20261009043000')
    expect(
      await recordFigureFile(
        db,
        {
          stamp: '20261009043000',
          fetched_at: NOW.toISOString(),
          figures: [row!, { ...row!, url: 'https://example.com/x', title: 'OpenAI hires a CFO' }],
        },
        NOW,
      ),
    ).toEqual({ recorded: true, articles: 1, rejected: 1 })
  })
})

describe('the figure gate', () => {
  const seeks = () => byTitle('OpenAI seeks $30bn')
  const figure = (over: Partial<JudgeFigure>): JudgeFigure => ({
    lab: 'openai',
    metric: 'valuation',
    basis: 'sought',
    amount: '$1.4tn',
    period: null,
    ...over,
  })

  it('offers each headline once, at its earliest copy, with its labs and amounts', async () => {
    await storeAll()
    const review = await figureReview(db)
    expect(review).toHaveLength(articles.length)
    expect(review.map((r) => r.published_at)).toEqual([...review.map((r) => r.published_at)].sort())
    expect(review.find((r) => r.article_id === articleId(seeks().article.url))).toMatchObject({
      labs: ['openai'],
      amounts: [{ text: '$30bn' }, { text: '$1.4tn' }, { text: '$70bn' }],
    })
  })

  it('holds a label only when its lab, amount and period are in the headline', () => {
    const title = seeks().article.title
    expect(figureFailure(title, figure({}))).toBeNull()
    expect(figureFailure(title, figure({ lab: 'anthropic' }))?.reason).toBe('lab-not-in-headline')
    expect(figureFailure(title, figure({ amount: '$1.4 trillion' }))?.reason).toBe(
      'amount-not-in-headline',
    )
    expect(figureFailure(title, figure({ period: '2027' }))?.reason).toBe('period-not-in-headline')
  })

  it('stores a reading once, rejects an invented amount, and records a headline with none', async () => {
    await storeAll()
    const id = articleId(seeks().article.url)
    const gift = articleId(byTitle('SoftBank launches $11 billion').article.url)
    const report = await applyFigureReadings(
      db,
      [
        {
          article_id: id,
          figures: [
            figure({ metric: 'funding', amount: '$30bn' }),
            figure({}),
            figure({ metric: 'revenue_run_rate', basis: 'reported', amount: '$70bn' }),
          ],
        },
        { article_id: gift, figures: [] },
        {
          article_id: articleId(byTitle('Mistral Raises').article.url),
          figures: [figure({ lab: 'mistral', metric: 'funding', amount: '$3.5 billion' })],
        },
        { article_id: 'f'.repeat(64), figures: [] },
      ],
      NOW,
    )
    expect(report.accepted).toBe(2)
    expect(report.inserted).toBe(3)
    expect(report.rejected.map((r) => r.reason)).toEqual([
      'amount-not-in-headline',
      'unknown-article',
    ])
    const rows = await db.select().from(schema.reportedFigures)
    expect(rows.find((r) => r.metric === 'valuation')).toMatchObject({
      lab: 'openai',
      basis: 'sought',
      currency: 'USD',
      amount: 1.4e12,
      amount_text: '$1.4tn',
      published_at: '2026-10-01T16:00:00.000Z',
      source_url: seeks().article.url,
    })
    expect(await db.select().from(schema.reportedReviews)).toHaveLength(2)

    const again = await applyFigureReadings(db, [{ article_id: id, figures: [] }], NOW)
    expect(again).toEqual({ accepted: 0, inserted: 0, withdrawn: 0, compared: 0, rejected: [] })
    expect((await figureReview(db)).map((r) => r.article_id)).not.toContain(id)
  })

  // The judge once read a block of other outlets' headlines on the same stories
  // as a repeat. A headline it rated, figures or none, never returns.
  it('retires every headline it reads, figures or none, and ignores a second reading', async () => {
    await storeAll()
    const id = articleId(seeks().article.url)
    const none = (await figureReview(db, 4)).map((r) => r.article_id).filter((a) => a !== id)
    const body = JSON.stringify({
      alerts: [],
      figures: [
        { article_id: id, figures: [figure({})] },
        ...none.map((article_id) => ({ article_id, figures: [] })),
      ],
      judged_through: NOW.toISOString(),
      change_ids_seen: [],
    })
    const first = await submitJudgeRun(db, body, { now: NOW })
    expect(first.figures).toEqual({
      accepted: none.length + 1,
      inserted: 1,
      withdrawn: 0,
      compared: 0,
      rejected: [],
    })

    const rated = new Set([id, ...none])
    const next = await figureReview(db)
    expect(next).toHaveLength(articles.length - rated.size)
    expect(next.filter((r) => rated.has(r.article_id))).toEqual([])

    const again = await submitJudgeRun(db, body, { now: new Date(NOW.getTime() + 3600_000) })
    expect(again.figures).toEqual({
      accepted: 0,
      inserted: 0,
      withdrawn: 0,
      compared: 0,
      rejected: [],
    })
    expect(await db.select().from(schema.reportedReviews)).toHaveLength(rated.size)
    expect(await db.select().from(schema.reportedFigures)).toHaveLength(1)
  })

  it('takes readings through the judge’s POST body, and refuses a key the contract lacks', async () => {
    await storeAll()
    const id = articleId(seeks().article.url)
    const body = (figures: unknown) =>
      JSON.stringify({
        alerts: [],
        figures,
        judged_through: NOW.toISOString(),
        change_ids_seen: [],
      })
    const ok = await submitJudgeRun(db, body([{ article_id: id, figures: [figure({})] }]), {
      now: NOW,
    })
    expect(ok.figures).toMatchObject({ accepted: 1, inserted: 1 })
    const smuggled = await submitJudgeRun(
      db,
      body([{ article_id: id, figures: [{ ...figure({}), confidence: 0.9 }] }]),
      { now: NOW },
    )
    expect(smuggled.gate_rejection).not.toBeNull()
  })
})

describe('the page payload', () => {
  const ctx = (at: string | null = null) => queryContext(sourcesYaml, null, () => NOW, at)

  it('dates a report by its quarter and takes the middle of its amounts', () => {
    expect(quarterOf('2026-11-02T18:15:00.000Z')).toBe('2026-Q4')
    expect(quarterOf('2026-09-29T16:15:00.000Z')).toBe('2026-Q3')
    expect(middle([20e9, 70e9, 50e9])).toBe(50e9)
    expect(middle([20e9, 70e9])).toBe(45e9)
  })

  it('shows the newest report and a quarter median, kept apart from talks and forecasts', async () => {
    await storeAll()
    await readBefore('20261009091500')
    const runRate = (start: string, amount: string) => ({
      article_id: articleId(byTitle(start).article.url),
      figures: [
        { lab: 'openai', metric: 'revenue_run_rate', basis: 'reported', amount, period: null },
      ] as JudgeFigure[],
    })
    await applyFigureReadings(
      db,
      [
        runRate('annual recurring revenue nears', '$70 billion'),
        runRate('OpenAI seeks $30bn', '$70bn'),
        {
          article_id: articleId(byTitle('DeepSeek reportedly set to raise').article.url),
          figures: [
            { lab: 'deepseek', metric: 'funding', basis: 'sought', amount: 'US$12B', period: null },
          ],
        },
      ],
      new Date('2026-11-05T00:00:00Z'),
    )

    const data = await queryReported(db, ctx())
    expect(data.series).toHaveLength(1)
    const [openai] = data.series
    expect(openai).toMatchObject({ lab: 'openai', metric: 'revenue_run_rate', currency: 'USD' })
    expect(openai!.latest.published_at).toBe('2026-10-01T16:00:00.000Z')
    expect(openai!.quarters).toEqual([
      { quarter: '2026-Q4', median: 70e9, low: 70e9, high: 70e9, reports: 1, outside: 0 },
      { quarter: '2026-Q3', median: 70e9, low: 70e9, high: 70e9, reports: 1, outside: 0 },
    ])
    expect(data.recent.map((h) => h.basis)).toEqual(['sought', 'reported', 'reported'])
    expect(data.coverage).toMatchObject({ files_waiting: 1, unread: articles.length - 3 })

    const before = await queryReported(db, ctx('2026-11-04T00:00:00.000Z'))
    expect(before.series).toEqual([])
    expect(before.coverage.unread).toBe(0)
  })
})

// Before these rules the judge read OpenAI's ad business ($1 billion run rate) as
// OpenAI's own run rate, and "$2 billion per month" as a year's revenue. The
// titles are real headlines from production's reported_articles.
describe('the revenue rules', () => {
  const ctx = (at: string | null = null) => queryContext(sourcesYaml, null, () => NOW, at)
  const label = (over: Partial<JudgeFigure>): JudgeFigure => ({
    lab: 'openai',
    metric: 'revenue_run_rate',
    basis: 'reported',
    amount: '$1 billion',
    period: null,
    ...over,
  })

  it('refuses a revenue amount the headline gives per month, week or day', () => {
    const cases: [string, string, boolean][] = [
      [
        'OpenAI raises a record $122 billion as revenue crosses $2 billion per month',
        '$2 billion',
        true,
      ],
      [
        'OpenAI raises a record $122 billion as revenue crosses $2 billion per month',
        '$122 billion',
        false,
      ],
      ['OpenAI API Surges to $1B Monthly Revenue, Eclipsing ChatGPT Growth', '$1B', true],
      ['ChatGPT creator OpenAI is reportedly earning $80 million a month', '$80 million', true],
      [
        'Sources: Sam Altman told staff that OpenAI is generating revenue at a pace of $1.3B a year, implying it is generating $100M+/month',
        '$100M',
        true,
      ],
      [
        'Sources: Sam Altman told staff that OpenAI is generating revenue at a pace of $1.3B a year, implying it is generating $100M+/month',
        '$1.3B',
        false,
      ],
      [
        "OpenAI's Annualized Revenue Holds at About $50 Billion Through November",
        '$50 Billion',
        false,
      ],
    ]
    for (const [title, amount, refused] of cases) {
      expect(perUnitOfTime(title, amount), `${amount} in ${title}`).toBe(refused)
    }
    const month = cases[0]![0]
    expect(figureFailure(month, label({ metric: 'revenue', amount: '$2 billion' }))).toEqual({
      reason: 'revenue-per-unit-of-time',
      detail: '$2 billion',
    })
    // A round is a round, whatever else the headline says per month.
    expect(figureFailure(month, label({ metric: 'funding', amount: '$122 billion' }))).toBeNull()
  })

  it('reads an old revenue headline again, withdraws what it drops, and keeps as_of', async () => {
    const T0 = '2026-11-10T00:00:00.000Z'
    const T1 = new Date('2026-12-04T06:00:00Z')
    const old = async (n: number, title: string, published_at: string, f?: JudgeFigure) => {
      const id = n.toString(16).padStart(64, '0')
      const title_key = title.toLowerCase()
      const url = `https://example.com/${n}`
      await db.insert(schema.reportedArticles).values({
        id,
        title_key,
        title,
        outlet: 'example.com',
        url,
        published_at,
        found_at: T0,
        record_id: `r${n}`,
        source_url: url,
        fetched_at: T0,
      })
      // Read before the revenue rules: revenue_at is null.
      await db.insert(schema.reportedReviews).values({
        id: reviewId(title_key),
        title_key,
        figures: f ? 1 : 0,
        judged_at: T0,
        deals_at: T0,
      })
      if (f) {
        await db.insert(schema.reportedFigures).values({
          id: contentHash({
            title_key,
            lab: f.lab,
            metric: f.metric,
            basis: f.basis,
            amount: f.amount,
          }),
          title_key,
          article_id: id,
          lab: f.lab,
          metric: f.metric,
          basis: f.basis,
          counterparty: null,
          currency: 'USD',
          amount: amountsIn(title).find((a) => a.text === f.amount)!.value,
          amount_text: f.amount,
          period: null,
          published_at,
          judged_at: T0,
          source_url: url,
          fetched_at: T0,
        })
      }
      return id
    }
    const ads = await old(
      1,
      "OpenAI's ad business hits $1 billion annualized revenue run rate",
      '2026-08-31T12:00:00.000Z',
      label({}),
    )
    const whole = await old(
      2,
      'OpenAI tops $25 billion in annualized revenue as enterprise demand surges',
      '2026-03-05T12:00:00.000Z',
      label({ amount: '$25 billion' }),
    )
    // No revenue label, so nothing to read again.
    await old(
      3,
      'OpenAI valued at $500 billion in share sale',
      '2026-10-02T12:00:00.000Z',
      label({
        metric: 'valuation',
        amount: '$500 billion',
      }),
    )

    expect((await figureReview(db)).map((r) => r.article_id)).toEqual([whole, ads])

    const report = await applyFigureReadings(
      db,
      [
        { article_id: ads, figures: [] },
        { article_id: whole, figures: [label({ amount: '$25 billion' })] },
      ],
      T1,
    )
    expect(report).toEqual({ accepted: 2, inserted: 0, withdrawn: 1, compared: 0, rejected: [] })

    const rows = await db.select().from(schema.reportedFigures)
    expect(rows.find((r) => r.article_id === ads)!.withdrawn_at).toBe(T1.toISOString())
    // Given again: the same row, as it was.
    expect(rows.find((r) => r.article_id === whole)).toMatchObject({
      judged_at: T0,
      withdrawn_at: null,
    })
    const [review] = await db
      .select()
      .from(schema.reportedReviews)
      .where(
        eq(
          schema.reportedReviews.id,
          reviewId("openai's ad business hits $1 billion annualized revenue run rate"),
        ),
      )
    expect(review).toMatchObject({ judged_at: T0, revenue_at: T1.toISOString() })

    const now = await queryReported(db, ctx())
    const runRate = now.series.find((s) => s.metric === 'revenue_run_rate')!
    expect(runRate.latest.amount).toBe(25e9)
    expect(runRate.quarters.map((q) => q.quarter)).toEqual(['2026-Q1'])
    expect(now.recent.map((h) => h.amount)).not.toContain(1e9)

    // Before the second reading, the payload is what it was then.
    const then = await queryReported(db, ctx('2026-12-01T00:00:00.000Z'))
    expect(then.series.find((s) => s.metric === 'revenue_run_rate')!.latest.amount).toBe(1e9)

    // Nothing is offered or kept a third time.
    expect(await figureReview(db)).toEqual([])
    const again = await applyFigureReadings(
      db,
      [{ article_id: whole, figures: [] }],
      new Date('2026-12-05T00:00:00Z'),
    )
    expect(again).toMatchObject({ accepted: 0, withdrawn: 0 })
  })

  it('reads a new headline under the rules once, with no second reading owed', async () => {
    await storeAll()
    const id = articleId(byTitle('OpenAI seeks $30bn').article.url)
    await applyFigureReadings(db, [{ article_id: id, figures: [label({ amount: '$70bn' })] }], NOW)
    expect((await figureReview(db)).map((r) => r.article_id)).not.toContain(id)
  })
})
