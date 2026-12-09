// Rewrites layers/core/shared/utils/source-pages.ts from sources.yaml › `page:`.
// Run after adding or changing a `page:`; `bun run format` settles the line breaks.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { readSourcePages, renderSourcePages } from './lib/source-pages'

const root = fileURLToPath(new URL('../', import.meta.url))
const pages = readSourcePages(readFileSync(`${root}sources.yaml`, 'utf8'))
writeFileSync(`${root}layers/core/shared/utils/source-pages.ts`, renderSourcePages(pages))
console.warn(`source-pages.ts: ${pages.length} pages`)
