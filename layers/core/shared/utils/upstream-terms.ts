// The datasets we pass on under their publisher's own terms, as /license lists them. Each
// entry names the sources.yaml ids it covers (an id ending in '-' is a prefix), and
// layers/core/test/upstream-terms.test.ts fails when one no longer exists or when a source
// that states a license of its own is missing here.

export interface UpstreamTerms {
  name: string
  url: string
  /** The terms in a few words, as the publisher states them. */
  terms: string
  ids: readonly string[]
}

export const UPSTREAM_TERMS: readonly UpstreamTerms[] = [
  {
    name: 'OpenRouter usage rankings',
    url: 'https://openrouter.ai/docs/cookbook/administration/data-api',
    terms: 'CC BY 4.0. Cite “Source: OpenRouter (openrouter.ai/rankings)” with the date.',
    ids: ['openrouter-rankings-daily'],
  },
  {
    name: 'Epoch AI (data centers, chip owners, capability index)',
    url: 'https://epoch.ai/data',
    terms: 'CC BY 4.0. Credit Epoch AI.',
    ids: ['epoch-'],
  },
  {
    name: 'MLPerf Inference results',
    url: 'https://github.com/mlcommons/policies',
    terms:
      'Apache License 2.0. Every use carries MLCommons’ footnote, including “Result not verified by MLCommons Association”.',
    ids: ['mlperf-'],
  },
  {
    name: 'PyPI downloads (pypistats, ClickPy)',
    url: 'https://docs.pypi.org/api/bigquery/',
    terms: 'The PSF’s download table is CC BY 4.0. ClickPy states no terms for its copy.',
    ids: ['pypi-'],
  },
  {
    name: 'npm downloads',
    url: 'https://docs.npmjs.com/policies/open-source-terms',
    terms: 'npm’s terms allow copying registry data through its public APIs. No data license.',
    ids: ['npm-'],
  },
  {
    name: 'GDELT Project',
    url: 'https://www.gdeltproject.org/about.html',
    terms: 'Unrestricted use. Cite the GDELT Project and link gdeltproject.org.',
    ids: ['gdelt-gkg'],
  },
  {
    name: 'GLEIF legal entity identifiers',
    url: 'https://www.gleif.org/en/meta/lei-data-terms-of-use',
    terms: 'CC0 1.0.',
    ids: ['gleif-lei'],
  },
  {
    name: 'OpenFIGI identifiers',
    url: 'https://www.openfigi.com/docs/terms-of-service',
    terms: 'Free for any use, commercial or not.',
    ids: ['openfigi-mapping'],
  },
  {
    name: 'Taiwan Stock Exchange monthly revenue',
    url: 'https://data.gov.tw/license',
    terms: 'Open Government Data License, version 1.0.',
    ids: ['twse-monthly-revenue'],
  },
  {
    name: 'Korea Customs Service chip exports',
    url: 'https://www.kogl.or.kr/info/licenseType1.do',
    terms: 'KOGL Type 1. Credit the source.',
    ids: ['kcs-chip-exports'],
  },
  {
    name: 'UN Comtrade',
    url: 'https://comtradeplus.un.org/en/license-agreement',
    terms: 'UN Comtrade’s terms. Our license covers only our compilation of its rows.',
    ids: ['un-comtrade-hs8542'],
  },
]

/** Whether an entry's ids cover a sources.yaml id. */
export const coversSource = (entry: Pick<UpstreamTerms, 'ids'>, id: string): boolean =>
  entry.ids.some((i) => (i.endsWith('-') ? id.startsWith(i) : id === i))
