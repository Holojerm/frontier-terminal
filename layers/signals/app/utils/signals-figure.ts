// The front page's Signal tests figure, in the shape of the others in
// layers/terminal/app/utils/home-fundamentals.ts. It lives here because neither layer may
// import the other; the app root reads both.

/** The page's lead count: registered cells that hold out of sample, of every one registered. */
export function signalsFigure(d: SignalsData) {
  const base = {
    label: 'Registered cells that hold',
    to: '/signals',
    value: null as string | null,
    delta: null,
    sub: null as string | null,
    source: null,
    sources: null,
    gap: null as { title: string; reason: string } | null,
    spark: [] as number[],
  }
  const { holds, cells } = registeredHolds(d)
  if (cells === 0) {
    const { counts } = signalScorecard(d)
    return {
      ...base,
      gap: {
        title: EMPTY.notReadable,
        reason: `No wave is registered yet. ${count(counts.waiting)} series wait for enough history.`,
      },
    }
  }
  return {
    ...base,
    value: `${count(holds)} of ${count(cells)}`,
    sub: d.prices_through
      ? `At their wave’s bar. ${count(d.tests)} held-out tests, stock prices through ${dayStamp(d.prices_through)}`
      : `At their wave’s bar. ${count(d.tests)} held-out tests`,
  }
}
