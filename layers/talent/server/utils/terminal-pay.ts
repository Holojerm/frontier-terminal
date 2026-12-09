// The read side of the posted-pay recipes (recipes/pay-bands.ts): the newest
// reading of each lab's posted US salary bands per department cell, against
// the reading a week or more before (payComparisonDate). Every figure keeps the URL it
// was read from and when; a recipe with no stored rows yet yields no board, never a guess.

import { PROVIDER_ORDER } from '#layers/core/server/utils/terminal-sources'
import { payComparisonDate } from '../../shared/utils/pay'
import { PAY_RECIPES } from '../recipes/pay-bands'

/** Every recipe the pay view reads, for the cache key. */
export const PAY_RECIPE_IDS = PAY_RECIPES.map((r) => r.id)

const isLab = (c: CompanyId): c is LabId => (PROVIDER_ORDER as readonly string[]).includes(c)

export const PAY_CAVEAT =
  'The median midpoint of each posted US annual salary band. Bands are posted ranges, not offers, and leave out equity, which is the larger part of pay at these labs. We map departments by hand for each board and leave out sales (Anthropic posts on-target earnings, OpenAI base pay). So compare each cell with itself over time instead of comparing labs. xAI and Mistral post no usable pay.'

const PAY_LABELS: Record<string, string> = {
  all: 'All roles',
  research: 'Research',
  swe: 'Software engineering',
}

export async function queryPay(db: PipelineDb): Promise<PayData> {
  const rows = await recipeRows(
    db,
    PAY_RECIPES.map((r) => r.id),
  )
  const boards = PAY_RECIPES.flatMap((recipe) => {
    if (!isLab(recipe.company)) return []
    const rs = rows.filter((r) => r.recipe_id === recipe.id && r.value !== null)
    const dates = [...new Set(rs.map((r) => r.date))].sort()
    const date = dates.at(-1)
    if (!date) return []
    const previous = payComparisonDate(dates, date)
    const now = rs.filter((r) => r.date === date)
    const cells: PayCell[] = now.map((r) => {
      const p = recipePayload(r) as {
        n: number
        p25: number
        p75: number
        departments: string[] | null
      }
      const prev = previous ? rs.find((x) => x.date === previous && x.key === r.key) : undefined
      return {
        key: r.key,
        label: PAY_LABELS[r.key] ?? r.key,
        median: r.value!,
        p25: p.p25,
        p75: p.p75,
        n: p.n,
        departments: p.departments,
        previous: prev ? { date: prev.date, median: prev.value! } : null,
      }
    })
    const roles = (recipePayload(now[0]!) as { roles_on_board?: number }).roles_on_board ?? 0
    return [
      {
        recipe_id: recipe.id,
        lab: recipe.company,
        date,
        roles_on_board: roles,
        cells: cells.sort(
          (a, b) => Object.keys(PAY_LABELS).indexOf(a.key) - Object.keys(PAY_LABELS).indexOf(b.key),
        ),
        source: recipeCite(
          recipe.id,
          `${companyName(recipe.company)} job board`,
          newestRecipeRow(now)!,
        ),
      },
    ]
  })
  return { as_of: recipeAsOf(rows), boards, caveat: PAY_CAVEAT }
}
