// The capability rows' join to the price catalog, as a table. Listed in EXPORT_TABLES
// (server/registries/export-tables.ts) after the recipe_observations rows it is computed from.

import type { PipelineDb } from '#layers/core/server/utils/pipeline-store'
import { PointInTimeError } from '#layers/core/server/utils/terminal-asof'
import type { ColumnDocs, ExportTable, Row } from '#layers/core/server/utils/terminal-export-views'
import { skuCatalog } from '#layers/pricing/server/utils/sku-match'
import { capabilityRead, readEciFile } from '../utils/terminal-capability'

const CAPABILITY_PRICES_DOCS: ColumnDocs = {
  model: {
    type: 'text',
    key: true,
    meaning:
      'Epoch AI’s name for the model, exactly: the key of its epoch-eci rows in recipe_observations.',
  },
  lab: { type: 'text', meaning: 'The tracked lab Epoch credits the model to.' },
  released: { type: 'date', meaning: 'The release date, as Epoch records it.' },
  price_key: {
    type: 'text',
    nullable: true,
    meaning:
      'The entity_key of the standard-tier price row the lab sells the model under. Null when there is none. A delisted row keeps its key: its last price is in changes, not prices_latest.',
  },
  price_match: {
    type: 'text',
    nullable: true,
    meaning:
      'How the row was matched: name, undated, alias or curated. Null without a price_key.\n\nname means a price row spells this model, or this snapshot of it. undated means a dated snapshot read from the lab’s undated row, as the newest snapshot on the index.\n\nalias means no row carries its version, and it is the newest release of a line the lab sells under an unversioned name. curated means a hand-kept entry.',
  },
  price_gap: {
    type: 'text',
    nullable: true,
    meaning:
      'Why there is no price_key. Null with one.\n\nno_price_list means we read no price from this lab. unpriced means the lab lists the model with no standard-tier price. preview means a preview or beta the lab has no row for.\n\nearlier_release means the only row its name reaches is undated or unversioned, and a later release on the index holds it. no_api means Epoch lists it as unreleased, or hosted with no API.\n\nopen_weights means open weights the lab doesn’t sell under this name. unlisted means an API model with no row in the price list we read.',
  },
  source_url: {
    type: 'text',
    provenance: true,
    meaning: 'The URL Epoch’s file was read from.',
  },
  fetched_at: { type: 'timestamp', provenance: true, meaning: 'When that file was read, in UTC.' },
}

async function capabilityPriceRows(db: PipelineDb): Promise<Row[]> {
  const [{ models, source }, catalog] = await Promise.all([readEciFile(db), skuCatalog(db)])
  if (!source) return []
  return capabilityRead(models, catalog)
    .rows.map((r) => ({
      model: r.model,
      lab: r.lab,
      released: r.released,
      price_key: r.price_key,
      price_match: r.price_match,
      price_gap: r.price_gap,
      source_url: source.source_url,
      fetched_at: source.fetched_at,
    }))
    .sort((a, b) => (a.model < b.model ? -1 : a.model > b.model ? 1 : 0))
}

const CAPABILITY_PRICES_REFUSAL =
  'capability_prices is computed from the newest copy of Epoch’s file and today’s price rows, and a past join isn’t kept. Each stored copy of the file is in recipe_observations, and each price row’s history is in changes.'

/** Built in memory on each read: a few hundred rows. */
const capabilityPricesView: ExportTable = {
  name: 'capability_prices',
  description:
    'The price row each model on Epoch AI’s Capabilities Index is sold under, or why it has none. One row per tracked lab’s model in the newest copy of Epoch’s file. Join price_key to entity_key in prices_latest, and model to key in recipe_observations (recipe_id epoch-eci) for the score.\n\nA row is matched within its lab by name and never across two version numbers. A dated snapshot takes the price row dated for it. The lab’s undated or unversioned row goes only to the newest release on the index, and a preview never takes the released model’s row.',
  columns: Object.keys(CAPABILITY_PRICES_DOCS),
  docs: CAPABILITY_PRICES_DOCS,
  async page(db, after, limit) {
    const rows = await capabilityPriceRows(db)
    const from = after === null ? 0 : rows.findIndex((r) => r.model === after.model) + 1
    return rows.slice(from, from + limit)
  },
  count: async (db) => (await capabilityPriceRows(db)).length,
  at: () => Promise.reject(new PointInTimeError(CAPABILITY_PRICES_REFUSAL)),
  asOfRefusal: CAPABILITY_PRICES_REFUSAL,
  pointInTime: 'refused',
}

export const CAPABILITY_TABLES = {
  capability_prices: capabilityPricesView,
} satisfies Record<string, ExportTable>
