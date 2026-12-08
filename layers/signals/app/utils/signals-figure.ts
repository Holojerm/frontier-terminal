// The front page's Signal tests figure, in the shape of the others in
// layers/terminal/app/utils/home-fundamentals.ts. It lives here because neither layer may
// import the other; the app root reads both.

/** How many tested series lead a stock out of sample. */
export function signalsFigure(d: SignalsData) {
  const base = {
    label: 'Series that lead a stock out of sample',
    to: '/signals',
    value: null as string | null,
    delta: null,
    sub: null as string | null,
    source: null,
    gap: null as { title: string; reason: string } | null,
    spark: [] as number[],
  }
  const { counts } = signalScorecard(d)
  if (counts.tested === 0) {
    return {
      ...base,
      gap: {
        title: 'No series tested yet',
        reason: `${count(counts.waiting)} series wait for enough history.`,
      },
    }
  }
  return {
    ...base,
    value: `${count(counts.clears)} of ${count(counts.tested)}`,
    sub: d.prices_through
      ? `${count(d.tests)} tests, stock prices through ${dayStamp(d.prices_through)}`
      : `${count(d.tests)} tests`,
  }
}
