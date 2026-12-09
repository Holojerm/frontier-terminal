// The credit MCP tools: new-issue spreads and printed ratings for the companies behind the
// AI build, on /api/credit's cache name, their off-balance-sheet obligations, on
// /api/credit/obligations', and every raise they filed, on /api/credit/raises'.

import { z } from 'zod'

export function registerCreditTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_credit',
    {
      title: 'New-issue debt: what the market charged the AI build’s companies to borrow',
      description:
        'Each deal a tracked company priced since 2018, read from its own SEC filing: a pricing term sheet (Form FWP) for registered notes (Oracle, Meta, Microsoft, Alphabet, Amazon, NVIDIA, Broadcom, AMD, Blue Owl, Digital Realty, Equinix), or an 8-K pricing release for notes sold to institutions under Rule 144A (SpaceX, CoreWeave, Nebius, IREN, Applied Digital, the miners turned campus builders; Anthropic, listed in November 2026, has priced none yet), or the 8-K a company files when notes close where no release was read. Convertibles, share sales, programs and loans are in get_capital_raises. ' +
        'Per deal: trade_date, the ratings printed on it (moodys, sp, fitch, outlooks) and their composite (the middle of three, the lower of two; grade), spread_5y and spread_10y (basis points over Treasuries at that tenor, from the deal’s own tranches), market_5y (the median 5-year spread that month of every issuer’s term sheets in the same rating bucket), and tranches with coupon, maturity, spread_bp and the quote it was read from. ' +
        'spread_basis stated is the spread the term sheet prints; derived is an 8-K note’s coupon less the Treasury par yield at its tenor, which assumes the note sold at par, so compare it with stated spreads with care. ' +
        'latest_priced is the newest deal with a spread at 5 or 10 years, which a company’s summary reads (a newer euro or floating-rate deal has none). change_5y and change_10y are the newest deal less the one before. market is the monthly median by rating bucket (aa, a, bbb, hy) and tenor, months with fewer than five deals left out. ' +
        'campus, on a campus builder’s secured notes, is the campus its release says the proceeds fund: issuer_entity, campus, quote, sites (Epoch AI’s names for it, as /api/datacenters lists them, empty where Epoch has none) and parties (the tenant and backstop the issuer’s lease 8-K names); null elsewhere. ' +
        'These are spreads on the day each deal priced, not where the bonds trade now, and no credit default swap levels are included. Not investment advice. ' +
        'Optional ticker keeps one company. ' +
        PROVENANCE,
      inputSchema: z.object({ ticker: z.string().min(1).max(8).optional() }),
      annotations: READ_ONLY,
    },
    async ({ ticker }) => {
      const data = await deps.serve(
        'credit',
        () => queryCredit(deps.db),
        () => creditStamp(deps.db),
      )
      if (!ticker) return json(data)
      const t = ticker.toUpperCase()
      return json({ ...data, issuers: data.issuers.filter((i) => i.ticker === t) })
    },
  )

  server.registerTool(
    'get_off_balance_obligations',
    {
      title: 'Off-balance-sheet obligations of the AI build’s companies',
      description:
        'What Oracle, the hyperscalers, the listed labs (SpaceX, Anthropic), the chip makers, the data-center landlords and the neoclouds have signed for but keep off their balance sheets, from their own 10-Qs, 10-Ks and 20-Fs since 2024. ' +
        'Per company, a series per kind: lease-not-commenced (leases signed that haven’t started), lease-for-others (leases signed to assign or sublease to others), guarantee (maximum exposure under guarantees), residual-value-guarantee, credit-backstop (backstops of others’ leases and power contracts, Alphabet’s booked as credit derivatives) and vie-exposure (the most it could lose in entities it doesn’t consolidate). ' +
        'latest is the newest date inside a filing’s period, with every figure the filing states for it: value in USD, the XBRL concept and dimensions as tagged (concept null for a figure stated only in words), and quote, the filing’s own words. history is every date with the largest figure stated for it, as first filed. after_period marks a date after the period the filing reports (a subsequent event). ' +
        'A date’s value is the largest figure the filing states, never a sum: filers tag a total beside its parts, and one obligation can sit in two kinds (a residual value guarantee is also part of the most Meta could lose in its ventures). ' +
        'A company with no series states none of these in its filings, listed in gaps. Not investment advice. ' +
        'Optional ticker keeps one company. ' +
        PROVENANCE,
      inputSchema: z.object({ ticker: z.string().min(1).max(8).optional() }),
      annotations: READ_ONLY,
    },
    async ({ ticker }) => {
      const data = await deps.serve(
        'credit-obligations',
        () => queryObligations(deps.db),
        () => obligationsStamp(deps.db),
      )
      if (!ticker) return json(data)
      const t = ticker.toUpperCase()
      return json({ ...data, issuers: data.issuers.filter((i) => i.ticker === t) })
    },
  )

  server.registerTool(
    'get_capital_raises',
    {
      title:
        'Capital raises: every note, convertible, share sale, program and loan the AI build’s companies filed',
      description:
        'Every raise a tracked company reported since 2024, read from the filings the SEC requires rather than press releases: 8-Ks with Item 2.03 (notes closed, a loan signed) or Item 3.02 (shares sold privately), a foreign filer’s 6-K releases, prospectus supplements (Form 424B2/3/5), pricing term sheets and 8-K pricing releases. ' +
        'Per company, newest first, each raise with instrument (notes, convertible-notes, mandatory-convertible, preferred, common-stock, private-placement, atm-program, loan), class (debt, hybrid, equity), event (priced, closed, signed, program) and date, priced_on and closed_on where filings say, currency and amount with amount_basis: principal for notes, gross-proceeds for shares sold, commitment for a loan (what the lenders committed, not what was drawn), program-size for an at-the-market program (the most it may sell, not money raised; amount null where the cap is in shares). ' +
        'Shares sold carry shares, price and reference_price (the last sale price the filing states, on reference_date); convertibles coupon, maturity, conversion_price and conversion_premium_pct; warrants their count, warrant_strike and warrant_expiry. label and quote are the filing’s words. ' +
        'A convertible priced in a release and closed in an 8-K is one entry. Straight notes are the same deals get_credit reads for spreads. totals sums each company’s raises in US dollars only, keeping raised, committed and programs apart. ' +
        'filings counts the filings found since 2024 per company: read, not_a_raise (a preliminary, a resale, a guarantee, a warrant given to a customer, shares paid for an acquisition), unread and pending. unread lists the newest filings whose shape the reader doesn’t know, with links: they are left out, never guessed at. ' +
        'atm_sales lists the shares each company says in its 10-Qs, 10-Ks and 20-Fs it sold at the market, per period, gross or net of fees. financing is the check on all of this: per fiscal year since 2024 and the latest year to date, what the cash-flow statement says was borrowed (filed.debt), borrowed short-term (filed.short_term, often net), sold in shares (filed.equity, filed.atm at the market) and put in by partners, beside read (the USD raises and at-the-market sales read for the same days). unexplained is filed debt and equity less read; flag is short when it is more than $250 million and a fifth of what was filed, over when read exceeds filed by as much (a raise counted twice or misread), and flagged is either. Each raise lists filings: every filing of the deal, which counts once. A statement prints drawn loans, so a facility drawn in the period widens the gap, and loans_signed is shown beside it, never netted. periodic counts the reports read. ' +
        'private lists the private companies that file Form D (Crusoe, Lambda): each offering with its first sale, securities, total_offering (null when indefinite), amount_sold to date and investors, from its newest notice. ' +
        'vehicles lists the campus vehicles that sold their own notes to fund a campus a tracked company leases (Beignet Investor LLC for Meta, RD Michigan Property Owner 1 LLC for Oracle): ties quote the other companies’ filings that name each one, its campus and tenant. found is true for a vehicle the judge found in a filing: every quote was checked against the stored filing, its tenant resolved to a tracked company, and it was published only once a fund’s N-PORT report held notes under its name. notes gives each note’s CUSIP, coupon and maturity with marks, per quarter, the median price (percent of principal) the funds that hold it reported on Form N-PORT, with low, high, funds and principal_held (what those funds hold, not the issue size). A fund’s price is its own valuation, not a trade. Not investment advice. ' +
        'Optional ticker keeps one company. ' +
        PROVENANCE,
      inputSchema: z.object({ ticker: z.string().min(1).max(8).optional() }),
      annotations: READ_ONLY,
    },
    async ({ ticker }) => {
      const data = await deps.serve(
        'credit-raises',
        () => queryRaises(deps.db),
        () => raisesStamp(deps.db),
      )
      if (!ticker) return json(data)
      const t = ticker.toUpperCase()
      return json({
        ...data,
        issuers: data.issuers.filter((i) => i.ticker === t),
        unread: data.unread.filter((u) => u.ticker === t),
      })
    },
  )
}
