// Shared by the pages that narrow the terminal's responses to one lab or a pair
// (labs/[lab], its tear sheet, compare/[pair]), inside `useFetch`'s transform.

/** The response with `providers` cut to the labs `keep` accepts. */
export function providersOf<T extends { providers: { provider: string }[] }>(
  d: T,
  keep: (lab: string) => boolean,
): T {
  return { ...d, providers: d.providers.filter((p) => keep(p.provider)) }
}

/** True when any of the page's fetches failed: its error banner. */
export function anyFailed(fetches: { error: { readonly value: unknown } }[]): boolean {
  return fetches.some((r) => r.error.value !== null && r.error.value !== undefined)
}
