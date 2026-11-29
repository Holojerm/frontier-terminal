import { describe, expect, it } from 'vitest'

import { verifyGdeltToken } from '../server/utils/gdelt-auth'

describe('verifyGdeltToken', () => {
  const TOKEN = 'gdelt-token-0123456789abcdef0123456789abcdef'

  it('is a 404 when no token is configured, whatever the request says', async () => {
    expect(await verifyGdeltToken(`Bearer ${TOKEN}`, '')).toEqual({ ok: false, status: 404 })
    expect(await verifyGdeltToken(`Bearer ${TOKEN}`, undefined)).toEqual({ ok: false, status: 404 })
    expect(await verifyGdeltToken(`Bearer short`, 'short')).toEqual({ ok: false, status: 404 })
  })

  it('is a 401 for a missing, malformed, or wrong bearer', async () => {
    expect(await verifyGdeltToken(undefined, TOKEN)).toEqual({ ok: false, status: 401 })
    expect(await verifyGdeltToken(`Basic ${TOKEN}`, TOKEN)).toEqual({ ok: false, status: 401 })
    expect(await verifyGdeltToken(`Bearer ${TOKEN}x`, TOKEN)).toEqual({ ok: false, status: 401 })
  })

  it('is ok for the configured token', async () => {
    expect(await verifyGdeltToken(`Bearer ${TOKEN}`, TOKEN)).toEqual({ ok: true })
  })
})
