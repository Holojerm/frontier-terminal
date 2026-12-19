// What the thesis recipes read from their public sources. Part of EXPORT_TABLES
// (server/registries/export-tables.ts), which fixes the order; the adoption
// layer's download_series follows it (layers/adoption/server/export-tables/downloads.ts).

import { ne } from 'drizzle-orm'

import * as tables from '#server/db/schema'
import { countedRows } from '#layers/core/server/utils/row-counts'
import { plainTable, type ExportTable } from '#layers/core/server/utils/terminal-export-views'

/**
 * The recipe whose rows /export never serves: Cloudflare Radar's, under CC
 * BY-NC 4.0. The export labels each row with our own license, and a
 * licensee's key relabels the older ones for commercial use; neither is ours
 * to say of this data. /api/adoption serves it, naming its license.
 */
export const EXPORT_WITHHELD_RECIPE = 'radar-agent-traffic'

export const RECIPE_TABLES = {
  recipe_observations: plainTable(
    'recipe_observations',
    'What each thesis recipe read from its public source (server/registries/recipes.ts). One row per recipe, key, and date, with the value, the fields kept beside it, and the R2 key of the raw bytes. Cloudflare Radar’s rows (radar-agent-traffic, CC BY-NC 4.0) are left out. /api/adoption serves them.',
    tables.recipeObservations,
    {
      id: {
        type: 'text',
        key: true,
        meaning: 'SHA-256 (hex) of recipe_id, key and date: one row per recipe, key and date.',
      },
      recipe_id: {
        type: 'text',
        meaning: 'The recipe that read the value (server/registries/recipes.ts).',
      },
      company: {
        type: 'text',
        meaning:
          'The company the recipe reads about: a lab id or a company id (cloudflare, coreweave, …).',
      },
      key: {
        type: 'text',
        meaning:
          'What the number is of: a revenue tag, a department, a package, a GPU offer, an entry.',
      },
      date: {
        type: 'date',
        meaning:
          'What the number is for: a quarter end, a day, an entry’s date, or the run’s UTC date for a source that reports a current state.',
      },
      value: {
        type: 'number',
        unit: 'the recipe’s own (USD, USD per GPU-hour, a count, megawatts, …)',
        nullable: true,
        meaning: 'The number read. Null where the entry carries none.',
      },
      payload: {
        type: 'json',
        meaning:
          'JSON text (a string in the JSON export too): the fields kept beside the value, and all a judged rationale may cite.',
      },
      raw_key: {
        type: 'text',
        meaning:
          'Key of the raw response the value was read from in this site’s object store (R2).',
      },
      first_seen_at: {
        type: 'timestamp',
        meaning: 'When this recipe, key and date was first read, in UTC.',
      },
      source_url: { type: 'text', provenance: true, meaning: 'The URL the recipe fetched.' },
      fetched_at: {
        type: 'timestamp',
        provenance: true,
        meaning:
          'When the current value was read, in UTC. A re-read that finds the same value does not move it.',
      },
    },
    // id last: (recipe_id, key, date) is not unique, and a keyset needs a key that is.
    [
      tables.recipeObservations.recipe_id,
      tables.recipeObservations.key,
      tables.recipeObservations.date,
      tables.recipeObservations.id,
    ],
    'a recipe observation is rewritten in place when a re-read gives a different value, and the value it replaced is not kept.',
    (db) => countedRows(db, 'recipe_observations', EXPORT_WITHHELD_RECIPE),
    { recipe_id: tables.recipeObservations.recipe_id },
    ne(tables.recipeObservations.recipe_id, EXPORT_WITHHELD_RECIPE),
  ),
} satisfies Record<string, ExportTable>
