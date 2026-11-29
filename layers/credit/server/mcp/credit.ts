// The credit MCP tool: new-issue spreads and printed ratings for the companies behind the
// AI build, on /api/credit's cache name.

import { z } from 'zod'

export function registerCreditTools({ server, deps }: McpKit): void {
  server.registerTool(
    'get_credit',
    {
      title: 'New-issue debt: what the market charged the AI build’s companies to borrow',
      description:
        'Each deal a tracked company priced since 2018, read from its own SEC filing: a pricing term sheet (Form FWP) for registered notes (Oracle, Meta, Microsoft, Alphabet, Amazon, NVIDIA, Broadcom, AMD, Blue Owl, Digital Realty, Equinix), or an 8-K pricing release for notes sold to institutions under Rule 144A (CoreWeave, Nebius, IREN, Applied Digital, the miners turned campus builders). ' +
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
        await creditStamp(deps.db),
      )
      if (!ticker) return json(data)
      const t = ticker.toUpperCase()
      return json({ ...data, issuers: data.issuers.filter((i) => i.ticker === t) })
    },
  )
}
