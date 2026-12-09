// The public corrections log on /data#corrections. Add an entry in the same
// PR whenever a fix changes or restores a number the site already published:
// a wrong value, a feed that went stale, a label that misled. History is never
// rewritten; the entry says what readers saw and for how long.

export interface Correction {
  /** The day the fix shipped. */
  on: string
  area: string
  what: string
  fix: string
}

const PR = 'https://github.com/Holojerm/frontier-terminal/pull/'

export const CORRECTIONS: readonly Correction[] = [
  {
    on: '2026-11-18',
    area: 'Alerts',
    what: 'An alert on Nov 18, 2026, said Google’s docs no longer positioned gemini-4-hydrogen as its balanced-class pick. Google had only shortened the sentence we quote. Gemini 4 Hydrogen stayed the balanced model throughout. The alert now says so and is filed as info.',
    fix: `${PR}435`,
  },
  {
    on: '2026-11-04',
    area: 'Demand share',
    what: 'Two different token shares were printed side by side on /rankings without their denominators. One was the readout’s share of all OpenRouter tokens, the other the spend table’s share of the tracked labs’ tokens.',
    fix: `${PR}133`,
  },
  {
    on: '2026-11-04',
    area: 'Theses',
    what: 'The Anthropic thesis passed its horizon (Anthropic’s public S-1, filed Oct 26, 2026) without the journal recording it. The horizon is now recorded, extended, and the revenue claim it promised is open.',
    fix: `${PR}132`,
  },
  {
    on: '2026-11-03',
    area: 'Prices',
    what: 'Google’s pricing and model pages moved to AI Studio on Nov 2, 2026. Google prices were not refreshed from 12:05 PM ET that day until the fix. Values shown were the last ones read, not wrong ones.',
    fix: `${PR}117`,
  },
  {
    on: '2026-11-01',
    area: 'Prices',
    what: 'OpenAI redesigned its pricing page on Oct 23, 2026, and every poll failed until the fix. OpenAI prices were not refreshed for nine days.',
    fix: `${PR}84`,
  },
  {
    on: '2026-10-12',
    area: 'Prices',
    what: 'Anthropic’s balanced class showed claude-sonnet-5 after the 5.5 generation launched. It is claude-sonnet-5-5.',
    fix: `${PR}82`,
  },
  {
    on: '2026-10-08',
    area: 'Prices and disclosures',
    what: 'Claude Haiku 5.5’s “From” prices were not parsed, and OpenAI’s redesigned misalignment index (Oct 7, 2026) was not read, until the fix.',
    fix: `${PR}67`,
  },
]
