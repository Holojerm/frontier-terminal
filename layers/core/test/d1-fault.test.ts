// A D1 failure inside a route's query answers 503, not a bare 500.

import { afterEach, describe, expect, it } from 'vitest'

afterEach(resumeD1ForTest)

const failedQuery = (ids: number) =>
  Object.assign(
    new Error(
      `Failed query: select "id" from "changes" where "id" in (${'?, '.repeat(ids - 1)}?)\nparams: ${'x,'.repeat(ids)}`,
    ),
    { cause: new Error('D1_ERROR: string or blob too big: SQLITE_TOOBIG') },
  )

describe('d1 fault mapping', () => {
  it('recognises a failed query and a D1 error, and nothing else', () => {
    expect(isD1Fault(failedQuery(3))).toBe(true)
    expect(isD1Fault(new Error('D1_ERROR: Network connection lost'))).toBe(true)
    expect(isD1Fault(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isD1Fault(Object.assign(new Error('Failed query: x'), { statusCode: 400 }))).toBe(false)
  })

  it('throws a 503 whose cause survives the 500-character spool', async () => {
    const thrown = await withDatabaseFault(async () => {
      throw failedQuery(95)
    })().catch((e: unknown) => e)
    expect(thrown).toMatchObject({ statusCode: 503, message: 'Database unavailable' })
    const detail = `503 ${errorDetail(thrown)}`
    expect(detail.length).toBeLessThan(500)
    expect(detail).toContain('SQLITE_TOOBIG')
  })

  // Both forms production has logged, behind drizzle's wrapper.
  const overloaded = (why: string) =>
    Object.assign(new Error('Failed query: select max("started_at") from "source_runs"'), {
      cause: new Error(`D1_ERROR: D1 DB is overloaded. ${why}`),
    })

  it('sends nothing more for D1_PAUSE_MS once D1 is overloaded, and nothing twice', async () => {
    let reads = 0
    const read = withDatabaseFault(async () => {
      reads++
      throw overloaded('Too many resources consumed within a 10 second window.')
    })
    await expect(read()).rejects.toMatchObject({ statusCode: 503 })
    expect(reads).toBe(1)
    expect(isD1Paused()).toBe(true)

    // Refused here, as a D1 fault, so a route still falls back to its last good payload.
    const refused = await read().catch((e: unknown) => e)
    expect(reads).toBe(1)
    expect(isDatabaseFault(refused)).toBe(true)

    expect(isD1Paused(Date.now() + D1_PAUSE_MS)).toBe(false)
  })

  it('does not pause for a fault that is not an overload', async () => {
    await expect(
      withDatabaseFault(async () => {
        throw failedQuery(3)
      })(),
    ).rejects.toMatchObject({ statusCode: 503 })
    expect(isD1Overload(failedQuery(3))).toBe(false)
    expect(isD1Paused()).toBe(false)
  })

  it('passes other errors and results through unchanged', async () => {
    const bug = new TypeError('x is undefined')
    expect(asDatabaseFault(bug)).toBe(bug)
    await expect(withDatabaseFault(async (n: number) => n + 1)(1)).resolves.toBe(2)
  })
})
