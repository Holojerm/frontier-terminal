// The `as_of` of each last good payload this page was rendered from
// (layers/core/shared/utils/stale-payload.ts), for TerminalPage's notice. Read
// once the page's own requests have answered, which is when TerminalPage sets
// up, and carried to the browser so hydration renders the same notice.

export function useStalePayloads() {
  const stale = useState<(string | null)[]>('stale-payloads', () => [])
  if (import.meta.server) {
    const listed = useRequestEvent()?.context[STALE_PAYLOADS_CONTEXT] as
      | (string | null)[]
      | undefined
    stale.value = [...(listed ?? [])]
  } else if (!useNuxtApp().isHydrating) {
    // A page reached by a link fetches from the browser, where nothing lists
    // a fallback, so the last document's notice must not follow the reader.
    stale.value = []
  }
  return stale
}
