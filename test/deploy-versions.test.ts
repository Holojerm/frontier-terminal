import { describe, expect, it } from 'vitest'

import {
  liveVersion,
  overrideHeader,
  publishAnswer,
  uploadedVersion,
} from '../scripts/lib/deploy-versions'

describe('uploadedVersion', () => {
  it('finds the upload among the session lines', () => {
    const output = [
      '{"type":"wrangler-session","version":1}',
      '{"type":"version-upload","version":1,"version_id":"dc8dcd28"}',
      '',
    ].join('\n')
    expect(uploadedVersion(output)).toBe('dc8dcd28')
    expect(uploadedVersion('{"type":"wrangler-session"}\n')).toBeNull()
  })
})

describe('liveVersion', () => {
  const status = (versions: unknown) => `a notice\n${JSON.stringify({ id: 'x', versions })}\n`
  it('is the version with all the traffic, with one left at 0% by a failed deploy or not', () => {
    expect(liveVersion(status([{ version_id: 'a', percentage: 100 }]))).toBe('a')
    expect(
      liveVersion(
        status([
          { version_id: 'b', percentage: 0 },
          { version_id: 'a', percentage: 100 },
        ]),
      ),
    ).toBe('a')
  })
  it('is null when the traffic is split, or nothing was printed', () => {
    expect(
      liveVersion(
        status([
          { version_id: 'a', percentage: 50 },
          { version_id: 'b', percentage: 50 },
        ]),
      ),
    ).toBeNull()
    expect(liveVersion('')).toBeNull()
  })
})

it('names the worker and the version in the override header', () => {
  expect(overrideHeader('my-app', 'dc8dcd28')).toEqual({
    'Cloudflare-Workers-Version-Overrides': 'my-app="dc8dcd28"',
  })
})

describe('publishAnswer', () => {
  it('counts only an answer from the build being deployed', () => {
    expect(publishAnswer({ status: 'published', build: 'new' }, 'new')).toBe('done')
    expect(publishAnswer({ status: 'current', build: 'new' }, 'new')).toBe('done')
    expect(publishAnswer({ status: 'current', build: 'old' }, 'new')).toBe('other-build')
    expect(publishAnswer(null, 'new')).toBe('other-build')
  })
  it('waits for another run to finish', () => {
    expect(publishAnswer({ status: 'held', build: 'new' }, 'new')).toBe('wait')
  })
})
