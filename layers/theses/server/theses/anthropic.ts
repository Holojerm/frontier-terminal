// Thesis 1, transcribed from docs/theses/anthropic.md (the journal of record).
// Changing a threshold here is a thesis revision: update the page's Revisions
// table in the same commit.

import type { ThesisDef } from '../../shared/utils/thesis-types'

export const ANTHROPIC_THESIS: ThesisDef = {
  id: 'anthropic',
  company: 'anthropic',
  stance: 'bullish',
  statement:
    'Anthropic becomes the premium lab for developers and enterprises, and earns it in price, demand and hiring.',
  comparison_set: ['openai', 'google', 'xai', 'meta', 'mistral', 'deepseek', 'alibaba', 'moonshot'],
  horizon:
    "Until Anthropic's first annual report (10-K) as a listed company, or 2027-12-31 if none",
  position: 'none',
  opened: '2026-10-08',
  doc_path: 'docs/theses/anthropic.md',
  claims: [
    {
      id: 'anthropic-spend-premium',
      n: 1,
      text: 'Anthropic earns more per token than its rivals',
      signal_label:
        'OpenRouter spend share ÷ token share, among the tracked labs whose models carry a published price',
      kill_condition: "Below 1.3×, or below OpenAI's ratio, for 4 straight weeks",
      spec: {
        kind: 'measured',
        signal: 'openrouter-spend-premium',
        rule: { rule: 'sustained-floor', floor: 1.3, comparator: 'openai', weeks: 4 },
      },
    },
    {
      id: 'anthropic-demand-growth',
      n: 2,
      text: 'Developer demand is growing, not only price',
      signal_label:
        "Anthropic's OpenRouter tokens, trailing 7 days (a volume on one aggregator, not a share)",
      kill_condition: 'More than 20% below its trailing 13-week average',
      // A volume since 2026-12-19, after the share broke on a rival's surge:
      // see docs/theses/anthropic.md › Revisions.
      spec: {
        kind: 'measured',
        signal: 'openrouter-lab-tokens',
        rule: {
          rule: 'below-trailing-average',
          margin: 0.2,
          relative: true,
          weeks: 13,
          min_weeks: 4,
        },
      },
    },
    {
      id: 'anthropic-rival-price-war',
      n: 3,
      text: 'Rivals do not force a price war on the premium tier',
      signal_label:
        'Each rival flagship price cut, rated a generational step-down or a competitive cut',
      kill_condition:
        'Two competitive cuts of 30% or more on rival flagships within 90 days, and Anthropic matches one',
      spec: {
        kind: 'judged',
        review: 'flagship-price-cuts',
        judged_from: '2026-10-09',
        rule: { rule: 'competitive-cuts', min_cut: 0.3, count: 2, days: 90 },
        rubric:
          'competitive: the cut lands on the model the vendor still recommends as its flagship, and nothing in the records shows a newer model from that vendor replacing it, so it is a price move against rivals. ' +
          'generational: the records show a newer model from the same vendor arriving with or before the cut, so the old model is being stepped down. ' +
          'When the records cannot tell the two apart, rate generational: a price war needs evidence.',
      },
    },
    {
      id: 'anthropic-hiring-scale',
      n: 4,
      text: 'Hiring scales where revenue and compute come from',
      signal_label: 'Open roles in Sales, Applied AI, Infrastructure and Compute',
      kill_condition: 'Those roles fall 25% or more from their 90-day high',
      spec: {
        kind: 'measured',
        signal: 'open-roles-in-departments',
        departments: ['Sales', 'Applied AI', 'Software Engineering - Infrastructure', 'Compute'],
        rule: { rule: 'drawdown-from-high', drop: 0.25, days: 90, min_days: 30 },
      },
    },
    {
      id: 'anthropic-safety-asset',
      n: 5,
      text: 'Safety is an asset, not a liability',
      signal_label:
        "Anthropic incidents and misalignment disclosures, rated against a severity rubric, beside rivals'",
      kill_condition:
        'The judge rates an event material and Jeremy confirms: a multi-hour flagship API outage, or a disclosure Anthropic calls high severity',
      spec: {
        kind: 'judged',
        review: 'incidents-and-disclosures',
        judged_from: '2026-10-09',
        // Anthropic's status feed (Atom; robots.txt bars the JSON API) publishes
        // no impact since 2026-11-04, so its incidents qualify on duration alone
        // and the rubric carries materiality. Rivals' feeds still state one and
        // are filtered by it.
        rule: {
          rule: 'confirmed-material',
          impacts: ['major', 'critical', 'high'],
          min_hours: 2,
          impact_unpublished: 'duration-alone',
        },
        rubric:
          'material: the incident title or components show it hit the vendor API or a flagship model, not only a consumer app, connector, console, dashboard or billing; or the disclosure record itself labels the event high severity. ' +
          'not-material: everything else, and any incident whose record cannot show what it hit. ' +
          'The Worker has already checked the duration (two hours or more) and, where the feed publishes one, the impact (major, critical or high). An impact of null means the feed publishes none: never infer a severity from the wording.',
        confirmations: [],
      },
    },
    // Claims 6–8: their history already existed when the kill conditions were
    // written (the journal says so).
    {
      id: 'anthropic-enterprise-lead',
      n: 6,
      text: 'Businesses pay for Anthropic at least as often as OpenAI',
      signal_label:
        'Ramp AI Index: share of US businesses on Ramp paying Anthropic ÷ paying OpenAI, monthly',
      kill_condition: 'Below 1.0× for 3 straight months',
      spec: {
        kind: 'measured',
        signal: 'recipe-key-ratio',
        recipe: 'ramp-ai-index',
        key: 'anthropic',
        over_key: 'openai',
        format: 'ratio',
        rule: { rule: 'below-floor-periods', floor: 1, periods: 3 },
      },
    },
    {
      id: 'anthropic-sdk-downloads',
      n: 7,
      text: "Developers keep building on Anthropic's API",
      signal_label:
        'npm downloads of @anthropic-ai/sdk, trailing 28 days, divided by the median of five non-AI npm packages, as an index (90-day high = 100)',
      kill_condition: '30% or more below its 90-day high for 4 straight weeks',
      // Divided: see docs/theses/anthropic.md › Revisions.
      spec: {
        kind: 'measured',
        signal: 'npm-normalized-trailing-sum',
        recipe: 'npm-anthropic-sdk',
        days: 28,
        format: 'index',
        rule: { rule: 'sustained-drawdown', drop: 0.3, days: 90, weeks: 4 },
      },
    },
    {
      id: 'anthropic-enterprise-growth',
      n: 8,
      text: 'Business adoption of Anthropic keeps growing',
      signal_label:
        'Ramp AI Index: share of US businesses on Ramp paying Anthropic, against the same month a year earlier',
      kill_condition: 'Growth below 25% for 2 straight months',
      spec: {
        kind: 'measured',
        signal: 'recipe-yoy-growth',
        recipe: 'ramp-ai-index',
        key: 'anthropic',
        compare_recipes: [],
        format: 'percent',
        level: { unit: 'percent', of: 'Ramp businesses' },
        rule: { rule: 'below-floor-periods', floor: 0.25, periods: 2 },
      },
    },
    // Claim 9: the revenue claim, written with the S-1's periods already in view.
    {
      id: 'anthropic-revenue-growth',
      n: 9,
      text: 'Revenue at least doubles year over year',
      signal_label:
        'Quarterly revenue Anthropic reports to the SEC (as filed, or derived from year-to-date figures), against the same quarter a year earlier',
      kill_condition: 'Growth below 100% in 2 straight reported periods',
      spec: {
        kind: 'measured',
        signal: 'sec-revenue-yoy-growth',
        rule: { rule: 'below-floor-periods', floor: 1, periods: 2 },
      },
    },
  ],
}
