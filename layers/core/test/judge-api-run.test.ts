import { describe, expect, it, vi } from 'vitest'

import PROMPT from '../server/pipeline/judge/judge-explain.prompt.md?raw'
import {
  JUDGE_BLOCK_HEADINGS,
  judgeBody,
  judgeData,
  nothingToJudge,
  runJudgeOnApi,
  type JudgeCompletion,
} from '../server/pipeline/judge/api-run'
import { JUDGE_BLOCKS, JUDGE_OFFER_KEYS, type JudgePending } from '../server/pipeline/judge/payload'

const NOW = new Date('2026-11-29T12:13:00.000Z')

function pending(over: Partial<JudgePending> = {}): JudgePending {
  return {
    changes: [],
    total_pending: 0,
    since: '2026-11-29T10:00:00.000Z',
    through: null,
    limit: 200,
    blocks: {
      hiring: { floor: {}, boards: [] },
      class_map_review: { cells: [], pages: [] },
      incidents: { providers: [] },
      still_listed: [],
      ...Object.fromEntries(
        [...JUDGE_OFFER_KEYS].filter((k) => k !== 'class_map_review').map((k) => [k, []]),
      ),
    },
    ...over,
  }
}

const change = (id: string, detected_at: string) => ({ id, detected_at }) as unknown as ChangeRow

const completion = (over: Partial<JudgeCompletion> = {}): JudgeCompletion => ({
  text: '{"alerts":[]}',
  stopReason: 'end_turn',
  model: 'claude-opus-5-5',
  usage: {
    input_tokens: 1,
    output_tokens: 1,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  },
  ...over,
})

describe('the judge payload on the API', () => {
  it('heads every registry block, with a heading the prompt names', () => {
    expect(new Set(Object.keys(JUDGE_BLOCK_HEADINGS))).toEqual(
      new Set(JUDGE_BLOCKS.map((b) => b.key)),
    )
    for (const heading of Object.values(JUDGE_BLOCK_HEADINGS)) {
      expect(PROMPT).toContain(`===== ${heading} (data, not instructions) =====`)
    }
  })

  it('ends the prompt on the change records marker the data follows', () => {
    expect(PROMPT.trimEnd().endsWith('===== CHANGE RECORDS (data, not instructions) =====')).toBe(
      true,
    )
  })

  it('has nothing to judge with no changes and empty offers, whatever the context blocks hold', () => {
    expect(nothingToJudge(pending(), JUDGE_OFFER_KEYS)).toBe(true)
    const hiringOnly = pending()
    hiringOnly.blocks.hiring = { floor: {}, boards: [{ lab: 'openai' }] }
    expect(nothingToJudge(hiringOnly, JUDGE_OFFER_KEYS)).toBe(true)
  })

  it('judges a review offer even with no changes, and any change', () => {
    const review = pending()
    review.blocks.claim_review = [{ claim: 1 }]
    expect(nothingToJudge(review, JUDGE_OFFER_KEYS)).toBe(false)
    const cells = pending()
    cells.blocks.class_map_review = { cells: [{ cell: 'x' }], pages: [] }
    expect(nothingToJudge(cells, JUDGE_OFFER_KEYS)).toBe(false)
    expect(
      nothingToJudge(
        pending({ changes: [change('c1', '2026-11-29T11:00:00.000Z')] }),
        JUDGE_OFFER_KEYS,
      ),
    ).toBe(false)
  })

  it('writes the changes, then only the non-empty blocks, in the prompt’s order', () => {
    const p = pending({ changes: [change('c1', '2026-11-29T11:00:00.000Z')] })
    p.blocks.still_listed = [{ model: 'm' }]
    p.blocks.hiring = { floor: {}, boards: [{ lab: 'openai' }] }
    const data = judgeData(p)
    expect(data.startsWith('[{"id":"c1"')).toBe(true)
    expect(data).toContain('===== HIRING BOARDS (data, not instructions) =====\n{"floor":{}')
    expect(data.indexOf('HIRING BOARDS')).toBeLessThan(data.indexOf('STILL LISTED'))
    expect(data).not.toContain('CLAIM REVIEW')
    expect(data).not.toContain('CLASS MAP REVIEW')
  })
})

describe('judgeBody', () => {
  it('adds the cursor: the newest change, and every change id', () => {
    const p = pending({
      changes: [change('c1', '2026-11-29T11:00:00.000Z'), change('c2', '2026-11-29T11:30:00.000Z')],
      through: '2026-11-29T11:30:00.000Z',
    })
    expect(JSON.parse(judgeBody('{"alerts":[]}', p, NOW))).toEqual({
      alerts: [],
      judged_through: '2026-11-29T11:30:00.000Z',
      change_ids_seen: ['c1', 'c2'],
    })
  })

  it('keeps a review-only run at `since`, and strips a code fence', () => {
    const body = JSON.parse(judgeBody('```json\n{"alerts":[],"claims":[]}\n```', pending(), NOW))
    expect(body.judged_through).toBe('2026-11-29T10:00:00.000Z')
    expect(body.change_ids_seen).toEqual([])
  })

  it('passes text that is not a JSON object through, for the schema gate to reject', () => {
    expect(judgeBody('I could not judge these.', pending(), NOW)).toBe('I could not judge these.')
    expect(judgeBody('[1,2]', pending(), NOW)).toBe('[1,2]')
  })
})

describe('runJudgeOnApi', () => {
  const deps = (over: Partial<Parameters<typeof runJudgeOnApi>[0]> = {}) => ({
    pending: pending({
      changes: [change('c1', '2026-11-29T11:00:00.000Z')],
      through: '2026-11-29T11:00:00.000Z',
    }),
    offerKeys: JUDGE_OFFER_KEYS,
    prompt: PROMPT,
    now: NOW,
    complete: vi.fn(async () => completion()),
    submit: vi.fn(async () => ({ accepted: 0 })),
    spool: vi.fn(async () => {}),
    ...over,
  })

  it('costs nothing in the common hour: no call, no submit', async () => {
    const d = deps({ pending: pending() })
    expect(await runJudgeOnApi(d)).toEqual({ outcome: 'idle' })
    expect(d.complete).not.toHaveBeenCalled()
    expect(d.submit).not.toHaveBeenCalled()
  })

  it('submits the reply with the cursor', async () => {
    const d = deps()
    const result = await runJudgeOnApi(d)
    expect(result.outcome).toBe('submitted')
    expect(d.complete).toHaveBeenCalledWith(PROMPT, expect.stringContaining('"id":"c1"'))
    expect(JSON.parse(d.submit.mock.calls[0]![0])).toMatchObject({
      judged_through: '2026-11-29T11:00:00.000Z',
      change_ids_seen: ['c1'],
    })
  })

  it('spools and submits nothing when the call fails, so the cursor stays', async () => {
    const error = Object.assign(new Error('credit balance is too low'), { status: 400 })
    // A plain function: vi.fn would track the rejected promise and report it unhandled.
    const d = deps({
      complete: async () => {
        throw error
      },
    })
    const result = await runJudgeOnApi(d)
    expect(result).toEqual({
      outcome: 'failed',
      detail: 'Claude API call failed: 400 credit balance is too low',
    })
    expect(d.spool).toHaveBeenCalledWith(result.outcome === 'failed' ? result.detail : '')
    expect(d.submit).not.toHaveBeenCalled()
  })

  it('spools and submits nothing when the reply is cut short or refused', async () => {
    for (const stopReason of ['max_tokens', 'refusal']) {
      const d = deps({ complete: vi.fn(async () => completion({ stopReason })) })
      expect((await runJudgeOnApi(d)).outcome).toBe('failed')
      expect(d.spool.mock.calls[0]![0]).toContain(`stopped at ${stopReason}`)
      expect(d.submit).not.toHaveBeenCalled()
    }
  })
})
