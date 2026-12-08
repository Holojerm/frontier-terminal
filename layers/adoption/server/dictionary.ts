// The adoption layer's tables in the data dictionary: what each export cannot say about itself.
// Part of DICTIONARY_ENTRIES (server/registries/dictionary.ts).

const { entityId: ID } = DICTIONARY_COMMON

export const ADOPTION_DICTIONARY: Readonly<Record<string, DictionaryEntry>> = {
  download_series: {
    grain: 'One row per series and day.',
    cadence: 'Rebuilt from recipe_observations on each request.',
    event: 'date',
    knowledge: 'fetched_at',
    start:
      'npm normalized series from each package’s first release (Jan 1, 2022 at the earliest), npm shares from Mar 11, 2025, PyPI shares from Dec 10, 2024 (days before Apr 8, 2026, are read from ClickPy, later ones from pypistats).',
    joins: [{ column: 'company', to: ID }],
    feeds: ['recipes'],
  },
}
