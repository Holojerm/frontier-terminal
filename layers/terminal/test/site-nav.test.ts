import { describe, expect, it } from 'vitest'

import { SITE_ENTRY_POINTS, SITE_GROUPS } from '../app/utils/site-nav'

// A dataset has one name: the menu's label is the page's H1, its llms.txt title, and the
// first words of its <title>.

// The tests run in workerd, which has no file system: vite reads the page files instead.
const PAGES = import.meta.glob<string>('../../*/app/pages/**/*.vue', {
  query: '?raw',
  import: 'default',
  eager: true,
})

function pageSource(route: string): string {
  const ends = [`/app/pages${route}.vue`, `/app/pages${route}/index.vue`]
  const file = Object.keys(PAGES).find((f) => ends.some((e) => f.endsWith(e)))
  if (!file) throw new Error(`No page for ${route}`)
  return PAGES[file]!
}

const links = [...SITE_GROUPS.flatMap((g) => g.links), ...SITE_ENTRY_POINTS]

describe('site nav names', () => {
  it.each(links.map((l) => [l.to, l.label]))('%s is titled %s', (to, label) => {
    const source = pageSource(to)
    const h1 = source.match(/<TerminalPage[^>]*?\btitle="([^"]+)"/)?.[1]
    const meta = source.match(/publicPage:\s*\{[\s\S]*?\btitle:\s*'([^']+)'/)?.[1]
    const seo = source.match(/useSeo\(\{\s*title:\s*'([^']+)'/)?.[1]
    expect(h1).toBe(label)
    expect(meta).toBe(label)
    expect(seo === label || seo?.startsWith(`${label}: `)).toBe(true)
  })
})
