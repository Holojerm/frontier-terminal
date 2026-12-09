// The last-good pointer outlives a deploy whose payload epoch is unchanged
// (nuxt.config.ts › payloadEpoch), and the epoch leaves out every `app/`
// directory. That holds only while no file a query can reach imports from one:
// a page-side change would then alter a payload without moving the epoch.

import { describe, expect, it } from 'vitest'

const SERVER_SIDE = import.meta.glob(
  ['/server/**/*.ts', '/shared/**/*.ts', '/layers/*/server/**/*.ts', '/layers/*/shared/**/*.ts'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

// `from '…/app/…'`, `from '~/…'` and `from '#layers/<name>/app/…'`: the page side.
const APP_IMPORT = /from\s+['"](?:[^'"]*\/app\/[^'"]*|~\/[^'"]*|@\/[^'"]*)['"]/

describe('the payload epoch', () => {
  it('covers every file the server side imports: none comes from an app/ directory', () => {
    const files = Object.keys(SERVER_SIDE)
    expect(files.length).toBeGreaterThan(500)
    const offenders = files.filter((file) => APP_IMPORT.test(SERVER_SIDE[file]!))
    expect(offenders).toEqual([])
  })
})
