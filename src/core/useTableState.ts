import { computed, reactive, ref, toRaw, toRefs, watch, type ComputedRef, type Ref } from 'vue'
import type {
  ColumnFilter,
  GroupMode,
  QueryState,
  SortDirection,
  SortRule,
} from './types'
import { applySortRule, nextDirection } from './sorting'
import { isEmptyFilter, pruneFilters } from './filters/model'

/**
 * The rows-per-page every default in the library agrees on.
 *
 * Named rather than repeated because three files need the same answer and only
 * one of them can compute it: `TablePagination` used standalone has no state to
 * ask. `TableRoot` and `DataTable` declare no default of their own at all —
 * they pass `undefined` straight through, so this line is the only place the
 * number lives. Not re-exported from `src/index.ts`: it is the default's
 * definition, not a knob, and `pageSize` is how a caller changes it.
 */
export const DEFAULT_PAGE_SIZE = 10

/** pageSize, initialGroupBy, groupMode, and an external ref to mirror. */
export interface TableStateOptions {
  initialSort?: SortRule[]
  initialFilters?: Record<string, ColumnFilter>
  /** Column ids to group rows by on first render, outermost level first. */
  initialGroupBy?: string[]
  /**
   * Who performs the grouping. Defaults to `'client'` — the table bands rows
   * that are already loaded and `query.groupBy` stays empty, so no source ever
   * refetches over a grouping change. `'server'` publishes it into the query
   * instead. Settable later through `groupMode`.
   */
  groupMode?: GroupMode
  initialPage?: number
  /** Rows per page. Defaults to 10 — a first screen, not a first scroll. */
  pageSize?: number
  initialSearch?: string
  /**
   * Hand in a ref to hoist the whole query into a store or the URL. When
   * provided this ref becomes the single source of truth and the composable
   * writes straight through to it.
   */
  state?: Ref<QueryState>
}

/**
 * What useTableState returns: refs plus the mutators that keep paging honest.
 */
export interface TableState {
  query: ComputedRef<QueryState>
  sort: Ref<SortRule[]>
  filters: Ref<Record<string, ColumnFilter>>
  groupBy: Ref<string[]>
  /**
   * Who performs the grouping. Writable: `<TableRoot>` binds its `groupMode`
   * prop through this, so the switch reaches a state built outside too.
   * Flipping it carries the current grouping across rather than dropping it.
   */
  groupMode: Ref<GroupMode>
  page: Ref<number>
  pageSize: Ref<number>
  globalSearch: Ref<string>

  /** Cycles asc → desc → off. Hold shift (`additive`) to build a multi-sort. */
  toggleSort: (columnId: string, additive?: boolean) => void
  setSort: (columnId: string, direction: SortDirection | false, additive?: boolean) => void
  clearSort: () => void
  sortFor: (columnId: string) => SortDirection | false
  sortIndexFor: (columnId: string) => number

  setFilter: (columnId: string, filter: ColumnFilter | undefined) => void
  clearFilter: (columnId: string) => void
  clearAllFilters: () => void
  filterFor: (columnId: string) => ColumnFilter | undefined
  activeFilterIds: ComputedRef<string[]>
  hasActiveFilters: ComputedRef<boolean>

  setGroupBy: (columnIds: string[]) => void
  /** Adds a grouping level, or moves an existing one to the end. */
  addGroup: (columnId: string) => void
  removeGroup: (columnId: string) => void
  /** Adds the column if it is not grouped, removes it if it is. */
  toggleGroup: (columnId: string) => void
  clearGrouping: () => void
  isGrouped: (columnId: string) => boolean
  /** 1-based grouping level for a column, or 0 when it is not grouped. */
  groupIndexFor: (columnId: string) => number
  hasGrouping: ComputedRef<boolean>

  setPage: (page: number) => void
  setPageSize: (size: number) => void
  setSearch: (search: string) => void
  reset: () => void
}

/**
 * A fresh QueryState with defaults filled in. Useful for seeding a store or a
 * URL.
 */
export function createQueryState(options: TableStateOptions = {}): QueryState {
  return {
    sort: options.initialSort ? [...options.initialSort] : [],
    filters: options.initialFilters ? { ...options.initialFilters } : {},
    groupBy: options.initialGroupBy ? [...options.initialGroupBy] : [],
    page: options.initialPage ?? 1,
    pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
    globalSearch: options.initialSearch ?? '',
  }
}

/**
 * Owns the `QueryState`. Nothing here knows where rows come from — that is the
 * data source's job — which is what lets one state object drive either.
 */
export function useTableState(options: TableStateOptions = {}): TableState {
  const initial = createQueryState(options)
  const internal = reactive<QueryState>(initial)

  const groupMode = ref<GroupMode>(options.groupMode ?? 'client')

  /**
   * Where a client-side grouping lives. It cannot live in `internal`, because
   * everything there is the query — mirrored to an external ref and handed to
   * the data source — and a grouping the client performs must reach neither.
   */
  const clientGroupBy = ref<string[]>([])

  // Adopted before the mirrors exist, so the hoist below cannot be observed
  // half-done.
  if (options.state) Object.assign(internal, options.state.value)

  // `initialGroupBy` — or a grouping the caller's own state arrived with —
  // seeded the query object. Under the default mode that is the wrong home for
  // it, so move it before anything can observe it there. This genuinely
  // precedes the watchers now; it used to run 25 lines below them.
  if (groupMode.value === 'client' && internal.groupBy.length > 0) {
    clientGroupBy.value = [...internal.groupBy]
    internal.groupBy = []
  }

  // When the caller supplies a ref, mirror both ways so external writes (a
  // router query, a Pinia store) land in the table and vice versa.
  //
  // Both watchers are `flush: 'sync'` so a caller reading `external.value`
  // immediately after `setPage()` sees the new page rather than the old one.
  // The `syncing` guard stops the two from echoing each other.
  //
  // A mutator that writes several fields runs inside `batch`. The outbound
  // watcher below is deep and sync, so it fires once per field; a computed-setter
  // external such as `router.replace` would navigate once per field, the first
  // time with a half-applied query (new filters, old page). Inside a batch the
  // watcher only marks the mirror dirty and the outermost `batch` publishes once.
  let depth = 0
  let pending = false
  let publish: () => void = () => {}
  function batch(fn: () => void): void {
    depth++
    try {
      fn()
    } finally {
      depth--
      if (depth === 0 && pending) {
        pending = false
        publish()
      }
    }
  }

  if (options.state) {
    const external = options.state
    let syncing = false

    watch(
      () => external.value,
      (value) => {
        if (syncing || !value) return
        syncing = true
        if (groupMode.value === 'client') {
          // `groupBy` is not this mode's field in either direction — see the
          // write-back below. Copying it in would put a client grouping back
          // into the query, which is the one place it must never be.
          const { groupBy: _hoisted, ...rest } = value
          Object.assign(internal, rest)
        } else {
          Object.assign(internal, value)
        }
        syncing = false
      },
      { deep: true, flush: 'sync' },
    )

    publish = () => {
      syncing = true
      const next = { ...toRaw(internal) } as QueryState
      // Under `'client'` the query deliberately holds no grouping, so
      // `internal.groupBy` is empty *by construction* — writing it out would
      // stamp `[]` over a grouping the caller put in their own state, and a
      // URL carrying one would lose it on the next change to anything else.
      // The field stays theirs for as long as this mode is on.
      if (groupMode.value === 'client') next.groupBy = external.value.groupBy ?? []
      external.value = next
      syncing = false
    }

    watch(
      internal,
      () => {
        if (syncing) return
        if (depth > 0) {
          pending = true
          return
        }
        publish()
      },
      { deep: true, flush: 'sync' },
    )
  }

  const refs = toRefs(internal)
  const sort = refs.sort as Ref<SortRule[]>
  const filters = refs.filters as Ref<Record<string, ColumnFilter>>
  const page = refs.page as Ref<number>
  const pageSize = refs.pageSize as Ref<number>
  const globalSearch = refs.globalSearch as Ref<string>

  /* --------------------------------------------------------------- grouping */

  /** Reads and writes whichever home the current mode designates. */
  const groupBy = computed<string[]>({
    get: () => (groupMode.value === 'server' ? internal.groupBy : clientGroupBy.value),
    set: (value) => {
      // De-duplicated: the same column twice would nest a group inside itself,
      // producing a second level in which every group holds exactly one bucket.
      const next = [...new Set(value)]
      if (groupMode.value !== 'server') {
        clientGroupBy.value = next
        return
      }
      batch(() => {
        internal.groupBy = next
        // Delegated grouping reorders the result set, so — like a filter change —
        // it invalidates the current page rather than just redecorating it. A
        // client-side grouping rearranges what is already on screen and leaves
        // paging alone.
        internal.page = 1
      })
    },
  })

  // `sync`, like the external-state mirrors above: a caller flipping the mode
  // and reading `groupBy` on the next line must see the grouping it kept, not
  // the empty home it is about to be moved out of.
  watch(
    groupMode,
    (mode, previous) => {
      if (mode === previous) return
      const carried = previous === 'server' ? internal.groupBy : clientGroupBy.value
      batch(() => {
        if (mode === 'server') {
          clientGroupBy.value = []
          internal.groupBy = [...carried]
          internal.page = 1
        } else {
          internal.groupBy = []
          clientGroupBy.value = [...carried]
        }
      })
    },
    { flush: 'sync' },
  )

  const query = computed<QueryState>(() => ({
    sort: internal.sort,
    filters: internal.filters,
    groupBy: internal.groupBy,
    page: internal.page,
    pageSize: internal.pageSize,
    globalSearch: internal.globalSearch,
  }))

  function sortFor(columnId: string): SortDirection | false {
    return internal.sort.find((rule) => rule.columnId === columnId)?.direction ?? false
  }

  function sortIndexFor(columnId: string): number {
    const index = internal.sort.findIndex((rule) => rule.columnId === columnId)
    return index === -1 ? 0 : index + 1
  }

  function setSort(columnId: string, direction: SortDirection | false, additive = false): void {
    batch(() => {
      internal.sort = applySortRule(internal.sort, columnId, direction, additive)
      internal.page = 1
    })
  }

  function toggleSort(columnId: string, additive = false): void {
    setSort(columnId, nextDirection(sortFor(columnId)), additive)
  }

  function clearSort(): void {
    batch(() => {
      // Only assign when there is something to remove: a fresh `[]` changes the
      // identity the sort stage depends on and would re-sort for nothing.
      if (internal.sort.length > 0) internal.sort = []
      // Removing the sort reorders the result just as `setSort` does.
      internal.page = 1
    })
  }

  function setFilter(columnId: string, filter: ColumnFilter | undefined): void {
    batch(() => {
      const removing = !filter || isEmptyFilter(filter)
      // A fresh object changes the identity every stage depends on, so a no-op
      // write would filter and sort the whole dataset again. `internal` is
      // reactive and hands back a proxy, which never equals the caller's raw
      // object, so the filter is compared through `toRaw`.
      const unchanged = removing
        ? !Object.hasOwn(internal.filters, columnId)
        : toRaw(internal.filters)[columnId] === filter
      if (!unchanged) {
        const next = { ...internal.filters }
        if (removing) delete next[columnId]
        else next[columnId] = filter!
        internal.filters = next
      }
      // A changed filter invalidates the current page — page 7 of a 3-page
      // result set would otherwise render empty.
      internal.page = 1
    })
  }

  function clearFilter(columnId: string): void {
    setFilter(columnId, undefined)
  }

  function clearAllFilters(): void {
    batch(() => {
      // Same reason as `setFilter`: a fresh `{}` over an empty record is a no-op
      // that would still redo the filter and sort passes.
      if (Object.keys(internal.filters).length > 0) internal.filters = {}
      internal.page = 1
    })
  }

  function filterFor(columnId: string): ColumnFilter | undefined {
    return internal.filters[columnId]
  }

  const activeFilterIds = computed(() =>
    Object.keys(pruneFilters(internal.filters)).sort(),
  )
  const hasActiveFilters = computed(() => activeFilterIds.value.length > 0)

  function setGroupBy(columnIds: string[]): void {
    groupBy.value = columnIds
  }

  function isGrouped(columnId: string): boolean {
    return groupBy.value.includes(columnId)
  }

  function groupIndexFor(columnId: string): number {
    return groupBy.value.indexOf(columnId) + 1
  }

  function addGroup(columnId: string): void {
    setGroupBy([...groupBy.value.filter((id) => id !== columnId), columnId])
  }

  function removeGroup(columnId: string): void {
    setGroupBy(groupBy.value.filter((id) => id !== columnId))
  }

  function toggleGroup(columnId: string): void {
    if (isGrouped(columnId)) removeGroup(columnId)
    else addGroup(columnId)
  }

  function clearGrouping(): void {
    setGroupBy([])
  }

  const hasGrouping = computed(() => groupBy.value.length > 0)

  function setPage(value: number): void {
    internal.page = Math.max(1, Math.floor(value))
  }

  function setPageSize(size: number): void {
    const next = Math.max(1, Math.floor(size))
    if (next === internal.pageSize) return
    batch(() => {
      internal.pageSize = next
      internal.page = 1
    })
  }

  function setSearch(search: string): void {
    batch(() => {
      internal.globalSearch = search
      internal.page = 1
    })
  }

  function reset(): void {
    batch(() => {
      Object.assign(internal, createQueryState(options))
      clientGroupBy.value = groupMode.value === 'client' ? [...(options.initialGroupBy ?? [])] : []
      if (groupMode.value === 'client') internal.groupBy = []
    })
  }

  return {
    query,
    sort,
    filters,
    groupBy,
    groupMode,
    page,
    pageSize,
    globalSearch,
    toggleSort,
    setSort,
    clearSort,
    sortFor,
    sortIndexFor,
    setFilter,
    clearFilter,
    clearAllFilters,
    filterFor,
    activeFilterIds,
    hasActiveFilters,
    setGroupBy,
    addGroup,
    removeGroup,
    toggleGroup,
    clearGrouping,
    isGrouped,
    groupIndexFor,
    hasGrouping,
    setPage,
    setPageSize,
    setSearch,
    reset,
  }
}
