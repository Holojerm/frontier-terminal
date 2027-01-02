import { env } from 'cloudflare:test'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { fillFromFixtures, type FixtureFillReport } from '../server/dev/fixture-fill'
import { compareRows } from '../app/utils/compare-table'
import { powerCell, readoutCells, tiedCell } from '../app/utils/readout'
import { buildTearSheet } from '../app/utils/tear-sheet'
import { releasesInput } from '../app/utils/tear-sheet-panels'
import { PAYLOADS } from '#server/registries/payloads'
import { feedFigureGap, feedGap } from '#layers/core/app/utils/feed-gap'
import { fixtureText, raw } from '#layers/core/test/pipeline/fixtures'
import { memoryStore } from '#layers/core/test/pipeline/harness'
import { queryListedHiring } from '#layers/talent/server/listed-hiring/query'

// A virtual module of the Nitro build, which the digest's input reads.
const yaml = vi.hoisted(() => ({ text: '' }))
vi.mock('raw:~~/sources.yaml', () => ({
  get default() {
    return yaml.text
  },
}))

// The offline fill, as dev:fixtures and the browser suites run it. The suites
// sweep whatever the fill stores, so a page whose rows the fill stops reaching
// would go back to being checked as an empty state with every gate green.
// These pin the rows the filed-figure pages need: /exposure, /dependencies,
// /ground-truth and /revenue.

// Six polls of every fixture source, then the recipes and theses, in workerd.
const FILL = 120_000

const sourcesYaml = fixtureText('sources.yaml')
yaml.text = sourcesYaml

// Advances a second per read, so the time-derived snapshot ids stay unique.
let clock = Date.parse('2026-11-20T02:00:00Z')
const now = () => new Date((clock += 1000))
const ctx = () => queryContext(sourcesYaml, null, now)

let report: FixtureFillReport

beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  report = await fillFromFixtures({
    db,
    raw,
    readRaw: async (key) => (await env.BLOB.get(key))?.text() ?? null,
    lock: memoryStore(),
    sourcesYaml,
    read: fixtureText,
    now,
    surveyLockRetry: { retries: 0, delayMs: 0 },
  })
}, FILL)

describe('the fixture fill', () => {
  it('runs every poll and reads every filed-facts document it asks for', () => {
    expect(report.polls.map((p) => p.status)).toEqual(report.polls.map(() => 'ran'))
    expect(report.filed_facts.deferred).toBe(0)
    const failed = report.filed_facts.reads.filter((r) => r.status === 'failed')
    expect(failed).toEqual([])
    const kinds = (kind: string) => report.filed_facts.reads.filter((r) => r.kind === kind)
    expect(kinds('companyfacts').map((r) => r.ticker)).toEqual([
      'MSFT',
      'GOOGL',
      'AMZN',
      'META',
      'ORCL',
    ])
    expect(kinds('instance').map((r) => r.ticker)).toEqual(['MSFT', 'GOOGL', 'AMZN'])
    expect(kinds('release').map((r) => r.ticker)).toEqual(['GOOGL', 'AMZN', 'META', 'ORCL'])
  })

  it('gives /incidents the status feeds and a monthly series from them', async () => {
    const { incidents, monthly } = await queryIncidents(db, ctx())
    expect(new Set(incidents.map((i) => i.provider)).size).toBeGreaterThan(3)
    expect(monthly!.labs.find((l) => l.provider === 'openai')!.incidents).toBe(25)
  })

  it('gives /exposure a series per filer and the facts on each lab', async () => {
    const { filers, series } = await queryExposure(db, ctx())
    expect(filers.map((f) => f.ticker).sort()).toEqual(['AMZN', 'GOOGL', 'META', 'MSFT', 'ORCL'])
    for (const f of filers) expect(series.some((s) => s.ticker === f.ticker)).toBe(true)
    expect(series.some((s) => s.group === 'openai' && s.ticker === 'MSFT')).toBe(true)
    expect(series.some((s) => s.group === 'anthropic' && s.ticker === 'AMZN')).toBe(true)
  })

  it('gives /credit the committed term sheets and CoreWeave’s notes', async () => {
    expect(report.credit.rate_limited).toBe(false)
    expect(report.credit.read.filter((r) => r.status === 'failed')).toEqual([])
    const data = await queryCredit(db)
    const oracle = data.issuers.find((i) => i.ticker === 'ORCL')!
    expect(oracle.deals.map((d) => d.spread_5y)).toEqual([115, 275])
    const coreweave = data.issuers.find((i) => i.ticker === 'CRWV')!
    expect(coreweave.deals.length).toBeGreaterThan(0)
  })

  it('gives /credit the committed 10-Qs’ off-balance-sheet obligations', async () => {
    expect(report.obligations.rate_limited).toBe(false)
    expect(report.obligations.read.filter((r) => r.status === 'failed')).toEqual([])
    const data = await queryObligations(db)
    const latest = (ticker: string, kind: ObligationKind) =>
      data.issuers.find((i) => i.ticker === ticker)!.series.find((s) => s.kind === kind)!.latest
    expect(latest('ORCL', 'lease-not-commenced').value).toBe(288e9)
    expect(latest('NVDA', 'guarantee').value).toBe(108.5e9)
    expect(latest('META', 'residual-value-guarantee').value).toBe(41_493e6)
  })

  it('gives /credit the committed raise filings: CoreWeave’s June notes and December shares', async () => {
    expect(report.raises.rate_limited).toBe(false)
    expect(report.raises.read.filter((r) => r.status === 'failed')).toEqual([])
    const data = await queryRaises(db)
    const coreweave = data.issuers.find((i) => i.ticker === 'CRWV')!
    const shares = coreweave.raises.find((r) => r.instrument === 'common-stock')!
    // Its fee exhibit is the feed’s primary document: read through the filing index.
    expect(shares).toMatchObject({ amount: 2_999_999_785, price: 60, warrants: 50_000_000 })
    expect(shares.source_url).toMatch(/coreweave-finalprosupp\.htm$/)
    const notes = coreweave.raises.filter((r) => r.instrument === 'notes' && r.event === 'closed')
    expect(notes.map((n) => [n.currency, n.amount])).toEqual(
      expect.arrayContaining([
        ['USD', 1_250_000_000],
        ['EUR', 2_000_000_000],
      ]),
    )
    expect(coreweave.filings.not_a_raise).toBeGreaterThan(0)
  })

  it('gives /credit the cash-flow check, the at-the-market sales and the Form D rounds', async () => {
    expect(report.financing.rate_limited).toBe(false)
    expect(report.financing.read.map((r) => r.status)).toEqual(
      report.financing.read.map(() => 'read'),
    )
    expect(report.form_d.read.map((r) => r.status)).toEqual(report.form_d.read.map(() => 'read'))
    const data = await queryRaises(db)
    const hut = data.issuers.find((i) => i.ticker === 'HUT')!
    const nine = hut.financing.find((f) => f.period_end === '2026-09-30' && f.months === 9)!
    expect(nine.filed.debt).toBe(7_700_000_000)
    expect(nine.filed.atm).toBe(120_120_000 + 144_088_000)
    expect(hut.atm_sales.length).toBeGreaterThan(0)
    const oracle = data.issuers.find((i) => i.ticker === 'ORCL')!
    expect(oracle.atm_sales.map((a) => a.amount)).toEqual([19_900_000_000])
    const crusoe = data.private.find((p) => p.entity_id === 'crusoe')!
    // The 2024 amendment and the three notices since: four offerings, one notice each.
    expect(crusoe.offerings).toHaveLength(4)
    expect(crusoe.sold_usd).toBeGreaterThan(3_108_543_889)
    expect(data.private.find((p) => p.entity_id === 'lambda')!.sold_usd).toBe(0)
  })

  it('gives /credit the campus vehicles’ notes, marked by the funds that hold them', async () => {
    expect(report.spv.searched).toEqual(['beignet', 'rd-michigan'])
    expect(report.spv.read.map((r) => r.status)).toEqual(['read', 'read', 'read'])
    const { vehicles } = await queryRaises(db)
    const beignet = vehicles.find((v) => v.id === 'beignet')!
    expect(beignet.notes[0]!.marks.map((m) => m.period)).toEqual(['2026-09-30', '2026-06-30'])
    expect(vehicles.find((v) => v.id === 'rd-michigan')!.notes[0]!.coupon).toBe(7.5)
  })

  it('gives /revenue a lab’s prospectus, both registration filings read', async () => {
    const { issuers } = await queryProspectus(db, ctx())
    expect(issuers.map((i) => i.provider)).toEqual(['anthropic'])
    const [anthropic] = issuers
    expect(anthropic!.filings.map((f) => f.form)).toEqual(['S-1/A', 'S-1'])
    expect(anthropic!.statement.lines.length).toBeGreaterThan(0)
    expect(anthropic!.commitments.length).toBeGreaterThan(0)
    expect(anthropic!.concentration.length).toBeGreaterThan(0)
    expect(anthropic!.risk_factors.latest.sections.length).toBeGreaterThan(0)
    expect(anthropic!.risk_factors.diffs.length).toBeGreaterThan(0)

    const revenue = await queryRevenue(db, ctx())
    const lab = revenue.providers.find((p) => p.provider === 'anthropic')
    expect(lab?.periods.length).toBeGreaterThan(0)
  })

  it('gives /dependencies a line in each direction and a sized lab', async () => {
    const { nodes, edges } = await queryDependencies(db, ctx())
    expect(edges.some((e) => e.kind === 'buys')).toBe(true)
    expect(edges.some((e) => e.kind === 'funds')).toBe(true)
    expect(edges.map((e) => e.id)).toEqual(
      expect.arrayContaining(['MSFT>openai:funds', 'AMZN>anthropic:funds']),
    )
    expect(nodes.find((n) => n.id === 'anthropic')?.contracts?.value).toBeGreaterThan(0)
    expect(nodes.find((n) => n.id === 'MSFT')?.capex?.value).toBeGreaterThan(0)
  })

  it('gives /ground-truth guidance to score against a filed year', async () => {
    const { guidance } = await queryGroundTruth(db, ctx())
    expect(guidance.rows.map((r) => r.ticker).sort()).toEqual(['AMZN', 'GOOGL', 'META', 'ORCL'])
  })
})

// DESIGN.md › Empty states and gaps: why a figure is absent is decided once, by the layer
// that owns the dataset. Every measure the lab page, the tear sheet and compare all print
// is built here from the filled store the way each page builds it, for every lab, and the
// gap each states (or the fact that it prints a value) has to be the same everywhere.
describe('one gap per figure', () => {
  type Stated = { title: string; reason: string | null } | null
  const stated = (gap: Gap | null | undefined): Stated =>
    gap ? { title: gap.title, reason: gap.reason } : null

  it('states one label and reason for a measure on every surface that prints it', async () => {
    const [
      prices,
      revenue,
      rankings,
      hiring,
      incidents,
      adoption,
      power,
      listed,
      probes,
      capability,
    ] = await Promise.all([
      queryPrices(db, ctx()),
      queryRevenue(db, ctx()),
      queryRankings(db, ctx()),
      queryHiringHistory(db, ctx()),
      queryIncidents(db, ctx()),
      queryAdoption(db),
      queryDataCenters(db),
      queryListed(db, ctx()),
      queryProbes(db, ctx()),
      queryCapability(db, ctx()),
    ])
    const lab_inputs = { prices, revenue, rankings, hiring, incidents, alerts: [] }
    const ramp = adoption.ramp && {
      months: adoption.ramp.months,
      series: adoption.ramp.series,
      source: adoption.ramp.source,
    }

    const seen = { gaps: 0, values: 0 }
    const labels = new Set<string>()
    for (const [i, lab] of LABS.entries()) {
      const display = LAB_DISPLAY[lab]
      const other = LABS[(i + 1) % LABS.length]!
      const mine = listedForLab(listed, lab)
      const summary = summarizeLab(lab, lab_inputs)

      // The lab page's readout tiles (labs/[lab]/index.vue).
      const readout = {
        ...readoutCells(summary, rankings.provenance),
        power: powerCell(lab, display, power),
        listed: tiedCell(lab, display, mine),
      }
      // The tear sheet, whose figures are also the lab page's section headlines (useLabData).
      const sheet = buildTearSheet(lab, {
        ...lab_inputs,
        adoption,
        datacenters: power,
        listed: mine,
        probes,
        capability,
      })
      // Compare, with the lab in the first column.
      const rows = compareRows(
        [lab, other],
        {
          ...lab_inputs,
          listed: [mine, listedForLab(listed, other)],
          truth: [null, null],
          capability,
          power,
          ramp,
          probes,
        },
        { usd: compactUsd, day: (date) => date },
      )
      const compare = (id: string) => rows.find((r) => r.id === id)!.cells[0]
      const view = summary.revenue.view
      const share = rankings.shares.find((s) => s.provider === lab)
      const rampSeries = ramp?.series.find((s) => s.lab === lab)
      const board = summary.hiring.view!
      const boardHasRows = board.feed === 'ok' && board.total.length > 0

      // Each measure, and the gap every surface that prints it states. The dataset page's
      // entry is the resolver its own table calls (/revenue, /rankings, /hiring, /incidents,
      // the Ramp vendor table, the probe table), so a page that rewords a gap fails here.
      const measures: Record<string, Record<string, Gap | null | undefined>> = {
        'SEC revenue': {
          'lab page': readout.revenue.gap,
          'tear sheet': sheet.revenue.gap,
          compare: compare('revenue').gap,
          '/revenue': revenueGap(view),
        },
        'OpenRouter demand share': {
          'lab page': readout.demand.gap,
          'tear sheet': sheet.demand.gap,
          compare: compare('demand').gap,
          '/rankings': demandGap(share),
        },
        'flagship price': {
          'lab page': readout.prices.gap,
          'tear sheet': sheet.prices.find((p) => p.class === 'flagship')?.gap,
          compare: compare('prices').gap,
        },
        'open roles': {
          'lab page': readout.hiring.gap,
          'tear sheet': sheet.hiring.gap,
          compare: compare('roles').gap,
          ...(board.feed === 'ok' ? {} : { '/hiring': feedGap('hiring', board) }),
          // The summary table's gap row, for a board with no roles to print.
          ...(boardHasRows ? {} : { 'hiring summary': feedFigureGap('hiring', board) }),
        },
        incidents: {
          'lab page': readout.incidents.gap,
          'tear sheet': sheet.incidents.gap,
          compare: compare('incidents').gap,
          ...(summary.incidents?.feed === 'ok'
            ? {}
            : { '/incidents': feedGap('incidents', summary.incidents!) }),
        },
        'data-center power': {
          'lab page': readout.power.gap,
          'tear sheet': sheet.power.gap,
          compare: compare('power').gap,
        },
        'listed companies': {
          'lab page': readout.listed.gap,
          'tear sheet': sheet.listed.gap,
          compare: compare('listed').gap,
        },
        'Ramp share': {
          'tear sheet': sheet.adoption[0]!.gap,
          compare: compare('ramp').gap,
          // The vendor table has a row only for a lab Ramp reports a line for.
          ...(ramp && rampSeries
            ? {
                'Ramp table': rampRow(ramp.months, {
                  key: lab,
                  label: display,
                  values: rampSeries.values,
                }).now.gap,
              }
            : {}),
        },
        probes: {
          'tear sheet': sheet.probes.gap,
          compare: compare('probes').gap,
          'probe table': probeGap(
            probes.labs.find((l) => l.lab === lab),
            probes.placement,
          ),
        },
        capability: { 'tear sheet': sheet.capability.gap, compare: compare('capability').gap },
      }

      for (const [measure, surfaces] of Object.entries(measures)) {
        const [first, ...rest] = Object.entries(surfaces)
        for (const [surface, gap] of rest) {
          expect(stated(gap), `${display}, ${measure}: ${surface} against ${first![0]}`).toEqual(
            stated(first![1]),
          )
        }
        const gap = first![1]
        if (gap) {
          seen.gaps++
          labels.add(gap.title)
          // A gap with no reason gives the info control nothing to say.
          expect(gap.reason, `${display}, ${measure}`).toBeTruthy()
        } else seen.values++
      }
    }
    // Not vacuous: the filled store has figures and gaps, under more than one label.
    expect(seen.values).toBeGreaterThan(10)
    expect(seen.gaps).toBeGreaterThan(10)
    expect(labels.size).toBeGreaterThan(1)
  })

  // The lab page's tables print cells the dataset pages also print: a package's change on
  // the 28 days before (/rankings), a new SKU's launch price (/releases), a tied company's
  // open roles (/hiring). Each cell on the lab page has to state the gap the dataset page's
  // own resolver gives, or a value where that resolver gives none.
  it('states a table cell’s gap on the lab page as the dataset page’s table does', async () => {
    const [adoption, releases, listedHiring] = await Promise.all([
      queryAdoption(db),
      queryReleases(db, ctx()),
      queryListedHiring(db),
    ])
    // Radar's query carries the run's dates, so its capture answers by path
    // (datedCapture): without it the browser suites never draw the panel.
    expect(adoption.agent_traffic?.weeks.at(-1)).toBe('2026-12-07')
    const seen = { downloads: 0, releases: 0, boards: 0, gaps: 0 }
    const same = (what: string, mine: Gap | null | undefined, theirs: Gap | null) => {
      expect(stated(mine), what).toEqual(stated(theirs))
      if (theirs) seen.gaps++
    }
    for (const lab of LABS) {
      const sheet = buildTearSheet(lab, {
        adoption,
        releases: releasesInput(releases, lab),
        listedHiring,
      })

      for (const row of sheet.downloads.rows) {
        const d = adoption.downloads.find((x) => x.recipe_id === row.key)!
        same(`${d.package}, 28 days`, row.gap, downloadWindowGap(d))
        // A row with no window states that once; its change cell is not drawn.
        if (row.gap) expect(row.change, d.package).toBeNull()
        else same(`${d.package}, change`, row.change!.gap, downloadChangeGap(d))
        seen.downloads++
      }

      const mine = releases.rows.filter((r) => r.provider === lab)
      for (const row of sheet.releases.all) {
        const first = mine.find((r) => r.change_id === row.key)!
        const tiers = mine.filter(
          (r) =>
            r.model_slug === first.model_slug &&
            r.first_seen_at.slice(0, 10) === first.first_seen_at.slice(0, 10),
        )
        // /releases states skuPriceGap for a SKU its page lists with no price.
        const unpriced = (side: 'input_per_mtok' | 'output_per_mtok') =>
          tiers.every((r) => r[side] === null) ? skuPriceGap(lab) : null
        same(`${row.model}, input`, row.input.gap, unpriced('input_per_mtok'))
        same(`${row.model}, output`, row.output.gap, unpriced('output_per_mtok'))
        seen.releases++
      }

      for (const row of sheet.boards.rows) {
        const b = listedHiring.boards.find((x) => x.id === row.key)!
        same(`${b.company}, board`, row.gap, listedBoardGap(b))
        if (row.gap) expect([row.open, row.change], b.company).toEqual([null, null])
        else {
          same(
            `${b.company}, open roles`,
            row.open!.gap,
            b.latest!.total === null ? listedScopeGap(b.company, 'total') : null,
          )
        }
        seen.boards++
      }
    }
    // Not vacuous: the filled store has packages and boards, and some state a gap. One
    // fill lists no new SKU (a release needs a second read of a page), so the release
    // cells are held to the same rule in tear-sheet-panels.test.ts.
    expect(seen.downloads, JSON.stringify(seen)).toBeGreaterThan(0)
    expect(seen.boards, JSON.stringify(seen)).toBeGreaterThan(0)
    expect(seen.gaps, JSON.stringify(seen)).toBeGreaterThan(0)
  })
})

// What a reader is served once the routes read files: the same answers the queries give, for
// every filter that is now applied in memory.
describe('the published files', () => {
  const bucket = env.BLOB as unknown as PublishBucket
  const at = new Date('2026-12-20T12:00:00.000Z')
  let manifest: Manifest
  let live: QueryContext

  let set: PublishedSet

  /** The fill raises one alert; these cite stored rows of every kind, some of them twice a day. */
  const seedAlerts = async () => {
    const entities = await db.select().from(schema.entities)
    const kinds = new Map(entities.map((e) => [`${e.entity_type}:${e.provider}`, e]))
    const picked = [
      ...kinds.values(),
      ...entities.filter((_, i) => i % Math.ceil(entities.length / 150) === 0),
    ]
    const cited = picked.map((e, i) => ({
      id: contentHashOfText(`seeded-change-${i}`),
      entity_key: e.entity_key,
      entity_type: e.entity_type,
      provider: e.provider,
      change_type: i % 4 ? 'added' : 'modified',
      before_json: i % 4 ? null : '{"title":"before"}',
      after_json: e.payload,
      detected_at: at.toISOString(),
      source_url: e.source_url,
      fetched_at: e.fetched_at,
      run_id: 'seeded',
    }))
    for (const row of cited) {
      await db.insert(schema.changes).values(row as typeof schema.changes.$inferInsert)
    }
    const rows = cited.map((c, i) => ({
      id: contentHashOfText(`seeded-${i}`),
      severity: (['critical', 'notable', 'info'] as const)[i % 3]!,
      headline: `Seeded ${i}`,
      explanation: 'A row for the list to filter.',
      rule: i % 2 ? 'agent-judge' : 'pay-floor',
      change_ids: JSON.stringify([c.id, cited[(i * 7) % cited.length]!.id]),
      created_at: new Date(Date.UTC(2026, 10, 1 + (i % 40), i % 5)).toISOString(),
      recorded_at: at.toISOString(),
      source_url: c.source_url,
      fetched_at: c.fetched_at,
    }))
    // The judge alerting again, the same day, on what an alert above already cites.
    const again = rows.filter((_, i) => i % 9 === 0)
    const repeats = again.map((r, i) => ({
      ...r,
      id: contentHashOfText(`repeat-${i}`),
      severity: 'info' as const,
      rule: 'agent-judge',
    }))
    for (const row of [...rows, ...repeats]) await db.insert(schema.alerts).values(row)
  }
  /** A query's answer as a route sends it. */
  const sent = <T>(value: T): unknown => JSON.parse(JSON.stringify(served(value)))

  beforeAll(async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({
      public: { buildSha: 'test', appName: 'Test', appUrl: 'https://example.test' },
    }))
    await seedAlerts()
    live = queryContext(sourcesYaml, (await terminalStamps(db)).poll, () => at)
    const result = await publish({
      db,
      bucket,
      lock: memoryStore(),
      epoch: 'fixture-fill',
      sourcesYaml,
      payloads: PAYLOADS,
      now: () => at,
    })
    expect(result.status).toBe('published')
    manifest = (await readManifest(bucket, 'fixture-fill'))!.manifest
    set = setOf(manifest, async (hash) => (await bucket.get(fileKey(hash)))!.text())
  }, FILL)
  afterAll(() => vi.unstubAllGlobals())

  it('hold every payload, none of them empty', async () => {
    expect(Object.keys(manifest.payloads).sort()).toEqual(PAYLOADS.map((p) => p.name).sort())
    for (const [name, payload] of Object.entries(manifest.payloads)) {
      expect(Object.keys(payload.files).length, name).toBeGreaterThan(0)
      expect(payload.failed, name).toBeUndefined()
    }
  })

  it(
    'have a version at each midnight for every payload that answers as_of',
    async () => {
      const kept = await keepVersions({
        db,
        bucket,
        lock: memoryStore(),
        epoch: 'fixture-fill',
        sourcesYaml,
        payloads: PAYLOADS,
        // Two days after the fill's first fetch.
        now: () => new Date('2026-11-22T12:00:00.000Z'),
        keep: 'missing',
        budgetMs: FILL,
      })
      expect(kept).toMatchObject({ status: 'done', copied: 0, failed: [] })
      const { payloads } = await readVersionIndex(bucket)
      expect(Object.keys(payloads).sort()).toEqual(
        PAYLOADS.flatMap((p) => (p.asOf ? [p.name] : [])).sort(),
      )
      for (const [name, { kept: set }] of Object.entries(payloads)) {
        expect(set!.at.slice(-2), name).toEqual([
          '2026-11-21T00:00:00.000Z',
          '2026-11-22T00:00:00.000Z',
        ])
      }
    },
    FILL,
  )

  it('answer every alert filter, tier and page as the query does', async () => {
    const index = (await set.file<AlertIndex>('alerts', ALERT_INDEX_FILE))!
    expect(index.rows.length).toBeGreaterThan(ALERTS_PER_CHUNK)
    expect(index.rows.some((r) => r.repeat)).toBe(true)
    const filters: AlertFilter[] = [
      {},
      ...[...LABS, 'other' as const].map((lab) => ({ lab })),
      ...ALERT_AXES.map((topic) => ({ topic })),
      ...['NVDA', 'MSFT', 'ORCL', 'SPCX'].map((company) => ({ company })),
      { lab: 'openai', topic: 'pricing' },
      { lab: 'xai', topic: 'sec', company: 'SPCX' },
    ]
    for (const filter of filters) {
      for (const tier of ALERT_TIER_FILTERS) {
        let cursor: AlertCursor | undefined
        for (let page = 0; page < 3; page++) {
          const want = await queryAlerts(db, live, 30, tier, { ...filter, cursor })
          const got = await publishedAlerts(set, 30, tier, { ...filter, cursor })
          expect(got, JSON.stringify({ filter, tier, page })).toEqual(sent(want))
          if (!want.next_cursor) break
          cursor = parseAlertCursor(want.next_cursor)!
        }
      }
    }
  })

  it('hold each alert and each SKU history as the query returns it', async () => {
    const index = (await set.file<AlertIndex>('alerts', ALERT_INDEX_FILE))!
    for (const { id } of index.rows.slice(0, 10)) {
      expect(await set.member('alert', id)).toEqual(sent(await queryAlert(db, live, id)))
    }
    const { rows } = await queryPrices(db, live)
    expect(rows.length).toBeGreaterThan(50)
    for (const { entity_key } of rows.filter((_, i) => i % 10 === 0)) {
      expect(await set.member('price-history', entity_key)).toEqual(
        sent(await queryPriceHistory(db, live, entity_key)),
      )
    }
  })

  it('hold the ground truth of each lab', async () => {
    for (const lab of LABS) {
      expect(await set.payload('ground-truth', lab)).toEqual(
        sent(await queryGroundTruth(db, live, lab)),
      )
    }
  })
})
