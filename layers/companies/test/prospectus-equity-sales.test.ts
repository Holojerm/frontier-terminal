import { describe, expect, it } from 'vitest'

import html from '~~/fixtures/sec/prospectus-anthropic-s-1-a-equity.html?raw'
import { docLines, docText } from '../server/pipeline/parsers/sec/prospectus-doc'
import { parseProspectusEquitySales } from '../server/pipeline/parsers/sec/prospectus-equity-sales'

const target = {
  provider: 'anthropic',
  form: 'S-1/A',
  filed: '2026-11-02',
  accession_no: '0001628280-26-068676',
} as const
const prov = {
  source_url:
    'https://www.sec.gov/Archives/edgar/data/2130357/000162828026068676/anthropicpbc-sx1ax1.htm',
  fetched_at: '2026-12-09T16:03:00Z',
}
/** One EDGAR text line per string, as its inline-XBRL documents print them. */
const page = (...lines: string[]) =>
  `<html><body>${lines.map((l) => `<div style="line-height:120%"><span>${l}</span></div>`).join('')}</body></html>`
const read = (text: string) =>
  parseProspectusEquitySales(docText(docLines(text)), target, '0002130357', 'Anthropic, PBC', prov)

describe('the preferred-stock sales an S-1 states', () => {
  const row = read(html)!
  const line = (s: (typeof row.sales)[number]) =>
    `${s.kind} ${s.series.join('+')} ${s.start}..${s.end} ${s.amount}${s.approximate ? ' approx' : ''}`

  it('reads each dated sale once, exactly where the filing states it exactly', () => {
    expect(row.sales.map(line)).toEqual([
      'sale C-1+C-2 2023-03-01..2023-06-30 445337400',
      'sale D-1+D-3 2024-01-01..2024-05-31 1199540154',
      'conversion E-3 2025-01-01..2025-01-31 568000000 approx',
      'conversion E-4 2025-01-01..2025-01-31 774000000 approx',
      'conversion E-5 2025-01-01..2025-01-31 1300000000 approx',
      'sale E-1 2025-01-01..2025-03-31 3567668210',
      'conversion E-2 2025-01-01..2025-03-31 2000000000 approx',
      'sale F-1 2025-08-01..2025-09-30 12999992602',
      'conversion F-2 2025-08-01..2025-09-30 434000000 approx',
      'conversion G-4 2026-01-01..2026-01-31 774000000 approx',
      'sale G-1 2026-01-01..2026-02-28 23454545698',
      'sale G-1+G-2 2026-01-01..2026-02-28 30200000000',
      'conversion G-3 2026-01-01..2026-02-28 430000000 approx',
      'sale G-1+G-2 2026-01-01..2026-03-31 30200000000',
      'sale G-2 2026-01-01..2026-05-31 21700000000 approx',
      'sale G-2 2026-04-01..2026-06-30 15000000000',
      'sale H-1+H-2 2026-04-01..2026-06-30 65200000000',
      'sale H-1+H-2 2026-05-01..2026-05-31 60800000000',
      'sale H-1 2026-05-01..2026-06-30 45729447703',
      'sale H-2 2026-05-01..2026-06-30 19500000000 approx',
    ])
  })

  it('quotes each sentence as the filing prints it, with its shares, price and basis', () => {
    const g = row.sales.find((s) => s.series.join() === 'G-1,G-2' && s.end === '2026-02-28')!
    expect(g).toMatchObject({
      basis: 'gross proceeds',
      shares: 116_500_000,
      price_per_share: 259.1364,
      approximate: false,
    })
    expect(g.statement).toMatch(
      /^In January and February 2026, the Company completed the sale of an aggregate of 90\.5 million shares of Series G-1 .+ for aggregate gross proceeds of \$30\.2 billion\.$/,
    )
    for (const s of row.sales)
      expect(html.replace(/<[^>]+>/g, ' ')).toContain(s.statement.slice(0, 40))
  })

  it('reads a page break inside a sentence as nothing, and states no sale where none is dated', () => {
    const broken = read(
      page(
        'From May 2026 to June 2026, we sold an aggregate of 10 shares of our Series H-1 redeemable',
        'II-4',
        'Table of Contents',
        'convertible preferred stock at a purchase price of $5.00 per share, for an aggregate purchase price of $50.',
      ),
    )!
    expect(broken.sales[0]).toMatchObject({ series: ['H-1'], amount: 50, shares: 10 })
    expect(broken.sales[0]!.statement).not.toContain('Table of Contents')
    expect(
      read(page('Our Series H-1 preferred stock has an aggregate purchase price of $50.')),
    ).toBeNull()
  })

  it('throws on a dated sale whose amount is in no known shape', () => {
    expect(() =>
      read(
        page(
          'In May 2026, we sold 10 shares of our Series H-1 preferred stock for an aggregate purchase price of fifty dollars.',
        ),
      ),
    ).toThrow(/states no amount/)
  })
})
