// /data's two registries stay complete: every product page has a Methods section to link
// to (`/data#method-<route>`), and every exported table sits under a subject.

import { describe, expect, it } from 'vitest'

import { EXPORT_TABLES } from '#server/registries/export-tables'

import { DATA_SUBJECTS } from '../app/utils/data-subjects'
import { METHOD_PAGES } from '../shared/utils/method-pages'

/** Pages that describe the site rather than a figure on it. */
const NOT_PRODUCT = new Set(['about', 'data', 'license', 'contact', 'subscribe', 'design-system'])

// The tests run in workerd, which has no file system: vite lists the page files instead.
const PAGE_FILES = Object.keys({
  ...import.meta.glob('../../../app/pages/**/*.vue'),
  ...import.meta.glob('../../*/app/pages/**/*.vue'),
})

/** The route key a page's methods sit under: its first path segment, `home` for /. */
const routeKey = (file: string) => {
  const first = file
    .split('/app/pages/')[1]!
    .replace(/\.vue$/, '')
    .split('/')[0]!
  return first === 'index' ? 'home' : first
}

describe('/data registries', () => {
  it('gives every product page a Methods section', () => {
    const routes = new Set(PAGE_FILES.map(routeKey))
    expect(routes.has('prices')).toBe(true)
    const covered = new Set(METHOD_PAGES.map((p) => p.route))
    const missing = [...routes].filter((r) => !NOT_PRODUCT.has(r) && !covered.has(r))
    expect(missing).toEqual([])
  })

  it('names each Methods section and figure once', () => {
    const routes = METHOD_PAGES.map((p) => p.route)
    expect(new Set(routes).size).toBe(routes.length)
    for (const p of METHOD_PAGES) {
      const ids = p.figures.map((f) => f.id)
      expect(new Set(ids).size, p.route).toBe(ids.length)
      expect(p.figures.length, p.route).toBeGreaterThan(0)
    }
  })

  it('places every exported table under a subject, once', () => {
    const placed = DATA_SUBJECTS.flatMap((s) => s.tables)
    expect(new Set(placed).size).toBe(placed.length)
    const exported = Object.keys(EXPORT_TABLES)
    expect(exported.filter((t) => !placed.includes(t))).toEqual([])
    expect(placed.filter((t) => !exported.includes(t))).toEqual([])
  })
})
