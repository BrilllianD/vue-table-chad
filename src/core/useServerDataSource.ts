import {
  computed,
  onScopeDispose,
  ref,
  shallowRef,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
} from 'vue'
import type { DataSource, FacetValue, FetchParams, FetchResult, QueryState } from './types'
import { createRequestLifecycle } from './requestLifecycle'
import { cloneQuery, createFacetCache, groupCountMap, pageKey, shapeKey } from './remoteQuery'

/** debounceMs, keepPreviousData, immediate, fetchFacets and onError. */
export interface ServerDataSourceOptions {
  /** Delay applied to filter/search/sort changes. Paging is never debounced. */
  debounceMs?: number
  /** Fetch once on creation. Default true. */
  immediate?: boolean
  /** Keep showing the previous page while the next one loads. Default true. */
  keepPreviousData?: boolean
  /** Supplies the Excel checklist for a column. */
  fetchFacets?: (columnId: string, params: FetchParams) => Promise<FacetValue[]>
  onError?: (error: unknown) => void
}

/** A DataSource plus initialLoading, true only before anything has arrived. */
export interface ServerDataSource<TRow> extends DataSource<TRow> {
  /** True only for the first load, when there is nothing to show yet. */
  initialLoading: ComputedRef<boolean>
}

/**
 * Server-backed rows. The component-facing surface is identical to
 * `useLocalDataSource`, so swapping one for the other changes nothing above.
 */
export function useServerDataSource<TRow>(
  fetcher: (params: FetchParams) => Promise<FetchResult<TRow>>,
  query: MaybeRefOrGetter<QueryState>,
  options: ServerDataSourceOptions = {},
): ServerDataSource<TRow> {
  const debounceMs = options.debounceMs ?? 300
  const keepPreviousData = options.keepPreviousData ?? true

  const rows = shallowRef<TRow[]>([])
  const total = ref(0)
  const loading = ref(false)
  const error = shallowRef<unknown>(null)
  const hasLoaded = ref(false)
  // Whole-group counts of the last response, with the grouping they answer.
  const groupTotals = shallowRef<{ groupBy: string; counts: Map<string, number> } | undefined>()

  const lifecycle = createRequestLifecycle(loading)
  // shapeKey of a settled page-1 response that carried every matching row.
  let heldInFull: string | undefined

  async function run(): Promise<void> {
    const snapshot = cloneQuery(toValue(query))

    if (!keepPreviousData) {
      rows.value = []
      groupTotals.value = undefined
    }
    // An in-flight or failed request holds nothing in full.
    heldInFull = undefined

    await lifecycle.run((signal) => fetcher({ query: snapshot, signal }), {
      result(result) {
        rows.value = result.rows
        total.value = result.total
        const counts = groupCountMap(result.groups, snapshot.groupBy)
        groupTotals.value = counts && { groupBy: snapshot.groupBy.join('\u001f'), counts }
        if (snapshot.page === 1 && result.rows.length === result.total) {
          heldInFull = shapeKey(snapshot)
        }
        error.value = null
        hasLoaded.value = true
      },
      error(caught) {
        // Rows were already cleared at the start; a pager over an empty body
        // must not still read "1-10 of 42".
        if (!keepPreviousData) total.value = 0
        error.value = caught
        options.onError?.(caught)
      },
    })
  }

  function schedule(delay: number): void {
    lifecycle.schedule(delay, () => void run())
  }

  let lastShape = shapeKey(toValue(query))
  let lastPage = pageKey(toValue(query))

  watch(
    () => toValue(query),
    (next) => {
      const shape = shapeKey(next)
      const page = pageKey(next)
      const shapeChanged = shape !== lastShape
      const pageChanged = page !== lastPage
      lastShape = shape
      lastPage = page
      if (!shapeChanged && !pageChanged) return
      // The virtual watcher in useTable resizes the page to the total the last
      // response reported; re-asking would fetch the identical set. A larger
      // page size over a complete set is the same request.
      if (
        !shapeChanged &&
        heldInFull === shape &&
        next.page === 1 &&
        next.pageSize >= total.value
      ) {
        return
      }
      // Typing in a filter box should coalesce; clicking "next page" should not.
      schedule(shapeChanged ? debounceMs : 0)
    },
    { deep: true },
  )

  if (options.immediate ?? true) void run()

  const facetCache = createFacetCache(query, options.fetchFacets)

  onScopeDispose(() => {
    lifecycle.cancel()
    facetCache.abort()
  })

  return {
    rows,
    total,
    loading,
    error,
    refresh: () => {
      facetCache.clear()
      facetCache.abort()
      lifecycle.cancel()
      void run()
    },
    facets: facetCache.facets,
    // Only for the grouping the counts were reported for, so a count from the
    // previous grouping never labels the new bands. Reading the ref here is what
    // makes the grouping's memoized totals re-run when a response lands.
    groupCounts: (groupBy) => {
      const held = groupTotals.value
      return held && held.groupBy === groupBy.join('\u001f') ? held.counts : undefined
    },
    initialLoading: computed(() => loading.value && !hasLoaded.value),
    remote: true,
  }
}
