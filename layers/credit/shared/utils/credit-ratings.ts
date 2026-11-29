// Credit ratings as notches, shared by the term-sheet parser, the alert and the page.
// 1 = AAA (Aaa), 10 = BBB- (Baa3), the last investment-grade notch; 11 = BB+ (Ba1).

/** S&P's and Fitch's scale, best first: index + 1 is the notch. */
export const CREDIT_SP_SCALE = [
  'AAA',
  'AA+',
  'AA',
  'AA-',
  'A+',
  'A',
  'A-',
  'BBB+',
  'BBB',
  'BBB-',
  'BB+',
  'BB',
  'BB-',
  'B+',
  'B',
  'B-',
  'CCC+',
  'CCC',
  'CCC-',
  'CC',
  'C',
] as const

/** Moody's scale, aligned notch for notch with CREDIT_SP_SCALE. */
export const CREDIT_MOODYS_SCALE = [
  'Aaa',
  'Aa1',
  'Aa2',
  'Aa3',
  'A1',
  'A2',
  'A3',
  'Baa1',
  'Baa2',
  'Baa3',
  'Ba1',
  'Ba2',
  'Ba3',
  'B1',
  'B2',
  'B3',
  'Caa1',
  'Caa2',
  'Caa3',
  'Ca',
  'C',
] as const

/** The last investment-grade notch (BBB-, Baa3). */
export const CREDIT_IG_FLOOR = 10

/** A rating's notch on either scale, or null for anything else. */
export function creditNotch(rating: string | null | undefined): number | null {
  if (!rating) return null
  const sp = (CREDIT_SP_SCALE as readonly string[]).indexOf(rating)
  if (sp >= 0) return sp + 1
  const m = (CREDIT_MOODYS_SCALE as readonly string[]).indexOf(rating)
  return m >= 0 ? m + 1 : null
}

/**
 * The index-style composite of up to three ratings: the middle of three, the lower of two,
 * the one of one. It doesn't depend on which agency gave which rating.
 */
export function creditComposite(ratings: readonly (string | null | undefined)[]): number | null {
  const notches = ratings
    .map(creditNotch)
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b)
  if (notches.length === 0) return null
  if (notches.length === 3) return notches[1]!
  return notches.at(-1)!
}

/** A notch on S&P's scale: 10 → "BBB-". */
export const creditNotchLabel = (notch: number | null): string | null =>
  notch === null ? null : (CREDIT_SP_SCALE[notch - 1] ?? null)

/** Investment grade or high yield, for a notch. */
export const creditGrade = (notch: number | null): 'investment grade' | 'high yield' | null =>
  notch === null ? null : notch <= CREDIT_IG_FLOOR ? 'investment grade' : 'high yield'
