import { describe, expect, it } from 'vitest'

import { chartCsv, clipChart, csvFileName, parseRange, rangeStart } from '../app/utils/chart-range'

// The page-wide chart range and the CSV a chart downloads.

describe('parseRange', () => {
  it('reads a known range and treats anything else as everything', () => {
    expect(parseRange('3m')).toBe('3m')
    expect(parseRange(['1y', '3m'])).toBe('1y')
    expect(parseRange('5y')).toBe('all')
    expect(parseRange(undefined)).toBe('all')
  })
})

describe('rangeStart and clipChart', () => {
  const x = ['2026-01-05', '2026-06-01', '2026-09-07', '2026-10-05', '2026-11-30']

  it('counts back from the chart’s own newest point', () => {
    // 92 days before 30 November is 30 August.
    expect(rangeStart(x, 92)).toBe(2)
    expect(rangeStart(x, null)).toBe(0)
  })

  it('keeps two columns so a line can still be drawn', () => {
    expect(rangeStart(x, 1)).toBe(3)
  })

  it('never throws on columns that are not dates', () => {
    // A "2026-Q3" key once made the newest column NaN, and toISOString threw during SSR.
    const quarters = ['2025-Q4', '2026-Q1', '2026-Q2', '2026-Q3']
    expect(rangeStart(quarters, 92)).toBe(0)
    expect(clipChart(quarters, [], 92).x).toEqual(quarters)
  })

  it('cuts on the dated columns and steps over the rest', () => {
    expect(rangeStart([...x, 'n/a'], 92)).toBe(2)
    expect(rangeStart(['bad', ...x], 92)).toBe(3)
  })

  it('cuts every series with the columns', () => {
    const c = clipChart(x, [{ id: 'a', label: 'A', values: [1, 2, null, 4, 5] }], 92)
    expect(c.x).toEqual(['2026-09-07', '2026-10-05', '2026-11-30'])
    expect(c.series[0]!.values).toEqual([null, 4, 5])
  })
})

describe('chartCsv', () => {
  const csv = chartCsv({
    title: 'Weekly share, "per lab"',
    pageUrl: 'https://example.test/rankings?range=3m#weekly',
    credits: ['OpenRouter, CC BY 4.0'],
    windowStart: '2026-09-01',
    tables: [
      { x: ['2026-08-03', '2026-09-07'], series: [{ label: 'OpenAI', values: [0.3, null] }] },
      { x: ['2026-09-07', '2026-09-14'], series: [{ label: 'npm, openai', values: [10, 12] }] },
    ],
  })
  const lines = csv.trim().split('\n')
  const header = lines.findIndex((l) => l.startsWith('date,'))

  it('says what it is, where it came from and what an empty cell means, above the header', () => {
    expect(lines[0]).toBe('# Weekly share, "per lab"')
    expect(lines[1]).toBe('# https://example.test/rankings?range=3m#weekly')
    expect(lines.slice(0, header)).toContain('# OpenRouter, CC BY 4.0')
    expect(lines.slice(0, header)).toContain('# An empty cell is no data, not zero.')
  })

  it('merges the tables on their dates, an empty cell where a table has none', () => {
    expect(lines[header]).toBe('date,OpenAI,"npm, openai",license')
    expect(lines.slice(header + 1)).toEqual([
      '2026-08-03,0.3,,CC BY-NC 4.0',
      '2026-09-07,,10,CC BY 4.0',
      '2026-09-14,,12,CC BY 4.0',
    ])
  })

  it('names the file after the title', () => {
    expect(csvFileName('Lab’s weekly share of OpenRouter tokens, Oct 1 to Dec 4')).toBe(
      'labs-weekly-share-of-openrouter-tokens-oct-1-to-dec-4.csv',
    )
  })
})
