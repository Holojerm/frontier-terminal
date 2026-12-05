// The read side every recipe view shares: a recipe's stored observations, the newest of them, and
// the citation each figure carries back to the URL and fetch it came from.

import { inArray } from 'drizzle-orm'

import * as tables from '#server/db/schema'

export type RecipeRow = typeof tables.recipeObservations.$inferSelect

/** Every stored observation of these recipes. */
export async function recipeRows(db: PipelineDb, ids: readonly string[]): Promise<RecipeRow[]> {
  if (ids.length === 0) return []
  return db
    .select()
    .from(tables.recipeObservations)
    .where(inArray(tables.recipeObservations.recipe_id, [...ids]))
}

export const recipePayload = (r: RecipeRow): Record<string, unknown> =>
  JSON.parse(r.payload) as Record<string, unknown>

export function newestRecipeRow(rows: readonly RecipeRow[]): RecipeRow | null {
  return rows.reduce<RecipeRow | null>((a, b) => (!a || b.fetched_at > a.fetched_at ? b : a), null)
}

export function recipeCite(recipe_id: string, label: string, r: RecipeRow): RecipeCitation {
  return { recipe_id, label, source_url: r.source_url, fetched_at: r.fetched_at }
}

export const recipeAsOf = (rows: readonly RecipeRow[]): string | null =>
  newestRecipeRow(rows)?.fetched_at ?? null
