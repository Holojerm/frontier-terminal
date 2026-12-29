// pathForLog() is what keeps query strings out of every log line: the error
// plugin writes `event.path` on every 5xx, and a query string is where a caller
// puts the things a log should never keep.

import { describe, expect, it, vi } from 'vitest'

describe('pathForLog', () => {
  it('drops the query string', () => {
    expect(pathForLog('/api/pricing?provider=openai&t=signed-token')).toBe('/api/pricing')
  })

  it('drops the fragment, and a query and fragment together', () => {
    expect(pathForLog('/filings#token=abc')).toBe('/filings')
    expect(pathForLog('/filings?a=1#token=abc')).toBe('/filings')
  })

  it('leaves a bare path alone', () => {
    expect(pathForLog('/api/status')).toBe('/api/status')
    expect(pathForLog('/')).toBe('/')
  })

  it('passes undefined through so callers can spread it into JSON', () => {
    expect(pathForLog(undefined)).toBeUndefined()
    expect(pathForLog('')).toBeUndefined()
  })
})

describe('a failed query in a log line', () => {
  const words = 'Dear Mom,\n   at last,3 Elm St'
  const failed = `Failed query: insert into "notes" ("words") values (?)\nparams: ${words}`

  it('says which query, and none of its values', () => {
    expect(withoutParams(failed)).toBe(
      'Failed query: insert into "notes" ("words") values (?)\nparams: [left out]',
    )
    const stack = `Error: ${failed}\n    at one (a.js:1)\n    at two (b.js:2)`
    expect(withoutParams(stack)).not.toMatch(/Mom|Elm|last/)
    expect(withoutParams(stack)).toContain('\n    at one (a.js:1)\n    at two (b.js:2)')
  })

  it('is cut wherever it is in the line, nested causes included', () => {
    const line = vi.spyOn(console, 'error').mockImplementation(() => {})
    logEvent('error', 'x', {
      error: String(new Error(failed)),
      more: { stack: `Error: ${failed}\n    at one (a.js:1)`, causes: [failed] },
    })
    const written = String(line.mock.calls[0]![0])
    line.mockRestore()
    expect(written).not.toMatch(/Mom|Elm/)
    expect(written.match(/\[left out\]/g)).toHaveLength(3)
  })

  it('leaves every other text alone', () => {
    expect(withoutParams('D1_ERROR: no such table')).toBe('D1_ERROR: no such table')
  })
})
