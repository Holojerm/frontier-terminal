// One model or SKU across sources. Vendors print the same model differently on
// different pages, and move pages: Google's pricing page printed `models/genie-4` (the
// Gemini API resource name) for a day before `genie-4`, and its old ai.google.dev page
// tiered a model `standard` where aistudio.google.com leaves it untiered. Every reading
// that asks "have we seen this model before" compares these, never raw slugs or keys.

/** A model slug as one id: the API resource prefix dropped, lower case. */
export function canonicalModelSlug(slug: string): string {
  return slug
    .trim()
    .replace(/^models\//i, '')
    .toLowerCase()
}

/** A SKU's tier as one id: untiered and `standard` are the same list price. */
export const canonicalSkuTier = (tier: string | null | undefined): string =>
  !tier || tier === 'standard' ? 'standard' : tier

/** `provider:slug`: the model whatever page or tier lists it. */
export const canonicalModelId = (provider: string, slug: string): string =>
  `${provider}:${canonicalModelSlug(slug)}`

/** `provider:slug:tier`: one SKU whatever page lists it. */
export const canonicalSkuId = (
  provider: string,
  slug: string,
  tier: string | null | undefined,
): string => `${canonicalModelId(provider, slug)}:${canonicalSkuTier(tier)}`
