// The models layer's tables in the data dictionary: what each export cannot say about itself.
// Part of DICTIONARY_ENTRIES (server/registries/dictionary.ts).

const { survey: SURVEY, byProvider, entityId: ID } = DICTIONARY_COMMON

export const MODELS_DICTIONARY: Readonly<Record<string, DictionaryEntry>> = {
  capability_prices: {
    grain: 'One row per tracked lab’s model on Epoch AI’s Capabilities Index.',
    cadence: 'Rebuilt from recipe_observations and the price rows on each request.',
    event: 'released',
    knowledge: 'fetched_at',
    start: 'Every tracked lab’s model in the newest copy of Epoch’s file, back to 2023.',
    // price_key joins prices_latest.entity_key; `joins` lists only joins to the registry.
    joins: [{ column: 'lab', to: ID }],
    feeds: ['recipes', { axes: ['pricing-catalog'] }],
  },
  disclosures: {
    grain: 'One row per entry on a lab’s misalignment-disclosure index.',
    cadence: SURVEY,
    event: 'listed_on',
    knowledge: 'first_seen_at',
    start: 'Every entry the index lists, back to its first.',
    joins: [byProvider],
    feeds: [{ axes: ['disclosures'] }],
  },
  disclosure_timelines: {
    grain: 'One row per disclosure report page.',
    cadence: SURVEY,
    event: 'disclosed_on',
    knowledge: 'first_seen_at',
    start: 'Every report the index links to.',
    joins: [byProvider],
    feeds: [{ axes: ['disclosures'] }],
  },
}
