import type { FetchSource } from '#layers/core/server/utils/pipeline-fetch'
import { fixtureText } from '#layers/core/test/pipeline/fixtures'
import { missing, ok } from '#layers/core/test/pipeline/harness'

// EDGAR as the filed-facts run sees it for Microsoft and Amazon: the two
// submissions feeds, their companyfacts, and one 10-Q instance each.

export const MSFT = '0000789019'
export const AMZN = '0001018724'
export const MSFT_Q = '0001193125-26-436133'
export const AMZN_Q = '0001018724-26-000040'

export const FILED_FACTS_YAML = `cik_whitelist:
  MSFT: "${MSFT}"
  AMZN: "${AMZN}"

filed_fact_sources:
  filed-facts-msft:
    ticker: MSFT
    url: https://data.sec.gov/api/xbrl/companyfacts/CIK${MSFT}.json
    instances: true
    rights: ours
  filed-facts-amzn:
    ticker: AMZN
    url: https://data.sec.gov/api/xbrl/companyfacts/CIK${AMZN}.json
    instances: true
    rights: ours
`

type Row = [form: string, accession: string, filed: string, primaryDocument: string]

export const submissions = (cik: string, rows: Row[]) =>
  JSON.stringify({
    cik,
    filings: {
      recent: {
        form: rows.map((r) => r[0]),
        accessionNumber: rows.map((r) => r[1]),
        filingDate: rows.map((r) => r[2]),
        primaryDocument: rows.map((r) => r[3]),
      },
    },
  })

/** The documents by URL, a fetcher that logs each read, and a raw store it reads back from. */
export function filedFactsWorld(
  msftRows: Row[] = [
    ['10-Q', MSFT_Q, '2026-10-28', 'msft-20260930.htm'],
    ['8-K', '0001193125-26-000001', '2026-10-28', 'x.htm'],
  ],
) {
  const docs: Record<string, FetchOutcome> = {
    [`https://data.sec.gov/submissions/CIK${MSFT}.json`]: ok(submissions(MSFT, msftRows)),
    [`https://data.sec.gov/submissions/CIK${AMZN}.json`]: ok(
      submissions(AMZN, [['10-Q', AMZN_Q, '2026-10-30', 'amzn-20260930.htm']]),
    ),
    [`https://data.sec.gov/api/xbrl/companyfacts/CIK${MSFT}.json`]: ok(
      fixtureText('fixtures/filed-facts/companyfacts-msft.json'),
    ),
    [`https://data.sec.gov/api/xbrl/companyfacts/CIK${AMZN}.json`]: ok(
      fixtureText('fixtures/filed-facts/companyfacts-amzn.json'),
    ),
    'https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/msft-20260930_htm.xml': ok(
      fixtureText('fixtures/filed-facts/msft-20260930.xml'),
    ),
    'https://www.sec.gov/Archives/edgar/data/1018724/000101872426000040/amzn-20260930_htm.xml': ok(
      fixtureText('fixtures/filed-facts/amzn-20260930.xml'),
    ),
  }
  const fetched: string[] = []
  const stored: string[] = []
  const fetcher = async (s: FetchSource) => {
    fetched.push(s.url)
    return docs[s.url] ?? missing
  }
  const bodies = new Map<string, string>()
  const raw = {
    put: async (key: string, body: string) => {
      stored.push(key)
      bodies.set(key, body)
    },
  }
  const readRaw = async (key: string) => bodies.get(key) ?? null
  return { docs, fetched, stored, bodies, fetcher, raw, readRaw }
}
