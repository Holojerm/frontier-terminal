// What Microsoft and Amazon file about OpenAI and Anthropic, from the investee
// recipes (recipes/investee-facts.ts) into /api/parents. A recipe with no stored
// rows yields no entry, never a guess.

import { PROVIDER_ORDER } from '#layers/core/server/utils/terminal-sources'
import { INVESTEE_RECIPES } from '../recipes/investee-facts'

/** The recipes the parents' view reads, for the cache key. */
export const PARENT_RECIPE_IDS: readonly string[] = INVESTEE_RECIPES.map((r) => r.id)

const isLab = (c: CompanyId): c is LabId => (PROVIDER_ORDER as readonly string[]).includes(c)

export const PARENTS_CAVEAT =
  'The parent’s own figures from its newest 10-Q or 10-K. None of them are the lab’s. Microsoft accounts for OpenAI at hypothetical liquidation value and books dilution gains in the same line, so dividing by the stake doesn’t give OpenAI’s result. Amazon’s marks follow observable prices, and 12% is a cap instead of a stake, so none of this is Anthropic’s valuation.'

const CONCEPT_LABELS: Record<string, string> = {
  NonoperatingIncomeExpense: 'Gain or loss recognized (other income)',
  EquityMethodInvestmentOwnershipPercentage: 'Stake',
  RevenueFromContractWithCustomerExcludingAssessedTax: 'Revenue from the lab',
  AccountsReceivableNet: 'Receivables from the lab',
  EquityMethodInvestmentsTotalFundingCommitments: 'Funding committed',
  EquityMethodInvestmentsFunded: 'Funding paid in',
  RevenueRemainingPerformanceObligationAmountPeriodIncreaseDecrease:
    'Remaining performance obligation added',
  RevenueRemainingPerformanceObligationExpectedTimingOfSatisfactionPeriod1:
    'Period that obligation is expected to be satisfied over',
  LineOfCreditFacilityMaximumBorrowingCapacity: 'Credit facility to the lab, maximum',
  LineOfCreditFacilityCurrentBorrowingCapacity: 'Credit facility to the lab, available now',
  LineOfCreditFacilityExpirationPeriod: 'Credit facility term',
  EquitySecuritiesWithoutReadilyDeterminableFairValueUpwardPriceAdjustmentAnnualAmount:
    'Upward adjustments to the investment',
  InvestmentOwnedBalanceShares: 'Preferred shares held',
}

const PARENT_OF: Record<string, { parent: string; member: string }> = {
  'sec-msft-openai': { parent: 'Microsoft', member: 'msft:OpenAIGlobalLlcMember' },
  'sec-amzn-anthropic': { parent: 'Amazon', member: 'amzn:AnthropicMember' },
}

function unitOf(p: { unit?: string | null; text?: string }, concept: string): ParentFact['unit'] {
  if (p.text !== undefined) return 'text'
  const u = (p.unit ?? '').toLowerCase()
  if (u.includes('usd')) return 'usd'
  if (u.includes('pure') || /Percentage$/.test(concept)) return 'pure'
  return 'shares'
}

export async function queryParents(db: PipelineDb): Promise<ParentsData> {
  const rows = await recipeRows(
    db,
    INVESTEE_RECIPES.map((r) => r.id),
  )
  const parents = INVESTEE_RECIPES.flatMap((recipe) => {
    if (!isLab(recipe.company)) return []
    const rs = rows.filter((r) => r.recipe_id === recipe.id)
    const newest = newestRecipeRow(rs)
    if (!newest) return []
    // The newest filing's facts only: its own comparatives ride along.
    const filing = rs.filter((r) => r.source_url === newest.source_url)
    const facts: ParentFact[] = filing
      .map((r) => {
        const p = recipePayload(r) as {
          concept?: string
          unit?: string | null
          text?: string
          start?: string | null
        }
        const [concept = r.key, ...rest] = r.key.split('|')
        const span = rest.at(-1) ?? 'instant'
        const qualifier =
          rest.length > 1 ? ` (${rest.slice(0, -1).join(', ').replace(/=/g, ': ')})` : ''
        return {
          key: r.key,
          label: (CONCEPT_LABELS[concept] ?? humanizeConcept(concept)) + qualifier,
          date: r.date,
          span: span === 'instant' ? 'instant' : `${span.replace(/m$/, '')} months`,
          value: r.value,
          unit: unitOf(p, concept),
          text: p.text ?? null,
        }
      })
      .sort((a, b) =>
        a.date === b.date ? a.label.localeCompare(b.label) : a.date < b.date ? 1 : -1,
      )
    return [
      {
        recipe_id: recipe.id,
        lab: recipe.company,
        ...PARENT_OF[recipe.id]!,
        period: facts.reduce((m, f) => (f.date > m ? f.date : m), ''),
        facts,
        source: recipeCite(recipe.id, `${PARENT_OF[recipe.id]!.parent} XBRL instance`, newest),
      },
    ]
  })
  return { as_of: recipeAsOf(rows), parents, caveat: PARENTS_CAVEAT }
}
