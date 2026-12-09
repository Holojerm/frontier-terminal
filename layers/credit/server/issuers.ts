// The companies whose debt the credit reader tracks, with the CIKs SEC's
// company_tickers_exchange.json gives (read 2026-11-29; they match SUPPLIER_FILERS and
// cik_whitelist where those list the same company). SpaceX and Anthropic were added
// 2026-12-09, each CIK read off EDGAR's display name for it (SPACE EXPLORATION
// TECHNOLOGIES CORP, Anthropic, PBC). `filings` says where their new-issue
// pricing is filed: registered deals file a pricing term sheet (Form FWP); notes sold to
// institutions under Rule 144A file only an 8-K (6-K for a foreign filer) pricing release.
// The owner's rule: any company that matters to the AI build.

export interface CreditIssuer {
  ticker: string
  /** Ten digits, zero-padded, as EDGAR's full-text search takes it. */
  cik: string
  name: string
  /** Why it is here, in a few words. */
  role: string
  filings: 'term-sheet' | 'pricing-release'
}

const issuer = (
  ticker: string,
  cik: number,
  name: string,
  role: string,
  filings: CreditIssuer['filings'],
): CreditIssuer => ({ ticker, cik: String(cik).padStart(10, '0'), name, role, filings })

export const CREDIT_ISSUERS: readonly CreditIssuer[] = [
  issuer('ORCL', 1341439, 'Oracle', 'OpenAI’s data-center lessee', 'term-sheet'),
  issuer('META', 1326801, 'Meta', 'hyperscaler, campus guarantor', 'term-sheet'),
  issuer('MSFT', 789019, 'Microsoft', 'hyperscaler, OpenAI’s backer', 'term-sheet'),
  issuer('GOOGL', 1652044, 'Alphabet', 'hyperscaler, Anthropic’s backer', 'term-sheet'),
  issuer('AMZN', 1018724, 'Amazon', 'hyperscaler, Anthropic’s backer', 'term-sheet'),
  // Its first notes (June 2026) were sold under Rule 144A and priced in an 8-K.
  issuer('SPCX', 1181412, 'SpaceX', 'xAI’s parent, GPU lessee', 'pricing-release'),
  // No debt priced yet; listed 2026-11, it has no shelf, so first notes would be 144A.
  issuer('ANT', 2130357, 'Anthropic', 'listed lab', 'pricing-release'),
  issuer('NVDA', 1045810, 'NVIDIA', 'chips, lease guarantor', 'term-sheet'),
  issuer('AVGO', 1730168, 'Broadcom', 'chips', 'term-sheet'),
  issuer('AMD', 2488, 'AMD', 'chips', 'term-sheet'),
  issuer('OWL', 1823945, 'Blue Owl', 'campus financier', 'term-sheet'),
  issuer('DLR', 1297996, 'Digital Realty', 'data-center landlord', 'term-sheet'),
  issuer('EQIX', 1101239, 'Equinix', 'data-center landlord', 'term-sheet'),
  issuer('CRWV', 1769628, 'CoreWeave', 'neocloud', 'pricing-release'),
  issuer('NBIS', 1513845, 'Nebius', 'neocloud', 'pricing-release'),
  issuer('IREN', 1878848, 'IREN', 'neocloud', 'pricing-release'),
  issuer('APLD', 1144879, 'Applied Digital', 'campus builder', 'pricing-release'),
  issuer('CORZ', 1839341, 'Core Scientific', 'campus builder', 'pricing-release'),
  issuer('CIFR', 1819989, 'Cipher Digital', 'campus builder', 'pricing-release'),
  issuer('WULF', 1083301, 'TeraWulf', 'campus builder', 'pricing-release'),
  issuer('GLXY', 1859392, 'Galaxy Digital', 'campus builder', 'pricing-release'),
  issuer('HUT', 1964789, 'Hut 8', 'campus builder', 'pricing-release'),
]

/** CIK without leading zeros (as EDGAR's archive paths and the tables carry it) → issuer. */
export const ISSUER_BY_CIK: ReadonlyMap<string, CreditIssuer> = new Map(
  CREDIT_ISSUERS.map((i) => [String(Number(i.cik)), i]),
)

/**
 * The private companies on the platform that file Form D under their own name, each CIK read
 * off EDGAR's company search (`found`), never typed from memory. The others file none: OpenAI,
 * Together AI, Verda, Mistral, DeepSeek and Moonshot AI have no Form D filer of their own (the
 * funds and SPVs that carry their names are investors, not the company), and Anthropic, xAI
 * (through SpaceX) and Cerebras are listed.
 */
export interface PrivateFiler {
  /** The entity_id the identifiers table and every other tool use. */
  entity_id: string
  name: string
  /** Ten digits, zero-padded. */
  cik: string
  /** Where the CIK was read, with the name EDGAR gives it. */
  found: string
}

export const PRIVATE_FILERS: readonly PrivateFiler[] = [
  {
    entity_id: 'crusoe',
    name: 'Crusoe',
    cik: '0001924674',
    found: 'https://efts.sec.gov/LATEST/search-index?keysTyped=crusoe (Crusoe Inc.)',
  },
  {
    entity_id: 'lambda',
    name: 'Lambda',
    cik: '0001954966',
    found: 'https://efts.sec.gov/LATEST/search-index?keysTyped=lambda (Lambda, Inc./DE)',
  },
]
