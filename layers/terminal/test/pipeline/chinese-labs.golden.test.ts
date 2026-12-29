import { describe, expect, test } from 'vitest'

import { parseAlibabaPricingHtml } from '../../../pricing/server/pipeline/parsers/pricing/alibaba-pricing'
import { parseDeepseekPricingMd } from '../../../pricing/server/pipeline/parsers/pricing/deepseek-pricing'
import { parseMoonshotModelsMd } from '../../../pricing/server/pipeline/parsers/pricing/moonshot-models'
import { parseEdgarSubmissions } from '../../../companies/server/pipeline/parsers/sec/edgar-submissions'
import { parseCikWhitelistBlock } from '../../../companies/server/pipeline/parsers/sec/whitelist'
import { parseDeepseekStatus } from '../../../reliability/server/pipeline/parsers/status/deepseek-status'
import { fixtureText, provenanceOf } from '#layers/core/test/pipeline/fixtures'

// DeepSeek, Alibaba (Qwen) and Moonshot AI (Kimi), registered 2026-11-04
// (docs/source-audit.md). Every expected number below is read off the
// committed fixture by eye, never off the parser's own output.

describe('deepseek-pricing-md', () => {
  const out = parseDeepseekPricingMd(fixtureText('fixtures/pricing/deepseek-pricing.md'))

  test('two models, each at the peak list price and as an off-peak tier, in USD', () => {
    expect(VendorMdPricingOutput.safeParse(out).success).toBe(true)
    expect(out.rows.map((r) => `${r.model_slug}:${r.tier ?? ''}`)).toEqual([
      'deepseek-flash:',
      'deepseek-flash:off_peak',
      'deepseek-v4-pro:',
      'deepseek-v4-pro:off_peak',
    ])
    expect(out.rows.every((r) => r.provider === 'deepseek' && r.currency === 'USD')).toBe(true)
  })

  test('cache miss is the input price, cache hit the cached-input price', () => {
    const by = Object.fromEntries(out.rows.map((r) => [`${r.model_slug}:${r.tier ?? ''}`, r]))
    expect(by['deepseek-v4-pro:']).toMatchObject({
      input_per_mtok: 1.32,
      cached_input_per_mtok: 0.044,
      output_per_mtok: 3.96,
      context_window: '1M',
      notes: 'DeepSeek-V4-Pro-0813; peak hours (the list price)',
    })
    expect(by['deepseek-v4-pro:off_peak']).toMatchObject({
      input_per_mtok: 0.66,
      cached_input_per_mtok: 0.022,
      output_per_mtok: 1.98,
    })
    expect(by['deepseek-flash:']).toMatchObject({
      input_per_mtok: 0.3,
      cached_input_per_mtok: 0.006,
      output_per_mtok: 1.2,
      notes: 'DeepSeek-V4.1-Flash-1017; peak hours (the list price)',
    })
    for (const r of out.rows) {
      expect(r.source_url).toBe('https://api-docs.deepseek.com/quick_start/pricing.md')
      expect(r.fetched_at).toBe(provenanceOf('deepseek-pricing-md').fetched_at)
    }
  })

  test('a renamed price row fails rather than reading as no price', () => {
    const text = fixtureText('fixtures/pricing/deepseek-pricing.md').replace(
      /1M OUTPUT TOKENS/g,
      '1M OUTPUT TOKENS (TEXT)',
    )
    expect(() => parseDeepseekPricingMd(text)).toThrow('expected one row')
  })
})

describe('alibaba-pricing-html', () => {
  const out = parseAlibabaPricingHtml(fixtureText('fixtures/pricing/alibaba-pricing.html'))
  const by = Object.fromEntries(out.rows.map((r) => [`${r.model_slug}:${r.tier ?? ''}`, r]))

  test('reads the Qwen text lines in the Singapore tab, and no resold model', () => {
    expect(VendorMdPricingOutput.safeParse(out).success).toBe(true)
    expect(out.rows.every((r) => r.provider === 'alibaba' && r.currency === 'USD')).toBe(true)
    expect(out.rows.every((r) => /^qwen/.test(r.model_slug))).toBe(true)
    for (const slug of ['qwen3.8-max', 'qwen3.7-plus', 'qwen3.8-flash', 'qwen-max', 'qwen-flash']) {
      expect(by[`${slug}:`], slug).toBeDefined()
    }
    // The specialised lines and the resold models are other sections.
    expect(out.rows.some((r) => /omni|vl|coder|deepseek|kimi|glm/.test(r.model_slug))).toBe(false)
  })

  test('the international list price, not Beijing’s', () => {
    // Singapore: $2 / $6. The Beijing tab prints $1.65 / $4.951 for the same id.
    expect(by['qwen3.8-max:']).toMatchObject({ input_per_mtok: 2, output_per_mtok: 6 })
    expect(by['qwen3.8-flash:']).toMatchObject({ input_per_mtok: 0.15, output_per_mtok: 0.47 })
  })

  test('later request bands are their own tiers; a promotion is noted, never applied', () => {
    expect(by['qwen3.7-plus:']).toMatchObject({ input_per_mtok: 0.4, output_per_mtok: 1.6 })
    expect(by['qwen3.7-plus:']!.notes).toContain('Limited-time 20% off')
    expect(by['qwen3.7-plus:input_256k_1m']).toMatchObject({
      input_per_mtok: 1.2,
      output_per_mtok: 4.8,
    })
    expect(by['qwen3.7-flash:input_32k_256k']).toMatchObject({ input_per_mtok: 0.1 })
    expect(by['qwen3.7-flash:input_256k_1m']).toMatchObject({ input_per_mtok: 0.2 })
  })

  test('non-thinking output is the output price; thinking output is kept in notes', () => {
    expect(by['qwen-plus:']).toMatchObject({ input_per_mtok: 0.4, output_per_mtok: 1.2 })
    expect(by['qwen-plus:']!.notes).toContain('thinking-mode output $4')
    for (const r of out.rows) {
      expect(r.source_url).toBe('https://www.alibabacloud.com/help/en/model-studio/model-pricing')
      expect(r.fetched_at).toBe(provenanceOf('alibaba-pricing-html').fetched_at)
    }
  })

  // Alibaba moved qwen4-35b-a3b here from the Qwen-Max line on 2026-12-04.
  test('reads each open-weight generation line, at the international price, and not Qwen-VL', () => {
    const open = out.rows.filter((r) => r.notes?.includes('(open-weight)'))
    expect(open.map((r) => r.model_slug).sort()).toEqual([
      'qwen3.5-122b-a10b',
      'qwen3.5-27b',
      'qwen3.5-35b-a3b',
      'qwen3.5-397b-a17b',
      'qwen3.6-27b',
      'qwen3.6-35b-a3b',
      'qwen3.8-2.4t-a95b',
      'qwen3.8-27b',
      'qwen4-35b-a3b',
    ])
    // Singapore: $0.06 / $0.36. The other regions print $0.057 / $0.339.
    expect(by['qwen4-35b-a3b:']).toMatchObject({ input_per_mtok: 0.06, output_per_mtok: 0.36 })
    expect(by['qwen4-35b-a3b:']!.notes).toBe(
      'Qwen4 (open-weight), Singapore (International); input tokens per request 0<Token≤1M',
    )
    expect(by['qwen3.5-397b-a17b:']).toMatchObject({ input_per_mtok: 0.6, output_per_mtok: 3.6 })
    expect(by['qwen3.5-397b-a17b:']!.notes).toContain('thinking-mode output $3.6')
    expect(by['qwen3.8-2.4t-a95b:']).toMatchObject({ input_per_mtok: 2, output_per_mtok: 6 })
  })

  // Printed under the Qwen-Max Singapore table from 2026-11-16 until 2026-11-23, when
  // Alibaba took it down: "qwen4-max — Cache unit prices (per million tokens)" over
  // $1.875 | $3 | $0.075. Read as a price table, it failed every poll on its missing
  // "Model ID" (issue #405). Put back here as that capture printed it.
  const CACHE_CAPTION = '<p><strong>qwen4-max — Cache unit prices (per million tokens)</strong></p>'
  const withCacheTable = (caption = CACHE_CAPTION) => {
    const page = fixtureText('fixtures/pricing/alibaba-pricing.html')
    const end = page.indexOf('</table></section>', page.indexOf('<p>qwen4-max</p>')) + 8
    const table =
      '<table><thead><tr><th>Cache creation (5m)</th><th>Cache creation (1h)</th><th>Explicit/implicit cache hit</th></tr></thead><tbody><tr><td>$1.875</td><td>$3</td><td>$0.075</td></tr></tbody></table>'
    return page.slice(0, end) + caption + table + page.slice(end)
  }

  test('a model’s own cache price table is its cached-input price, cache writes in notes', () => {
    expect(by['qwen4-max:']).toMatchObject({
      input_per_mtok: 1.5,
      cached_input_per_mtok: null,
      output_per_mtok: 4.5,
    })
    const read = parseAlibabaPricingHtml(withCacheTable()).rows
    const max = read.find((r) => r.model_slug === 'qwen4-max' && r.tier === null)
    expect(max).toMatchObject({ input_per_mtok: 1.5, cached_input_per_mtok: 0.075 })
    expect(max!.notes).toContain('5m cache writes $1.875; 1h cache writes $3')
    const cached = read.filter((r) => r.cached_input_per_mtok !== null)
    expect(cached.map((r) => r.model_slug)).toEqual(['qwen4-max'])
  })

  test('a cache price table that names no model, or no priced one, fails the parse', () => {
    expect(() => parseAlibabaPricingHtml(withCacheTable(''))).toThrow(
      'a cache price table names no model',
    )
    expect(() =>
      parseAlibabaPricingHtml(withCacheTable(CACHE_CAPTION.replace('qwen4-max', 'qwen9-max'))),
    ).toThrow('a cache price for qwen9-max, which has no International row')
  })

  // Issue #427: the Qwen Flash Singapore table has a Pattern column that only
  // qwen3.8-flash and qwen3.7-flash fill; the other rows print their band in its
  // place, so reading them by the header stores the band as a price.
  test('a row that omits the Pattern cell is read without it, not by position', () => {
    const read = parseAlibabaPricingHtml(fixtureText('fixtures/pricing/alibaba-pricing.html'))
    const flash = Object.fromEntries(
      read.rows.map((r) => [
        `${r.model_slug}:${r.tier ?? ''}`,
        [r.input_per_mtok, r.output_per_mtok],
      ]),
    )
    expect(flash['qwen3.6-flash:']).toEqual([0.25, 1.5])
    expect(flash['qwen3.6-flash:input_256k_1m']).toEqual([1, 4])
    expect(flash['qwen3.5-flash:']).toEqual([0.1, 0.4])
    expect(flash['qwen-flash:']).toEqual([0.05, 0.4])
    expect(flash['qwen-flash:input_256k_1m']).toEqual([0.25, 2])
    expect(flash['qwen3.8-flash:']).toEqual([0.15, 0.47])
  })

  // Not skipped: this is a 'set' lane, so a row left out would read as a delisting.
  test('a short row whose cells fit no layout fails the parse, never stored from a guess', () => {
    const page = fixtureText('fixtures/pricing/alibaba-pricing.html')
    const at = page.indexOf('<p>qwen3.5-flash</p>')
    const band = '<p>0&lt;Token≤1M</p>'
    expect(page.indexOf(band, at)).toBeGreaterThan(at)
    // The band becomes a bare price: no cell then says which column it is in.
    const broken = page.slice(0, at) + page.slice(at).replace(band, '<p>$0.1</p>')
    expect(() => parseAlibabaPricingHtml(broken)).toThrow(
      /Qwen-Flash: a row's cells fit no column layout: qwen3\.5-flash/,
    )
  })

  test('a re-translated heading still matches; an unrelated one never does', () => {
    const page = fixtureText('fixtures/pricing/alibaba-pricing.html')
    const heading = 'Text Generation - Qwen <span'
    expect(page).toContain(heading)
    const renamed = page.replace(heading, 'text  generation – QWEN <span')
    expect(parseAlibabaPricingHtml(renamed).rows).toHaveLength(58)
    const other = page.replace(heading, 'Text Generation - Qwen Plus <span')
    expect(() => parseAlibabaPricingHtml(other)).toThrow('0 <h2> headings')
    // An open-weight section with no generation line is a page we no longer understand.
    const open = 'Text Generation-Qwen-Open Source Edition'
    const lines = page.slice(page.indexOf(open)).match(/<h3[^>]*>Qwen\d/g) ?? []
    expect(lines.length).toBeGreaterThan(0)
    let renumbered = page.slice(page.indexOf(open))
    for (const l of lines) renumbered = renumbered.replace(l, l.replace(/Qwen(?=\d)/, 'Model '))
    expect(() => parseAlibabaPricingHtml(page.slice(0, page.indexOf(open)) + renumbered)).toThrow(
      'no line under the open-weight section',
    )
  })

  // 2026-12-08 ~21:10Z: Alibaba republished the page as a new machine translation. The
  // open-weight heading, the band column and the promotion wording changed; every poll
  // failed on "expected one input token range column" until the parser read both forms.
  test('the 2026-12-08 re-translation reads the same rows as the one before it', () => {
    const page = fixtureText('fixtures/pricing/alibaba-pricing.html')
    expect(page).toContain('Number of input tokens per request')
    expect(page).toContain('Original $0.4<strong>(limited-time 20% discount)</strong>')
    expect(by['qwen3.7-plus:']!.notes).toContain(
      'list price shown; Limited-time 20% off at the read',
    )
    // The open-weight section under its earlier title still reads.
    const earlier = page.replace(
      'Text Generation-Qwen-Open Source Edition',
      'Text generation - Qwen open-source version',
    )
    expect(earlier).not.toBe(page)
    expect(parseAlibabaPricingHtml(earlier).rows).toEqual(out.rows)
    // So does the band column under its earlier label.
    const band = page.replaceAll('Number of input tokens per request', 'Input tokens per request')
    expect(parseAlibabaPricingHtml(band).rows).toEqual(out.rows)
  })

  test('a price in a shape the parser does not know fails the parse', () => {
    const text = fixtureText('fixtures/pricing/alibaba-pricing.html').replace(
      '<p>$0.15</p>',
      '<p>¥1.08</p>',
    )
    expect(() => parseAlibabaPricingHtml(text)).toThrow('does not print a USD price')
  })
})

describe('moonshot-models-md', () => {
  test('the four current ids, with no price and no context', () => {
    const out = parseMoonshotModelsMd(fixtureText('fixtures/pricing/moonshot-models.md'))
    expect(out.rows.map((r) => r.model_slug)).toEqual([
      'kimi-k3',
      'kimi-k3.1-pro',
      'kimi-k3.1-pro-highspeed',
      'kimi-k3.2-flash',
    ])
    for (const r of out.rows) {
      expect(r).toMatchObject({
        provider: 'moonshot',
        tier: null,
        context_window: null,
        input_per_mtok: null,
        cached_input_per_mtok: null,
        output_per_mtok: null,
      })
    }
  })
})

describe('deepseek-status', () => {
  const rss = fixtureText('fixtures/status/deepseek-status.xml')
  const atom = fixtureText('fixtures/status/deepseek-status-atom.xml')
  const out = parseDeepseekStatus(rss, atom)

  test('one row per incident, start from the RSS feed and end from the Atom feed, in UTC', () => {
    expect(out.rows).toHaveLength(28)
    const row = out.rows.find((r) => r.incident_id === '7202016104287')!
    expect(row).toMatchObject({
      provider: 'deepseek',
      title: 'DeepSeek 网页/API 部分中断（DeepSeek Web/API Partially Unavailable）',
      impact: null,
      status: 'resolved',
      // pubDate 16:58:16 +0800; the Atom entry's updated 18:48:02+08:00.
      started_at: '2026-11-03T08:58:16Z',
      resolved_at: '2026-11-03T10:48:02Z',
      incident_url: 'https://status.deepseek.com/incidents/7202016104287',
      components: [
        'DeepSeek V4 Pro API服务(API Service)',
        'DeepSeek V4.1 Flash API服务(API Service)',
        '对话服务(Chatservice)',
      ],
    })
    expect(out.rows.every((r) => r.resolved_at !== null && r.resolved_at > r.started_at)).toBe(true)
  })

  test('an incident missing from the Atom feed fails rather than reading as open', () => {
    const cut = atom.replace(/<entry>[\s\S]*?7202016104287[\s\S]*?<\/entry>/, '')
    expect(() => parseDeepseekStatus(rss, cut)).toThrow('not in the Atom feed')
  })
})

describe('edgar-submissions-baba', () => {
  test('keeps the 20-F annual reports and drops the 6-Ks', () => {
    const whitelist = parseCikWhitelistBlock(fixtureText('sources.yaml'))
    const { rows, skipped } = parseEdgarSubmissions(
      fixtureText('fixtures/sec/edgar-submissions-baba.json'),
      whitelist,
      provenanceOf('edgar-submissions-baba'),
    )
    expect(rows.map((r) => [r.form, r.file_date])).toEqual([
      ['20-F', '2025-06-26'],
      ['20-F', '2026-05-20'],
    ])
    expect(rows.every((r) => r.whitelist_cik === '0001577552')).toBe(true)
    expect(skipped).toBe(148)
  })
})
