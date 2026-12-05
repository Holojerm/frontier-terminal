// The page's chart range, read from and written to `?range=`. Writing replaces the history
// entry and keeps the rest of the query, so Back still leaves the page.

export function useChartRange() {
  const route = useRoute()
  const router = useRouter()
  const range = computed(() => parseRange(route.query[RANGE_PARAM]))
  const days = computed(() => rangeDays(range.value))
  function set(next: ChartRange) {
    const query = { ...route.query, [RANGE_PARAM]: next === 'all' ? undefined : next }
    void router.replace({ query })
  }
  return { range, days, set }
}
