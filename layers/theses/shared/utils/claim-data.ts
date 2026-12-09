// The dataset pages a claim measures, so a reader can go from the claim to the rows behind
// it. Read off the claim's signal: the spec says what it counts, so a new claim on a known
// signal links with no extra wiring. Labels are the menu's (site-nav.ts); a claim about a lab
// also links the tab of its lab page that holds the same figures.

import { isLab, labPath, LAB_DISPLAY } from '../../../core/shared/utils/lab-names'
import type { SignalSpec } from './thesis-types'

export interface ClaimDataLink {
  label: string
  to: string
}

const DEMAND = { label: 'Demand', to: '/rankings' }
const PRICES = { label: 'API prices', to: '/prices' }
const GPU = { label: 'GPU prices', to: '/compute' }
const HIRING = { label: 'Hiring', to: '/hiring' }
const REVENUE = { label: 'Revenue', to: '/revenue' }

type LabTab = 'revenue' | 'demand' | 'prices' | 'hiring' | 'operations'

/** The pages behind a recipe signal, by the recipe it reads. */
function recipePages(recipe: string): [ClaimDataLink[], LabTab | null] {
  if (recipe === 'ramp-ai-index') return [[{ ...DEMAND, to: '/rankings#enterprise' }], 'demand']
  if (recipe.startsWith('npm-')) return [[{ ...DEMAND, to: '/rankings#developers' }], 'demand']
  if (recipe === 'epoch-data-centers') return [[{ label: 'Power', to: '/power' }], null]
  return [[], null]
}

function pagesOf(spec: SignalSpec, company: string): [ClaimDataLink[], LabTab | null] {
  if (spec.kind === 'judged') {
    switch (spec.review) {
      case 'flagship-price-cuts':
        return [[PRICES, { label: 'Releases', to: '/releases' }], 'prices']
      case 'incidents-and-disclosures':
        return [
          [
            { label: 'Incidents', to: '/incidents' },
            { label: 'Safety disclosures', to: '/disclosures' },
          ],
          'operations',
        ]
      case 'recipe-items':
        return recipePages(spec.recipe)
    }
  }
  switch (spec.signal) {
    case 'openrouter-spend-premium':
    case 'openrouter-lab-token-share':
    case 'openrouter-labs-combined-share':
      return [[DEMAND], 'demand']
    case 'open-roles-in-departments':
      return [[{ ...HIRING, to: isLab(company) ? `/hiring#${company}` : '/hiring' }], 'hiring']
    case 'cluster-roles-across-labs':
      return [[HIRING], null]
    case 'flagship-blended-price':
      return [[PRICES], 'prices']
    case 'flagship-price-to-gpu':
      return [[PRICES, GPU], null]
    case 'gpu-spot-to-on-demand':
      return [[GPU], null]
    case 'capex-guidance-shortfalls':
      return [
        [
          { label: 'Hyperscalers', to: '/exposure' },
          { label: 'Press vs filings', to: '/ground-truth#call-guidance' },
        ],
        null,
      ]
    case 'probe-peak-to-offpeak':
      return [[{ label: 'Incidents', to: '/incidents#probes' }], null]
    case 'sec-revenue-yoy-growth':
      return [[REVENUE], 'revenue']
    case 'recipe-yoy-growth':
    case 'recipe-trailing-sum':
    case 'npm-normalized-trailing-sum':
    case 'recipe-sum-of-keys':
    case 'recipe-key-ratio':
    case 'recipe-snapshot-total':
      return recipePages(spec.recipe)
  }
}

/** The dataset pages a claim reads, then its lab page's tab: [] for a signal no page shows. */
export function claimDataLinks(spec: SignalSpec, company: string): ClaimDataLink[] {
  const [pages, tab] = pagesOf(spec, company)
  const lab =
    tab && isLab(company)
      ? [{ label: LAB_DISPLAY[company], to: `${labPath(company)}?tab=${tab}` }]
      : []
  return [...pages, ...lab]
}
