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
import { cloneQuery, createFacetCache, groupCountMap, shapeKey } from './remoteQuery'

/** How many rows one request asks for, when nothing says otherwise. */
export const INFINITE_PAGE_SIZE = 100

/** pageSize, debounceMs, immediate, fetchFacets and onError. */
export interface InfiniteDataSourceOptions {
  /**
   * Rows per request. **Not** `query.pageSize`, which this source ignores
   * entirely: virtual mode writes the whole dataset's length into it, and a
   * source that read it would ask the server for everything on the first
   * request. Defaults to `INFINITE_PAGE_SIZE`.
   */
  pageSize?: MaybeRefOrGetter<number | undefined>
  /** Delay applied to filter/search/sort changes. Defaults to 300ms. */
  debounceMs?: number
  /** Fetch the first page on creation. Default true. */
  immediate?: boolean
  /** Supplies the Excel checklist for a column. */
  fetchFacets?: (columnId: string, params: FetchParams) => Promise<FacetValue[]>
  onError?: (error: unknown) => void
}

/** A DataSource that grows, plus what a scroll handler needs to grow it. */
export interface InfiniteDataSource<TRow> extends DataSource<TRow> {
  /** True only for the first page, when there is nothing to show yet. */
  initialLoading: ComputedRef<boolean>
  /** True while a *further* page is on its way — the footer spinner, not the table one. */
  loadingMore: ComputedRef<boolean>
  /** Whether the server said there are rows beyond the ones loaded. */
  hasMore: ComputedRef<boolean>
  /** How many rows are loaded. `total` stays the server's count of all of them. */
  loaded: ComputedRef<number>
  /**
   * Ask for the next page.
   *
   * A no-op while a request is in flight, and a no-op once everything is
   * loaded — so a scroll handler can call it on every event without counting
   * anything or debouncing anything.
   */
  loadMore: () => void
}

/**
 * Server-backed rows that **accumulate** instead of being replaced: one
 * continuous list that grows as something asks for more of it.
 *
 * The same surface as the other two sources — `rows`, `total`, `loading`,
 * `error`, `facets` — so everything above it is unchanged. Two things are
 * different underneath, and both follow from "a page is not a window":
 *
 * - **It owns its paging.** `query.page` and `query.pageSize` are ignored,
 *   because virtual mode writes the dataset's length into the second one and
 *   the pager is not what advances this source. Each request asks for the page
 *   after the last one that arrived. It declares this as `ownsPaging`, so
 *   `useTable` gives it a one-page pager.
 * - **`rows` is every row loaded so far, and `total` is the server's count of
 *   the rows that match.** They differ, on purpose: `total` is what a header
 *   says and what `aria-rowcount` needs, and `loaded` is how far down the list
 *   the user can currently get.
 *
 * Everything else about the query behaves as it does for `useServerDataSource`:
 * a change of filters, search, sort or grouping is debounced, resets the list
 * to empty and asks for page 1 again, because those change which rows match and
 * therefore what "the next page" even means.
 *
 * ```ts
 * const source = useInfiniteDataSource(fetchPage, state.query, { pageSize: 100 })
 * // <DataTable virtual :source="source" @end-reached="source.loadMore" />
 * ```
 */
export function useInfiniteDataSource<TRow>(
  fetcher: (params: FetchParams) => Promise<FetchResult<TRow>>,
  query: MaybeRefOrGetter<QueryState>,
  options: InfiniteDataSourceOptions = {},
): InfiniteDataSource<TRow> {
  const debounceMs = options.debounceMs ?? 300
  const pageSize = computed(() => Math.max(1, toValue(options.pageSize) || INFINITE_PAGE_SIZE))

  const rows = shallowRef<TRow[]>([])
  const total = ref(0)
  const loading = ref(false)
  const error = shallowRef<unknown>(null)
  const hasLoaded = ref(false)
  // Whole-group counts of the last response that carried any, with the grouping they answer.
  const groupTotals = shallowRef<{ groupBy: string; counts: Map<string, number> } | undefined>()
  /** The page a *further* request would ask for. 1 means nothing has arrived. */
  const nextPage = ref(1)
  /** An empty page arrived: the server has nothing more, whatever `total` says. */
  const exhausted = ref(false)

  const lifecycle = createRequestLifecycle(loading)

  /**
   * One request. `append` is the whole difference between "more of this list"
   * and "a different list": a reset clears what is on screen, a load-more keeps
   * it and adds to the end.
   */
  async function run(page: number, append: boolean): Promise<void> {
    const snapshot = cloneQuery(toValue(query))
    // The page this source decided on, not the one in the query — see the note
    // on `pageSize` above.
    snapshot.page = page
    snapshot.pageSize = pageSize.value

    if (!append) {
      rows.value = []
      groupTotals.value = undefined
      hasLoaded.value = false
      exhausted.value = false
    }

    await lifecycle.run((signal) => fetcher({ query: snapshot, signal }), {
      result(result) {
        // A fresh array either way: `rows` is a `shallowRef`, so pushing into the
        // one it holds would change the list without telling anyone.
        rows.value = append ? [...rows.value, ...result.rows] : result.rows
        total.value = result.total
        // A page without `groups` keeps the counts: they describe the whole group, not the page.
        const counts = groupCountMap(result.groups, snapshot.groupBy)
        if (counts) groupTotals.value = { groupBy: snapshot.groupBy.join('\u001f'), counts }
        exhausted.value = result.rows.length === 0
        nextPage.value = page + 1
        error.value = null
        hasLoaded.value = true
      },
      error(caught) {
        error.value = caught
        options.onError?.(caught)
      },
    })
  }

  /** Back to one page of the new shape, which is what a filter change means. */
  function reset(delay: number): void {
    // Abort what is in flight, not only the timer: a request from the old shape
    // landing during the debounce would append the old list's page and set
    // `nextPage` past pages the new query never fetched.
    lifecycle.cancel()
    nextPage.value = 1
    lifecycle.schedule(delay, () => void run(1, false))
  }

  // `exhausted` because an overstated or estimated `total` would otherwise ask
  // for empty pages forever.
  const hasMore = computed(
    () => !hasLoaded.value || (!exhausted.value && rows.value.length < total.value),
  )

  function loadMore(): void {
    // Both guards matter to a scroll handler, which will call this on every
    // event it gets: one request at a time, and none at all at the end of the
    // list. That is what lets the caller be a one-line `@end-reached`.
    if (loading.value || lifecycle.debouncing) return
    if (!hasMore.value) return
    void run(nextPage.value, true)
  }

  // `sync` so a `loadMore` in the same tick cannot use the new size against
  // offsets counted in the old one.
  watch(
    pageSize,
    () => {
      if (!lifecycle.started) return // nothing requested yet; the first request reads the new size
      reset(0)
    },
    { flush: 'sync' },
  )

  let lastShape = shapeKey(toValue(query))

  watch(
    () => toValue(query),
    (next) => {
      const shape = shapeKey(next)
      if (shape === lastShape) return
      lastShape = shape
      // Paging is not watched at all: this source advances itself, and the page
      // number in the query belongs to a pager that is not driving it.
      reset(debounceMs)
    },
    { deep: true },
  )

  if (options.immediate ?? true) void run(1, false)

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
      reset(0)
    },
    facets: facetCache.facets,
    // Only for the grouping the counts were reported for; see `useServerDataSource`.
    groupCounts: (groupBy) => {
      const held = groupTotals.value
      return held && held.groupBy === groupBy.join('\u001f') ? held.counts : undefined
    },
    initialLoading: computed(() => loading.value && !hasLoaded.value),
    loadingMore: computed(() => loading.value && hasLoaded.value),
    hasMore,
    loaded: computed(() => rows.value.length),
    loadMore,
    remote: true,
    ownsPaging: true,
  }
}
