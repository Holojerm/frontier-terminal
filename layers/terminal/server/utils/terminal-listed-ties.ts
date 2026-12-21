// Which listed companies a lab's views carry: the ones /api/listed?lab= ties to it
// (listedTiedTo: the lab or its listed parent, a company a filing or cited page names
// beside the lab, or one whose power site the lab uses). /api/hiring/listed?lab= and
// /api/call-guidance?lab= narrow to these tickers, so a lab's listed table, its listed
// hiring and its call guidance always name the same companies.

import type { H3Event } from 'nitro/h3'

/** The listed table's own stamp, as a read, so every reader shares one KV entry and one last-good pointer. */
export const listedVariant = (): Promise<string> => listedStamp(terminalDb)

/** The tickers tied to `lab`, read from the cached listed table, sorted. */
export async function listedTickersFor(event: H3Event, lab: LabId): Promise<string[]> {
  const data = await terminalPayload(
    'listed',
    (ctx) => queryListed(terminalDb, ctx),
    listedVariant,
    requestOptions(event),
  )
  return listedForLab(data, lab)
    .companies.map((c) => c.ticker)
    .sort()
}
