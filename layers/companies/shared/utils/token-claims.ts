// A stated token volume in words, the way the company put it: "nearly 32 billion tokens a
// minute". Shared by the token-claims rule's headlines and the pages.

const SCALES: readonly [number, string][] = [
  [1e15, 'quadrillion'],
  [1e12, 'trillion'],
  [1e9, 'billion'],
]

/** '32 billion', '1.3 quadrillion', '7 trillion'. */
export function tokenWords(n: number): string {
  for (const [size, word] of SCALES) {
    if (n >= size) return `${grouped(n / size, Number.isInteger(n / size) ? 0 : 1)} ${word}`
  }
  return grouped(n)
}

export const TOKEN_PER_TEXT: Record<TokenPer, string> = {
  minute: 'a minute',
  day: 'a day',
  week: 'a week',
  month: 'a month',
  quarter: 'in a quarter',
  year: 'in a year',
  to_date: 'to date',
}

const QUALIFIER_TEXT: Record<TokenQualifier, string> = {
  exact: '',
  about: 'about ',
  more_than: 'more than ',
  nearly: 'nearly ',
  at_least: 'at least ',
}

/** 'nearly 32 billion tokens a minute'. */
export const tokenClaimText = (c: Pick<TokenClaimRow, 'tokens' | 'per' | 'qualifier'>): string =>
  `${QUALIFIER_TEXT[c.qualifier]}${tokenWords(c.tokens)} tokens ${TOKEN_PER_TEXT[c.per]}`
