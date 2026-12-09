/**
 * The words for a release's place against the closed frontier, on every surface that prints it
 * (/capability, /releases, the lab page and the tear sheet). `at` means Epoch's credible interval
 * spans the frontier score, not that the scores match, so it reads "within Epoch's error": a
 * 171.4 against 172.9 can sit beside "Closed reached this score 8 days earlier" without the two
 * contradicting each other.
 */
const PLACE: Record<FrontierPosition, { short: string; long: string }> = {
  ahead: { short: 'Ahead', long: 'Ahead of the best closed model before it' },
  at: {
    short: 'Level, within Epoch’s error',
    long: 'Level with the best closed model before it, within Epoch’s error',
  },
  behind: { short: 'Behind', long: 'Behind the best closed model before it' },
  first: { short: 'No earlier closed model', long: 'No closed model came before it' },
}

/** `short` in a table column headed by the frontier; `long` where the sentence stands alone. */
export function frontierPlace(
  position: FrontierPosition,
  form: 'short' | 'long' = 'short',
): string {
  return PLACE[position][form]
}
