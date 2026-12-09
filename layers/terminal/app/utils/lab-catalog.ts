// The order of a lab's SKUs on its page and sheet. /prices sorts by name, which put Mistral's
// embedding models above Large 4; a reader of one lab wants its chat models first, dearest
// first, then the rows priced on input alone (embeddings, OCR), then the delisted.

type CatalogRow = Pick<PriceRowView, 'input_per_mtok' | 'output_per_mtok' | 'removed'>

const rank = (r: CatalogRow) => (r.removed ? 2 : r.output_per_mtok !== null ? 0 : 1)

export function labCatalogOrder<T extends CatalogRow>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.output_per_mtok ?? -1) - (a.output_per_mtok ?? -1) ||
      (b.input_per_mtok ?? -1) - (a.input_per_mtok ?? -1),
  )
}
