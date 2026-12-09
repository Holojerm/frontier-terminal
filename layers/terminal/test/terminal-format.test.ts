import { describe, expect, it } from 'vitest'

import {
  absent as absentGap,
  isMeasured,
  measured,
} from '#layers/core/shared/utils/empty-states'
import { fixedHalfUp } from '#layers/core/shared/utils/terminal-format'

// How a stored value reads. The rule is relative inside a day, absolute
// beyond it, exact value always one hover away — and never a relative label
// rendered on the server, whose clock is not the reader's.

const NOW = Date.parse('2026-08-25T23:30:00Z')

describe('timestamps', () => {
  it('read relative inside a day, absolute beyond it', () => {
    expect(relativeStamp('2026-08-25T23:29:40Z', NOW)).toBe('just now')
    expect(relativeStamp('2026-08-25T23:12:00Z', NOW)).toBe('18m ago')
    expect(relativeStamp('2026-08-25T11:10:41Z', NOW)).toBe('12h ago')
    expect(relativeStamp('2026-08-20T11:10:41Z', NOW)).toBe('Aug 20, 2026, 7:10 AM ET')
    expect(relativeStamp('2025-12-31T09:00:00Z', NOW)).toBe('Dec 31, 2025, 4:00 AM ET')
  })

  it('server render (no clock) is always absolute, so hydration cannot mismatch', () => {
    expect(relativeStamp('2026-08-25T23:12:00Z', null)).toBe('Aug 25, 2026, 7:12 PM ET')
    // A stamp ahead of the clock is never guessed at either.
    expect(relativeStamp('2026-08-26T02:00:00Z', NOW)).toBe('Aug 25, 2026, 10:00 PM ET')
    expect(absoluteStamp('2026-09-07T10:00:01.000Z')).toBe('Sep 7, 2026, 6:00 AM ET')
  })

  it('keeps the exact stored value for the tooltip and an unparseable one verbatim', () => {
    expect(exactStamp('2026-08-25T11:10:41Z')).toBe('2026-08-25T11:10:41Z')
    expect(relativeStamp('not a date', NOW)).toBe('not a date')
    expect(absoluteStamp('soon')).toBe('soon')
  })
})

describe('the site’s one date form', () => {
  it('reads New York time as ET in winter and summer alike, always with the year', () => {
    expect(absoluteStamp('2026-12-08T02:54:00Z')).toBe('Dec 7, 2026, 9:54 PM ET')
    expect(absoluteStamp('2026-08-25T23:08:00Z')).toBe('Aug 25, 2026, 7:08 PM ET')
    expect(absoluteStamp('2026-08-25T04:05:00Z')).toBe('Aug 25, 2026, 12:05 AM ET')
  })

  it('takes the date and year from the zone, not UTC', () => {
    expect(absoluteStamp('2027-01-01T02:00:00Z')).toBe('Dec 31, 2026, 9:00 PM ET')
    expect(dayStamp('2027-01-01T02:00:00Z')).toBe('Dec 31, 2026')
  })
})

describe('a reader’s zone and clock', () => {
  const UTC = { ...SITE_STYLE, zone: 'UTC', hour12: false }

  it('reads an instant in the reader’s zone, naming it', () => {
    expect(absoluteStamp('2026-08-25T23:08:00Z', UTC)).toBe('Aug 25, 2026, 23:08 UTC')
    expect(absoluteStamp('2026-08-25T23:08:00Z', { ...UTC, zone: 'Asia/Kolkata' })).toBe(
      'Aug 26, 2026, 04:38 GMT+5:30',
    )
  })

  it('prints a 24-hour clock and ISO dates on request', () => {
    expect(absoluteStamp('2026-08-25T16:30:00Z', { ...SITE_STYLE, hour12: false })).toBe(
      'Aug 25, 2026, 12:30 ET',
    )
    expect(absoluteStamp('2026-08-25T23:08:00Z', { ...SITE_STYLE, iso: true })).toBe(
      '2026-08-25 7:08 PM ET',
    )
  })

  it('stays absolute when the reader turns ages off', () => {
    const off = { ...SITE_STYLE, relative: false }
    expect(relativeStamp('2026-08-25T23:12:00Z', NOW, off)).toBe('Aug 25, 2026, 7:12 PM ET')
  })

  it('names the zone for copy', () => {
    expect(zoneName(SITE_STYLE)).toBe('New York')
    expect(zoneName(UTC)).toBe('UTC')
    expect(zoneName({ ...UTC, zone: 'America/Los_Angeles' })).toBe('America/Los Angeles')
  })

  it('reads a zone’s offset for a source’s local clock', () => {
    expect(zoneOffsetMinutes(Date.parse('2026-12-01T12:00:00Z'), SITE_ZONE)).toBe(-300)
    expect(zoneOffsetMinutes(Date.parse('2026-08-01T12:00:00Z'), SITE_ZONE)).toBe(-240)
    expect(zoneOffsetMinutes(Date.parse('2026-08-01T12:00:00Z'), 'UTC')).toBe(0)
  })
})

describe('stored reader settings', () => {
  it('fall back field by field, so one bad value keeps the rest', () => {
    expect(parsePrefs(null)).toEqual(DEFAULTS)
    expect(parsePrefs({ zone: 'Mars/Olympus', clock: '12h', dates: 7 })).toEqual({
      ...DEFAULTS,
      clock: '12h',
    })
    expect(parsePrefs({ zone: 'Europe/London' }).zone).toBe('Europe/London')
  })

  it('keep only tracked labs, in registry order', () => {
    expect(parsePrefs({ watchlist: ['xai', 'nope', 'openai'] }).watchlist).toEqual([
      'openai',
      'xai',
    ])
  })

  it('put starred labs first without reordering either group', () => {
    const rows = ['openai', 'anthropic', 'google', 'xai'].map((lab) => ({ lab }))
    expect(labsFirst(rows, (r) => r.lab, ['google', 'xai']).map((r) => r.lab)).toEqual([
      'google',
      'xai',
      'openai',
      'anthropic',
    ])
    expect(labsFirst(rows, (r) => r.lab, [])).toEqual(rows)
  })
})

describe('money', () => {
  it('prints two decimals by default and never rounds a vendor digit away', () => {
    expect(money(2)).toBe('$2.00')
    // A real zero is a figure and prints as one.
    expect(money(0)).toBe('$0.00')
    expect(money(12.5)).toBe('$12.50')
    // Sub-cent precision is the vendor's, not ours: a flat toFixed(2) quoted
    // Gemini's $0.075 as $0.07.
    expect(money(0.075)).toBe('$0.075')
    expect(money(0.0375)).toBe('$0.0375')
    expect(money(0.0001)).toBe('$0.0001')
    expect(money(1.125)).toBe('$1.125')
  })

  it('percent change carries a visible sign and refuses a zero base', () => {
    expect(pctChange(2, 2.5)).toBe(25)
    expect(pctChange(0, 2)).toBeNull()
    expect(pctChange(null, 2)).toBeNull()
    expect(pctLabel(25)).toBe('+25%')
    expect(pctLabel(-33.333)).toBe('−33.3%')
    expect(pctLabel(0)).toBe('0%')
  })
})

describe('small helpers', () => {
  it('names a host and groups a count', () => {
    expect(hostOf('https://boards-api.greenhouse.io/v1/boards/xai/jobs')).toBe(
      'boards-api.greenhouse.io',
    )
    expect(hostOf('https://www.example.com/x')).toBe('example.com')
    expect(hostOf('not a url')).toBe('not a url')
    expect(count(1234567)).toBe('1,234,567')
  })
})

describe('compact figures', () => {
  it('roll over to the next unit rather than print a thousand of this one', () => {
    expect(compactUsd(999.6e6)).toBe('$1.00B')
    expect(compactUsd(999.4e6)).toBe('$999M')
    expect(compactUsd(99.96e6)).toBe('$100M')
    expect(compactUsd(9.996e6)).toBe('$10.0M')
    expect(compactUsd(999.6)).toBe('$1.00K')
    // Anthropic FY2025, $4,585,000,000: float toFixed printed $4.58B beside a $4.59B.
    expect(compactUsd(4_585_000_000)).toBe('$4.59B')
    expect(fixedHalfUp(1.005, 2)).toBe('1.01')
    expect(fixedHalfUp(2.5e-7, 2)).toBe('0.00')
    expect(compactUsd(-7.81e9)).toBe('−$7.81B')
    expect(compactUsd(412)).toBe('$412')
    expect(compactTokens(999.7e9)).toBe('1.00T')
    expect(compactTokens(15e6)).toBe('15.0M')
    expect(compactTokens(910e9)).toBe('910B')
    expect(compactTokens(42)).toBe('42')
  })
})

describe('signed', () => {
  it('always shows the sign, with a true minus and a visible zero', () => {
    expect(signed(12)).toBe('+12')
    expect(signed(-3)).toBe('−3')
    expect(signed(0)).toBe('±0')
    expect(signed(1234)).toBe('+1,234')
  })
})

// The 2026-11-20 design review: figures that drifted between forms on one page.

describe('GPU-hour prices', () => {
  it('read at two decimals so a column lines up, with the printed value kept for the tooltip', () => {
    // One column mixed $6.155, $14.3793 and $2.49.
    expect(gpuHour(6.155)).toBe('$6.16')
    expect(gpuHour(14.3793)).toBe('$14.38')
    expect(gpuHour(2.49)).toBe('$2.49')
    expect(gpuHour(3)).toBe('$3.00')
    expect(exactUsd(6.155)).toBe('$6.155')
    expect(exactUsd(14.3793)).toBe('$14.3793')
  })
})

describe('compactCount', () => {
  it('scales a count to K or M instead of printing 0.03M or 0.00M', () => {
    expect(compactCount(30_000)).toBe('30.0K')
    expect(compactCount(1_240_000)).toBe('1.24M')
    expect(compactCount(640)).toBe('640')
    expect(compactCount(0)).toBe('0')
    expect(compactCount(999_600)).toBe('1.00M')
    expect(compactCount(-12_500)).toBe('−12.5K')
  })
})

describe('grouped', () => {
  it('prints a negative with U+2212, never the hyphen toLocaleString gives', () => {
    expect(grouped(-1260)).toBe('−1,260')
    expect(grouped(33_242)).toBe('33,242')
    expect(grouped(-0.004, 2)).toBe('0.00')
    expect(grouped(-4.25, 2)).toBe('−4.25')
  })

  it('reaches the prospectus statement in every unit', () => {
    // USD and USD/share are read in prospectus-details.test.ts.
    expect(statementValue(-1_260_000, 'shares')).toBe('−1,260')
    expect(millions(-1_260_400_000)).toBe('−1,260.4')
    for (const v of [statementValue(-1_260_000, 'shares'), millions(-5e8)]) {
      expect(v).not.toContain('-')
    }
  })
})

describe('thesis axis ticks', () => {
  it('drop the reading’s fixed decimals on a round tick', () => {
    expect(formatValue('ratio', 10)).toBe('10.00×')
    expect(formatTick('ratio', 10)).toBe('10×')
    expect(formatTick('ratio', 2.5)).toBe('2.5×')
    expect(formatTick('ratio', 0.25)).toBe('0.25×')
    expect(formatTick('share', 0.25)).toBe(formatValue('share', 0.25))
  })
})

describe('dayStamp', () => {
  it('prints a stored date as stored, always with the year, never moved by the zone', () => {
    expect(dayStamp('2026-08-03')).toBe('Aug 3, 2026')
    expect(dayStamp('2025-08-03')).toBe('Aug 3, 2025')
    const tokyo = { zone: 'Asia/Tokyo', hour12: false, iso: false, relative: true }
    expect(dayStamp('2026-08-03', tokyo)).toBe('Aug 3, 2026')
    expect(dayStamp('2026-08-03', { ...SITE_STYLE, iso: true })).toBe('2026-08-03')
    expect(dayStamp('soon')).toBe('soon')
  })

  it('prints an instant as its date in the reader’s zone', () => {
    // 01:00Z on Dec 8 is the evening of Dec 7 under a New York header.
    expect(dayStamp('2026-12-08T01:00:00Z')).toBe('Dec 7, 2026')
    expect(dayStamp('2026-12-08T01:00:00Z', { ...SITE_STYLE, zone: 'UTC' })).toBe('Dec 8, 2026')
  })

  it('drops the year only on a chart tick', () => {
    expect(dayLabel('2026-10-08')).toBe('Oct 8')
  })
})

describe('splitInstants', () => {
  it('lifts the instants out of a citation and keeps the rest byte-identical', () => {
    const citation =
      'Source: OpenRouter (openrouter.ai/rankings), as of 2026-09-09T12:00:03.352Z. Licensed under CC BY 4.0.'
    const parts = splitInstants(citation)
    expect(parts).toEqual([
      { text: 'Source: OpenRouter (openrouter.ai/rankings), as of ' },
      { iso: '2026-09-09T12:00:03.352Z' },
      { text: '. Licensed under CC BY 4.0.' },
    ])
    expect(parts.map((p) => ('iso' in p ? p.iso : p.text)).join('')).toBe(citation)
    expect(splitInstants('no stamp here')).toEqual([{ text: 'no stamp here' }])
  })
})

describe('labels', () => {
  it('reads a board’s enum department as a phrase and leaves typed labels alone', () => {
    expect(boardLabel('SOFTWARE_ENGINEERING')).toBe('Software engineering')
    expect(boardLabel('PROGRAM_MANAGEMENT, SOFTWARE_ENGINEERING')).toBe(
      'Program management, Software engineering',
    )
    expect(boardLabel('Go To Market')).toBe('Go To Market')
    expect(boardLabel('AI Research & Engineering')).toBe('AI Research & Engineering')
    expect(boardLabel('IT')).toBe('IT')
  })

  it('reads a vendor’s tier key as words', () => {
    expect(tierLabel('batch_long_context')).toBe('Batch, long context')
    expect(tierLabel('long_context')).toBe('Long context')
    expect(tierLabel('ultrafast_long_context')).toBe('Ultrafast, long context')
    expect(tierLabel('off_peak')).toBe('Off-peak')
    expect(tierLabel('input_256k_1m')).toBe('Input 256K–1M')
    expect(tierLabel('input_32k_256k')).toBe('Input 32K–256K')
    expect(tierLabel('batch')).toBe('Batch')
  })

  it('reads an EDGAR conformed name in the company’s case', () => {
    expect(edgarName('NVIDIA CORP')).toBe('NVIDIA Corp')
    expect(edgarName('MICROSOFT CORP')).toBe('Microsoft Corp')
    expect(edgarName('AMAZON COM INC')).toBe('Amazon Com Inc')
    expect(edgarName('SPACE EXPLORATION TECHNOLOGIES CORP')).toBe(
      'Space Exploration Technologies Corp',
    )
    expect(edgarName('META PLATFORMS, INC.')).toBe('Meta Platforms, Inc.')
    expect(edgarName('Anthropic, PBC')).toBe('Anthropic, PBC')
  })

  it('fixes the names inside a headline and nothing else', () => {
    expect(readableEdgarNames('NVIDIA CORP files an 8-K with items "2.02 Results"')).toBe(
      'NVIDIA Corp files an 8-K with items "2.02 Results"',
    )
    expect(readableEdgarNames('10-Q filed by MICROSOFT CORP (2026-10-28)')).toBe(
      '10-Q filed by Microsoft Corp (2026-10-28)',
    )
    expect(readableEdgarNames('424B4 filed by Anthropic, PBC (2026-11-19)')).toBe(
      '424B4 filed by Anthropic, PBC (2026-11-19)',
    )
    expect(readableEdgarNames('SEC EDGAR XBRL facts')).toBe('SEC EDGAR XBRL facts')
  })
})

// Panels used to carry their own percent, billions and hours helpers: the same
// median error read '12%' on one page and '12.0%' on another, and a negative
// printed toFixed's hyphen.

describe('figures every panel shares', () => {
  it('trims a figure for prose and keeps the true minus', () => {
    expect(trimmed(12)).toBe('12')
    expect(trimmed(12.34)).toBe('12.3')
    expect(trimmed(1260.5)).toBe('1,260.5')
    expect(trimmed(-0.44)).toBe('−0.4')
    expect(trimmed(-0.04)).toBe('0')
    expect(percent(12)).toBe('12%')
    expect(percent(0.94)).toBe('0.9%')
  })

  it('signs an error at one decimal, with ± for one that rounds to nothing', () => {
    expect(signedPercent(0.94)).toBe('+0.9%')
    expect(signedPercent(-0.94)).toBe('−0.9%')
    expect(signedPercent(12)).toBe('+12.0%')
    expect(signedPercent(0)).toBe('±0.0%')
    expect(signedPercent(-0.04)).toBe('±0.0%')
  })

  it('prints a stated figure in round billions and a filed one at two decimals', () => {
    expect(roundBillions(38e9)).toBe('$38B')
    expect(roundBillions(38.5e9)).toBe('$38.5B')
    expect(roundBillions(1250e9)).toBe('$1,250B')
    expect(preciseUsd(17e9)).toBe('$17.00B')
    expect(preciseUsd(16.85e9)).toBe('$16.85B')
    expect(preciseUsd(-1.2e9)).toBe('−$1.20B')
    expect(preciseUsd(412e6)).toBe('$412M')
  })
})

// A figure formatted in a component is one more form on the page. The shared
// modules own toLocaleString and toFixed; a component that needs a new form
// adds it there. The files below call them for something else.
const NOT_FIGURES: Record<string, string> = {
  'components/Terminal/Sparkline.vue': 'SVG path coordinates',
  'components/Terminal/LineChart.vue': 'SVG path coordinates and a CSS offset',
  'utils/line-chart.ts': 'SVG path coordinates',
  'components/Terminal/AdoptionRamp.vue': 'a month label, from a Date',
}

describe('app code formats figures through the shared module', () => {
  const sources = {
    ...import.meta.glob<string>('../../*/app/**/*.{vue,ts}', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
    ...import.meta.glob<string>('../../../app/**/*.{vue,ts}', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  }
  const offenders = Object.entries(sources)
    .filter(([path]) => !Object.keys(NOT_FIGURES).some((skip) => path.endsWith(skip)))
    .filter(([, text]) => /\.toLocaleString\(|\.toFixed\(|Intl\.NumberFormat/.test(text))
    .map(([path]) => path)

  it('reads the sources', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100)
  })

  it('no component or page calls toLocaleString, toFixed or Intl.NumberFormat', () => {
    expect(offenders).toEqual([])
  })
})

describe('a missing value never becomes a figure', () => {
  // Each takes a number by type. A null forced past the type must not print as 0, '' or a
  // dash: there is no honest string for it, so the formatter refuses.
  const missing = null as unknown as number
  const absent = undefined as unknown as number

  it.each([
    ['money', money],
    ['sharePct', sharePct],
    ['gpuHour', gpuHour],
  ] as const)('%s refuses a missing input instead of printing a stand-in', (_name, format) => {
    expect(() => format(missing)).toThrow(TypeError)
    expect(() => format(absent)).toThrow(TypeError)
  })

  it('prints a real zero as zero', () => {
    expect(sharePct(0)).toBe('0.0%')
    expect(gpuHour(0)).toBe('$0.00')
  })

  it('words the missing end of a price move, and never as a dash or a zero', () => {
    expect(movePrice(8)).toBe('$8.00')
    expect(movePrice(null)).toBe('no price')
  })

  it('builds a Measured from its resolver, reading the value only when there is no gap', () => {
    const gap = absentGap('notDisclosed', 'The page lists no price.')
    expect(measured(gap, () => money(missing))).toEqual({ value: null, gap })
    expect(measured(null, () => money(3))).toEqual({ value: '$3.00', gap: null })
    expect(isMeasured(measured(null, () => 0))).toBe(true)
    expect(isMeasured(0)).toBe(false)
    expect(isMeasured(null)).toBe(false)
    expect(isMeasured('—')).toBe(false)
  })
})
