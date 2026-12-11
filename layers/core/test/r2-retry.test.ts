// R2's error 10001 says "Please try again", and every source that hit it was
// fine on its next tick (#1062): withR2Retry spends one short retry on it.

import { describe, expect, it } from 'vitest'

const INTERNAL = 'put: We encountered an internal error. Please try again. (10001)'

function flaky<T>(failures: unknown[], value: T) {
  let calls = 0
  const op = async () => {
    calls++
    const failure = failures.shift()
    if (failure !== undefined) throw failure
    return value
  }
  return { op, calls: () => calls }
}

describe('withR2Retry', () => {
  it('retries once after R2_RETRY_DELAY_MS on error 10001', async () => {
    const waits: number[] = []
    const { op, calls } = flaky([new Error(INTERNAL)], 'stored')
    await expect(withR2Retry(op, async (ms) => void waits.push(ms))).resolves.toBe('stored')
    expect(calls()).toBe(2)
    expect(waits).toEqual([R2_RETRY_DELAY_MS])
  })

  it('does not retry any other error', async () => {
    const waits: number[] = []
    const { op, calls } = flaky([new Error('object too large')], 'stored')
    await expect(withR2Retry(op, async (ms) => void waits.push(ms))).rejects.toThrow(
      'object too large',
    )
    expect(calls()).toBe(1)
    expect(waits).toEqual([])
  })

  it('rethrows when the retry fails too', async () => {
    const second = new Error(INTERNAL.replace('put', 'get'))
    const { op, calls } = flaky([new Error(INTERNAL), second], 'stored')
    await expect(withR2Retry(op, async () => {})).rejects.toBe(second)
    expect(calls()).toBe(2)
  })

  it('does not wait or retry when the first call succeeds', async () => {
    const waits: number[] = []
    const { op, calls } = flaky([], 'stored')
    await expect(withR2Retry(op, async (ms) => void waits.push(ms))).resolves.toBe('stored')
    expect(calls()).toBe(1)
    expect(waits).toEqual([])
  })
})

describe('isR2InternalError', () => {
  it('matches the 10001 code, not other R2 errors', () => {
    expect(isR2InternalError(new Error(INTERNAL))).toBe(true)
    expect(isR2InternalError('internal error (10001)')).toBe(true)
    expect(isR2InternalError(new Error('KV PUT failed: 414 length 10001 exceeds'))).toBe(false)
    expect(isR2InternalError(new Error('Precondition failed (10031)'))).toBe(false)
  })
})
