import { describe, expect, it } from 'vitest'

import {
  miscountedIncidents,
  miscountedProducts,
  ungroupedComponents,
} from '../shared/utils/incident-checks'

const TO = '2026-12-09T03:00:00.000Z'
const read = (provider: LabId, last_window: number, prior_window: number) => ({
  provider,
  feed: 'ok' as const,
  reason: null,
  window_to: TO,
  last_window,
  prior_window,
})
const cut = (
  provider: LabId,
  last_window = 0,
  reason: string | null = 'No public status feed.',
) => ({
  provider,
  feed: 'no_public_feed' as const,
  reason,
  window_to: null,
  last_window,
  prior_window: 0,
})
const started = (provider: LabId, ...days: string[]) =>
  days.map((day) => ({
    provider,
    started_at: `${day}T12:00:00.000Z`,
    components: [] as string[],
  }))
const filed = (provider: LabId, component: string, ...days: string[]) =>
  started(provider, ...days).map((i) => ({ ...i, components: [component, 'Login'] }))
const product = (
  key: string,
  provider: LabId,
  last_window: number,
  prior_window: number,
  window_to: string | null = TO,
) => ({ key, provider, window_to, last_window, prior_window, coverage_from: null as string | null })
const group = (
  key: string,
  provider: LabId,
  surface: 'api' | 'app' | 'none',
  last_window: number,
  prior_window: number,
  coverage_from: string | null = '2026-10-01T00:00:00.000Z',
) => ({ ...product(key, provider, last_window, prior_window), surface, coverage_from })
const payload = (
  providers: ReturnType<typeof read | typeof cut>[],
  incidents: ReturnType<typeof started>,
  products: ReturnType<typeof product>[] = [],
  surfaces: ReturnType<typeof group>[] = [],
) => ({ window_days: 30, history_days: 90, providers, products, surfaces, incidents })

describe('miscountedIncidents', () => {
  const incidents = started('openai', '2026-12-01', '2026-11-20', '2026-10-25')

  it('passes counts that match the list, beside a lab with no feed and a stated reason', () => {
    expect(miscountedIncidents(payload([read('openai', 2, 1), cut('meta')], incidents))).toEqual([])
  })

  it('flags a window that is not a count of the listed incidents', () => {
    expect(miscountedIncidents(payload([read('openai', 3, 1)], incidents))).toEqual([
      'openai: states 3 and 1 before, the list holds 2 and 1',
    ])
  })

  // The home incidents line: a lab with no status feed must read as a gap, never as 0.
  it('flags a lab with no feed that states no reason or counts incidents', () => {
    expect(miscountedIncidents(payload([cut('meta', 0, null), cut('alibaba', 4)], []))).toEqual([
      'meta: no feed, no reason',
      'alibaba: feed no_public_feed, yet counts 4 and 0 with 0 listed',
    ])
  })

  it('skips the recount when the list is shorter than the two windows', () => {
    const short = { ...payload([read('openai', 9, 9)], incidents), history_days: 30 }
    expect(miscountedIncidents(short)).toEqual([])
  })
})

describe('miscountedProducts', () => {
  const incidents = [
    ...filed('openai', 'Dots', '2026-12-01', '2026-10-25'),
    ...started('openai', '2026-11-20'),
    ...filed('xai', 'Grok Bot: Imagine', '2026-12-02'),
    // Another lab's component of the same name is not this product's.
    ...filed('xai', 'Dots', '2026-12-03'),
  ]
  const labs = [read('openai', 2, 1), read('xai', 2, 0)]

  it('passes counts of the listed incidents that name the product’s components', () => {
    const products = [product('dots', 'openai', 1, 1), product('grok-bot', 'xai', 1, 0)]
    expect(miscountedProducts(payload(labs, incidents, products))).toEqual([])
  })

  it('flags a count the list does not hold, and a window that is not the lab’s', () => {
    const products = [
      product('dots', 'openai', 2, 1),
      product('grok-bot', 'xai', 1, 0, '2026-12-01T00:00:00.000Z'),
    ]
    expect(miscountedProducts(payload(labs, incidents, products))).toEqual([
      'dots: states 2 and 1 before, the list holds 1 and 1',
      `grok-bot: counts to 2026-12-01T00:00:00.000Z, its lab to ${TO}`,
    ])
  })

  it('flags an untracked product and one counted for a lab with no feed read', () => {
    const products = [product('muse', 'meta', 0, 0), product('dots', 'openai', 3, 0)]
    expect(miscountedProducts(payload([cut('openai')], [], products))).toEqual([
      'muse: not a tracked product or group of meta',
      'dots: counts 3 and 0 with no feed read',
    ])
  })
})

describe('API and app groups', () => {
  const incidents = [
    // Two groups named: counts in both.
    ...filed('openai', 'Chat Completions', '2026-12-01').map((i) => ({
      ...i,
      components: ['Chat Completions', 'Conversations'],
    })),
    ...filed('openai', 'Codex on Web', '2026-11-01'),
    // Login alone is in both of OpenAI's groups, so it names neither.
    ...filed('openai', 'Login', '2026-12-02').map((i) => ({ ...i, components: ['Login'] })),
    // No component at all, after components were first read: no group named.
    ...started('openai', '2026-12-03'),
    // Before coverage_from, no incident could name a group: not counted as "none".
    ...started('openai', '2026-09-20'),
    ...filed('xai', 'Grok API: Chat', '2026-12-04').map((i) => ({
      ...i,
      components: ['Grok API: Chat', 'Grok: grok.com', 'Grok Build: Desktop', 'Grok (Build)'],
    })),
    // The names xAI's feed printed before it prefixed the group, and two that fit no one group.
    ...filed('xai', 'Global (api.x.ai)', '2026-10-25').map((i) => ({
      ...i,
      components: ['Global (api.x.ai)', 'Grok (iOS)', 'Cursor IDE (Desktop)', 'Voice', 'Origin'],
    })),
  ]
  const labs = [read('openai', 3, 1), read('xai', 1, 1)]
  const rows = [
    group('openai-api', 'openai', 'api', 1, 0),
    group('openai-chatgpt', 'openai', 'app', 1, 0),
    group('openai-codex', 'openai', 'app', 0, 1),
    group('openai-none', 'openai', 'none', 2, 0),
    group('xai-api', 'xai', 'api', 1, 1),
    group('xai-grok', 'xai', 'app', 1, 1),
    group('xai-grok-build', 'xai', 'app', 1, 1),
    group('xai-grok-bot', 'xai', 'app', 0, 0),
    group('xai-none', 'xai', 'none', 0, 0),
  ]

  it('passes group counts that recount the list, an incident in every group it names', () => {
    expect(miscountedProducts(payload(labs, incidents, [], rows))).toEqual([])
  })

  it('flags a group or a none row the list does not bear out', () => {
    const wrong = rows.map((r) =>
      r.key === 'openai-api' || r.key === 'openai-none' ? { ...r, last_window: 3 } : r,
    )
    expect(miscountedProducts(payload(labs, incidents, [], wrong))).toEqual([
      'openai-api: states 3 and 0 before, the list holds 1 and 0',
      'openai-none: states 3 and 0 before, the list holds 2 and 0',
    ])
  })

  it('names a component the map does not place, and leaves ungrouped labs alone', () => {
    const alone = (provider: LabId, component: string) =>
      started(provider, '2026-12-05').map((i) => ({ ...i, components: [component] }))
    const drifted = [
      ...incidents,
      ...alone('openai', 'Sora'),
      ...alone('xai', 'Grok Phone: Calls'),
      ...alone('anthropic', 'claude.ai'),
    ]
    expect(ungroupedComponents({ incidents })).toEqual([])
    expect(ungroupedComponents({ incidents: drifted })).toEqual([
      'openai: Sora: in no group of the status-page map',
      'xai: Grok Phone: Calls: in no group of the status-page map',
    ])
  })
})
