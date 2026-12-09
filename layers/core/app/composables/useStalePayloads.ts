// The `as_of` of each last good payload the page on screen was drawn from
// (layers/core/shared/utils/stale-payload.ts), for TerminalPage's notice. Read
// once the page's own requests have answered, which is when TerminalPage sets
// up. A server render reads the list its routes added to, and carries it to the
// browser so hydration renders the same notice. A page reached by a link takes
// over the list its own responses filled (plugins/stale-payloads.client.ts).

export function useStalePayloads() {
  const stale = useState<(string | null)[]>(STALE_PAYLOADS_STATE, () => [])
  const nuxtApp = useNuxtApp()
  if (import.meta.server) {
    const listed = useRequestEvent()?.context[STALE_PAYLOADS_CONTEXT] as
      | (string | null)[]
      | undefined
    stale.value = [...(listed ?? [])]
  } else if (!nuxtApp.isHydrating) {
    nuxtApp.$staleTracker.land()
  }
  return stale
}
