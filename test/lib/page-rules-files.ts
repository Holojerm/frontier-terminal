// Where the page rules keep their two files: the committed baseline, and what the last
// sweep measured. Playwright empties test-results/ when a run starts, so the second is
// always one run's routes.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { BASELINE_FILE, type Baseline, type Measured } from './page-rules'

const RUN_DIR = resolve('test-results/page-rules')

export interface RunRow {
  route: string
  measured: Measured
  /** What measuring added to the route's test. */
  ms: number
}

export const readBaseline = (): Baseline =>
  JSON.parse(readFileSync(resolve(BASELINE_FILE), 'utf8')) as Baseline

export const writeBaseline = (text: string) => writeFileSync(resolve(BASELINE_FILE), text)

export function saveRun(index: number, row: RunRow) {
  mkdirSync(RUN_DIR, { recursive: true })
  writeFileSync(join(RUN_DIR, `${index}.json`), JSON.stringify(row, null, 2))
}

export function readRun(): RunRow[] {
  if (!existsSync(RUN_DIR)) return []
  return readdirSync(RUN_DIR)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(RUN_DIR, name), 'utf8')) as RunRow)
}
