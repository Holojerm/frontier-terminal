import { describe, expect, it } from 'vitest'

import powerSites from '#layers/compute/server/curated/power-sites.json?raw'
import suppliers from '../../companies/server/curated/suppliers.json?raw'
import { DOWNLOAD_SERIES } from '../../adoption/server/recipes/download-series'
import { BENCHMARKS, MARKET_SYMBOLS } from '../server/signals/market'
import {
  cellTickers,
  isPooled,
  pooledMeasure,
  LAB_TICKERS,
  SIGNAL_GROUPS,
  SIGNALS,
  sourceLabel,
  sourcePage,
} from '../server/signals/registry'
import { ROUTES } from '~~/test/lib/routes'

const symbols = new Set<string>(MARKET_SYMBOLS)
const tickersIn = (json: string) => [...json.matchAll(/"ticker":\s*"([A-Z.]+)"/g)].map((m) => m[1]!)

describe('signal registry', () => {
  it('gives every series a stable, unique id', () => {
    const ids = SIGNALS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it('attaches every series to a lab, listed company or site, and to tickers we pull', () => {
    for (const s of SIGNALS) {
      if (s.entity.kind === 'lab') expect(LABS, s.id).toContain(s.entity.id)
      if (s.entity.kind === 'listed') expect(symbols.has(s.entity.id), s.id).toBe(true)
      if (s.entity.kind === 'group') expect(SIGNAL_GROUPS[s.entity.id], s.id).toBeDefined()
      expect(s.tickers.length, s.id).toBeGreaterThan(0)
      for (const t of s.tickers) expect(symbols.has(t), `${s.id} ${t}`).toBe(true)
      for (const b of BENCHMARKS) expect(s.tickers, s.id).not.toContain(b)
    }
    for (const list of Object.values(LAB_TICKERS)) {
      for (const t of list ?? []) expect(symbols.has(t), t).toBe(true)
    }
  })

  it('files a pooled series’ results under one ticker, and tests it on the stocks its events name', () => {
    const pooled = SIGNALS.filter(isPooled)
    expect(pooled.map((s) => s.id)).toEqual([
      'release-surprise-revenue',
      'release-drift-revenue',
      'release-timed-surprise-revenue',
      'release-timed-drift-revenue',
      'guidance-revision-revenue',
      'guidance-revision-drift-revenue',
      'credit-reprice-pooled',
      'credit-reprice-drift-pooled',
    ])
    for (const s of pooled) {
      expect(cellTickers(s)).toEqual([POOLED_TICKER])
      expect(s.test).toBe('event')
      expect(s.signed).toBe(true)
      const measure = pooledMeasure(s.source)!
      expect(measure.tickers).toEqual(s.tickers)
      if (s.source.kind === 'credit_reprice_pooled') {
        // Every priced company that files a term sheet, the four tested alone among them.
        expect(s.tickers).toEqual(['ORCL', 'META', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'AVGO', 'AMD'])
        expect(measure.benchmark).toBe('universe')
        continue
      }
      if (s.source.kind !== 'release_surprise' && s.source.kind !== 'guidance_revision') continue
      // The first release wave stays as registered: the release day, less SPY.
      const first = s.id === 'release-surprise-revenue' || s.id === 'release-drift-revenue'
      expect(s.source.benchmark).toBe(first ? undefined : 'universe')
      if (s.source.kind === 'release_surprise') expect(s.source.timed ?? false).toBe(!first)
      // A timed drift starts at the reaction session's close, so its label must not say "before".
      expect(sourceLabel(s.source)).toContain(first ? 'dated the earnings 8-K' : 'accepted_at')
    }
    expect(symbols.has(POOLED_TICKER)).toBe(false)
    const plain = SIGNALS.find((s) => !isPooled(s))!
    expect(cellTickers(plain)).toEqual(plain.tickers)
  })

  it('keeps retired series registered, each with its day and reason', () => {
    // Retired 2026-12-01: dated at the 10-Q, after the release, and mixed metrics.
    const surprise = SIGNALS.filter((s) => /^guidance-surprise-/.test(s.id))
    expect(surprise).toHaveLength(41)
    // Retired 2026-12-03: the same dating, and too few events a company ever to test.
    const capex = SIGNALS.filter((s) => /^guidance-capex-surprise-/.test(s.id))
    expect(capex).toHaveLength(4)
    for (const s of [...surprise, ...capex]) expect(s.retired, s.id).toBeDefined()
    const ids = new Set(SIGNALS.map((s) => s.id))
    for (const s of SIGNALS.filter((x) => x.retired)) {
      expect(s.retired!.date, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(s.retired!.reason.length, s.id).toBeGreaterThan(20)
      if (s.retired!.replaced_by) expect(ids.has(s.retired!.replaced_by), s.id).toBe(true)
    }
  })

  it('reads xAI’s own board and SpaceX’s as separate series', () => {
    const own = SIGNALS.filter((s) => s.source.kind === 'hiring' && s.source.board === 'earlier')
    expect(own.map((s) => s.id)).toEqual(['hiring-open-roles-xai', 'hiring-open-roles-xai-monthly'])
    for (const s of own)
      expect(s.retired?.replaced_by, s.id).toBe(`${s.id.replace('xai', 'xai-spacex')}`)
    const spacex = SIGNALS.filter((s) => s.id.startsWith('hiring-open-roles-xai-spacex'))
    for (const s of spacex) {
      expect(s.source, s.id).toEqual({ kind: 'hiring', lab: 'xai' })
      expect(s.retired, s.id).toBeUndefined()
    }
  })

  it('pulls every ticker the curated supplier and power tables name', () => {
    for (const t of [...tickersIn(suppliers), ...tickersIn(powerSites)]) {
      expect(symbols.has(t), t).toBe(true)
    }
  })

  // /signals links each series to the page that shows its data (DESIGN.md › Links out).
  it('sends each series to a page the sweep visits, and most series to one', () => {
    const paged = SIGNALS.filter((s) => sourcePage(s.source))
    for (const s of paged) expect(ROUTES, s.id).toContain(sourcePage(s.source)!.path)
    expect(paged.length / SIGNALS.length).toBeGreaterThan(0.9)
  })

  it('pairs each test with its frequency, and dates each history', () => {
    for (const s of SIGNALS) {
      expect(s.test === 'event', s.id).toBe(s.frequency === 'event')
      expect(s.history_from, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(s.available_after_days, s.id).toBeGreaterThanOrEqual(0)
      expect(sourceLabel(s.source).length, s.id).toBeGreaterThan(0)
      if (s.transform === 'normalized') {
        expect(s.source.kind, s.id).toBe('download_series')
      }
    }
  })

  it('registers the download series and recipes the other sessions own by id', () => {
    const recipes = SIGNALS.flatMap((s) => (s.source.kind === 'recipe' ? [s.source.recipe] : []))
    expect(recipes).toContain('pypi-anthropic')
    expect(recipes).toContain('ramp-ai-index')
    const ids = new Set(DOWNLOAD_SERIES.map((d) => d.id))
    for (const s of SIGNALS) {
      if (s.source.kind === 'download_series') expect(ids.has(s.source.id), s.id).toBe(true)
    }
  })
})
