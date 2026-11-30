/**
 * The whole table, assembled — everything `<TableRoot>` used to do in a
 * component, with no component in it.
 */
import {
  computed,
  hasInjectionContext,
  onMounted,
  toValue,
  watch,
  watchEffect,
  type ComputedRef,
  type MaybeRefOrGetter,
} from 'vue'
import type {
  ColumnDef,
  ColumnGroupDef,
  DataSource,
  GroupMode,
  HeaderRow,
  RowId,
  SelectionMode,
} from './types'
import { useTableLabels, type TableContext } from './context'
import { mergeLabels, type TableLabels, type TableLabelOverrides } from './labels'
import { useTableState, type TableState } from './useTableState'
import { useColumns, type ColumnLayoutState } from './useColumns'
import { devChecksEnabled, devWarn } from './devWarn'
import { buildHeaderRows } from './columnGroups'
import type { ColumnLayoutField } from './columnStorage'
import { useColumnDnd, type DropSide, type UseColumnDnd } from './useColumnDnd'
import { useRowGrouping, type UseRowGrouping } from './useRowGrouping'
import { useRowSelection, defaultRowId, type UseRowSelection } from './useRowSelection'
import { useCellCursor, type UseCellCursor } from './useCellCursor'
import type { CellPosition } from './cellCursor'
import { bindEditingSession, unbindEditingSession, type UseRowEditing } from './useRowEditing'
import { usePagination } from './usePagination'
import { readValue } from './sorting'
import { cellText } from './export'
import { isEmptyFilter } from './filters/model'

/** Everything `useTable` accepts. See `useTable` for what is read when. */
export interface UseTableOptions<TRow> {
  /** The column definitions. */
  columns: MaybeRefOrGetter<ColumnDef<TRow>[]>
  /** Local or server — `useTable` treats them identically. */
  source: MaybeRefOrGetter<DataSource<TRow>>
  /**
   * The state the data source was built on; pass the same one here.
   *
   * Leave it out and the table builds a state no source reads, so sorting,
   * filtering, search and paging change the headers but not the rows; it warns
   * in development. To hoist the query into a store or the URL, build the state
   * yourself with `useTableState({ state: yourRef })` and pass it here. It comes
   * back as `table.state`, the same object.
   */
  state?: TableState
  /** `false` (the default), `true`, or `'single'`. */
  selectable?: MaybeRefOrGetter<boolean | SelectionMode>
  getRowId?: (row: TRow) => RowId
  isRowSelectable?: (row: TRow) => boolean
  /**
   * Header bands, giving a multi-row header and per-band collapse.
   *
   * Optional even when columns declare a `group`: a band forms because a
   * column claims it, and these supply the label, the nesting and how it
   * folds. With no column declaring one, the header stays a single row.
   */
  columnGroups?: MaybeRefOrGetter<ColumnGroupDef[] | undefined>
  /** Read once at setup. */
  initialLayout?: Partial<ColumnLayoutState>
  /**
   * Saves the column layout under this key in `localStorage` and restores it
   * on the next call. Read once at setup, like `initialLayout` — a saved
   * layout wins over it.
   */
  storageKey?: string
  /**
   * Which parts of the layout `storageKey` saves. Defaults to every field in
   * `DEFAULT_COLUMN_LAYOUT_FIELDS`: hidden, order, widths, pinned, collapsedGroups.
   */
  storageFields?: ColumnLayoutField[]
  /**
   * Rows per page. Left undefined here rather than defaulted, so the number
   * lives in `useTableState` alone — see `DEFAULT_PAGE_SIZE`. Read once at
   * setup, and ignored entirely when a `state` is supplied, because that state
   * is then the authority.
   */
  pageSize?: number
  /**
   * Renders every row as one continuous scroll instead of a page at a time.
   *
   * Here it means one thing only: **a page size of everything.** The window
   * itself is the render layer's business (`VirtualBody`), and nothing in
   * `core/` knows a window exists. Everything downstream — the grouping, the
   * selection, the cursor's row list, the footer's totals — keeps the meaning
   * it already had, because "the page" has simply become the whole result set.
   *
   * The size the table had is restored when this goes back off.
   */
  virtual?: MaybeRefOrGetter<boolean>
  /**
   * Which rows are actually in the document, when a virtual body is rendering
   * fewer than the table holds.
   *
   * Reaches `useCellCursor` and nothing else, where it decides which cell may
   * carry `tabindex="0"`. The cursor still *addresses* every row — a position
   * is an identity, and scrolling does not change which row it names — but the
   * one cell a Tab lands on has to be one that exists.
   *
   * It travels up from the render layer rather than down, because the window
   * is the renderer's business: `core/` has no viewport to measure.
   */
  renderedRowIds?: MaybeRefOrGetter<RowId[] | undefined>
  siblingCount?: MaybeRefOrGetter<number | undefined>
  /** Turns column drag-to-reorder off for the whole table. Defaults to on. */
  reorderable?: MaybeRefOrGetter<boolean>
  /**
   * Groups rows by these columns on first render, outermost level first.
   *
   * Seeds a `state` supplied from outside as well as one this composable
   * owns — unlike `pageSize` — but only when that state carries no grouping of
   * its own, which keeps it a default rather than an override.
   */
  initialGroupBy?: string[]
  /**
   * Who performs the grouping.
   *
   *  - `'client'` (the default) bands the rows the source already returned.
   *    Nothing enters `QueryState`, so no refetch is triggered and a server
   *    never sees it; a band shows the part of its group that is loaded.
   *  - `'server'` puts it in `QueryState.groupBy` and lets the data source
   *    perform it — `useServerDataSource` sends it and refetches,
   *    `useLocalDataSource` sorts the whole dataset by it — so groups stay
   *    whole across pages and counts describe the entire group.
   *
   * Written through on every change, so it works with a `state` supplied from
   * outside too. Leave it unset to keep whatever that state was built with.
   */
  groupMode?: MaybeRefOrGetter<GroupMode | undefined>
  /** Renders every group folded shut until the user opens it. */
  groupsCollapsed?: boolean
  /**
   * Header text for the bucket holding rows with no value. Defaults to
   * `labels.blankGroup`, and outranks it when both are given. Read once at
   * setup, while the `labels.blankGroup` default follows a labels switch.
   */
  blankGroupLabel?: string
  /**
   * Wording for every string the table renders, over the app-wide
   * `createTable` record when called in a component's setup, else over
   * the English defaults.
   *
   * A value, a ref or a getter, like `columns` and `source`, so switching
   * locale re-renders the table rather than needing it remounted. Only the
   * keys given are replaced.
   */
  labels?: MaybeRefOrGetter<TableLabelOverrides | undefined>
  /**
   * BCP 47 tag for number and text handling. Outranks `labels().locale`; with
   * neither, the runtime's own locale applies.
   */
  locale?: MaybeRefOrGetter<string | undefined>
  /**
   * An editing session, from `useRowEditing`. Passed in rather than built
   * here, unlike selection: editing carries a `save`, a `validate`, an `apply`
   * and a mode, and re-declaring all four here would duplicate that
   * composable's own surface for nothing. Leave it out and cells are
   * read-only.
   *
   * The table hands the session what it was built without: this table's
   * `getRowId` when the session has none, the current `source` for its default
   * `apply`, and the table's `labels` and locale for its messages. Pass the
   * session its own `getRowId`, `apply` or `labels` to override any of them.
   */
  editing?: MaybeRefOrGetter<UseRowEditing<TRow> | undefined>
  /**
   * A keyboard cell cursor: arrow keys move a focused cell.
   *
   * A boolean rather than a session built outside, unlike `editing`. That one
   * is passed in because it carries callbacks; a cursor carries none. It also
   * *has* to be built here, because only this composable knows the rendered
   * row order — see `cursorRows` below.
   */
  cellCursor?: MaybeRefOrGetter<boolean>
  /** Where the cursor starts. Read once at setup. */
  initialCursor?: CellPosition
  /**
   * Take the caret on load, instead of waiting for a Tab or a click. Read once,
   * on mount. Does nothing without `cellCursor`.
   */
  autofocusCursor?: boolean
}

/**
 * A wired table: the `TableContext` every primitive reads, plus the few
 * derived values a renderer needs that no primitive reaches for.
 */
export interface UseTable<TRow> extends TableContext<TRow> {
  /**
   * The `state` option itself, not a copy.
   *
   * Every page and page-size change on it carries the cell cursor, so
   * `table.state.setPage` and your own `state.setPage` behave the same.
   */
  state: TableState
  /**
   * Always present, unlike the optional fields of the same name on
   * `TableContext`. Those are optional because a context assembled by hand may
   * leave them out; `useTable` builds both every time, and saying so here
   * spares every caller a check that cannot fail.
   */
  grouping: UseRowGrouping<TRow>
  dnd: UseColumnDnd
  /** The header, row by row, bands folded in. */
  headerRows: ComputedRef<HeaderRow<TRow>[]>
  /** The cursor when one was asked for, `undefined` otherwise. */
  cursor: ComputedRef<UseCellCursor<TRow> | undefined>
  /**
   * The cursor itself, built whether or not it was asked for — see the note on
   * `cursor` below. Reach for `cursor` unless you specifically want the one
   * that exists regardless.
   */
  cellCursor: UseCellCursor<TRow>
  /**
   * Selection, ungated by `selectable` — the context's `selection` is the
   * gated view of this. A caller reporting selection changes wants this one,
   * so that turning `selectable` off does not look like a selection event.
   */
  rowSelection: UseRowSelection<TRow>
  /**
   * Identity for `v-for` keys. Honours `getRowId` — the whole point of the
   * option — but falls back to the row's position rather than throwing,
   * because a missing id is a rendering inconvenience, not a reason to blow up
   * the table. Selection and editing have no such fallback: with no `getRowId`
   * they throw for a row without `id`, so rows keyed otherwise need the option.
   */
  getRowKey: (row: TRow, index: number) => RowId
  /**
   * The merged label record — the caller's overrides over the app-wide record
   * (or the English defaults outside a setup).
   *
   * On the return rather than on `TableContext` for the reason the theme is
   * published on its own key: a hand-built context must satisfy that interface
   * in full, and a full label record is not something a caller assembling
   * primitives should have to produce. `<TableRoot>` publishes this with
   * `provideTableLabels`; `provideTableContext` publishes it for a hand-built
   * table.
   */
  labels: ComputedRef<TableLabels>
}

/**
 * Wires a whole table — state, columns, drag, grouping, selection, cursor,
 * pagination — into one `TableContext`, with no component involved.
 *
 * This is what `<TableRoot>` is: it calls this, publishes the result with
 * `provideTableContext`, and renders a slot. Call it directly to build a table
 * whose markup has nothing in common with the preset's while its behaviour has
 * everything in common — every rule lives here rather than in a component, so
 * a hand-built table gets them all rather than reimplementing them.
 *
 * An option that can change takes a value, a ref or a getter, as
 * `useRowEditing`'s do: a composable has no props to watch, so the caller
 * supplies the read. `getRowId` and `isRowSelectable` stay plain functions,
 * because `toValue` would call them. The rest are read once at setup, and
 * `UseTableOptions` says which are which.
 *
 * ```ts
 * const table = useTable({ columns: () => columns, source: () => source, state })
 * provideTableContext(table)   // only if primitives beneath need to find it; publishes table.labels too
 * ```
 *
 * `TRow` is unconstrained, like every other composable in `core/`.
 * `<TableRoot>` constrains it to `Record<string, unknown>` because a Vue SFC's
 * `generic=` needs that for its template, but an ordinary `interface Row {…}`
 * has no index signature and so does not satisfy it — which would rule out the
 * normal way to type a row for no benefit down here.
 */
export function useTable<TRow>(
  options: UseTableOptions<TRow>,
): UseTable<TRow> {
  /**
   * The wording, merged once. Nothing downstream of the pipeline reads the
   * record, with one deliberate exception: the blank-group label is part of a
   * group's own header text, so a changed `blankGroup` re-derives the group tree,
   * through `blankGroupOf` below. That is work that was asked for, not an
   * accident of where the record sits.
   */
  const inherited = hasInjectionContext() ? useTableLabels() : undefined
  const labels = computed(() => {
    const merged = mergeLabels(toValue(options.labels), inherited?.value)
    const locale = toValue(options.locale)
    return locale === undefined ? merged : { ...merged, locale }
  })
  // A string computed: rewording a label must not wake the sort.
  const localeOf = computed(() => labels.value.locale)
  // Likewise a string computed: rewording another key must not rebuild the bands.
  const blankGroupOf = computed(() => labels.value.blankGroup)

  /** Each reactive option, read through one place: a value, a ref or a getter. */
  const columnsOf = (): ColumnDef<TRow>[] => toValue(options.columns)
  const sourceOf = (): DataSource<TRow> => toValue(options.source)
  const columnGroupsOf = (): ColumnGroupDef[] | undefined => toValue(options.columnGroups)
  const virtualOf = (): boolean => toValue(options.virtual) ?? false
  const renderedRowIdsOf = (): RowId[] | undefined => toValue(options.renderedRowIds)
  const siblingCountOf = (): number | undefined => toValue(options.siblingCount)
  const groupModeOf = (): GroupMode | undefined => toValue(options.groupMode)
  const editingOf = (): UseRowEditing<TRow> | undefined => toValue(options.editing)
  const selectableOf = (): boolean | SelectionMode => toValue(options.selectable) ?? false
  const cursorEnabled = (): boolean => toValue(options.cellCursor) ?? false
  const reorderable = (): boolean => toValue(options.reorderable) ?? true

  // Every built-in source is bound to a `query` before `useTable` runs, so a
  // state minted here is one no source reads.
  if (!options.state) {
    devWarn(
      'useTable: no `state` was passed, so it built its own, and no data source reads it. Sorting, filtering, search and paging will change the headers but not the rows. Build the state with useTableState(), hand its `query` to the source, and pass the same state here.',
    )
  }
  const state =
    options.state ??
    useTableState({ pageSize: options.pageSize, initialGroupBy: options.initialGroupBy })

  /*
   * Virtual mode, in its entirety, as far as `core/` is concerned.
   *
   * Writing the page size rather than adding a second row path is what keeps
   * `query.pageSize` truthful — a URL-synced query still describes what was
   * asked for — and what keeps `source.rows` the one list every composable
   * below reads. The alternative, feeding the renderer from `filteredRows`,
   * would make `displayRows` mean one thing to the markup and another to the
   * cursor and the selection.
   *
   * `setPageSize` returns early on an unchanged size, which is what stops the
   * `total` dependency here from writing in a loop.
   */
  let correcting = false
  /**
   * Runs a page or size write `useTable` makes itself, which must not move the
   * cursor. The page watcher below reads the flag, because it cannot tell
   * those writes from a caller's.
   */
  function correct(write: () => void): void {
    correcting = true
    try {
      write()
    } finally {
      correcting = false
    }
  }

  let sizeBeforeVirtual: number | undefined
  watch(
    [virtualOf, () => sourceOf().total.value],
    ([on, total]) => {
      if (!on) {
        if (sizeBeforeVirtual !== undefined) {
          const size = sizeBeforeVirtual
          correct(() => state.setPageSize(size))
        }
        sizeBeforeVirtual = undefined
        return
      }
      /*
       * A total of zero is "nothing to size to", not "size to nothing".
       *
       * A server source starts at `total: 0` and stays there until its first
       * response lands, so this watcher — which is `immediate` — used to fire
       * on mount and write a page size of 1. That is a real query change, so
       * `useServerDataSource` refetched at `pageSize: 1`, and every virtual
       * server-backed table spent one wasted round trip fetching a single row
       * before the real total arrived and sized the page properly. A local
       * source never showed it, knowing its total synchronously.
       *
       * Returning also covers a filter that matches nothing: the page size
       * stays whatever the last non-empty set asked for, which is the size the
       * next non-empty one will most likely want, and there are no rows to
       * window either way.
       */
      if (total <= 0) return

      // Captured on the way in, not on the way out: by then the page size is
      // the dataset's length and the number the caller chose is gone.
      if (sizeBeforeVirtual === undefined) sizeBeforeVirtual = state.pageSize.value
      correct(() => state.setPageSize(total))
      // A server source skips the refetch this resize would cause when its last
      // response already held every row (see useServerDataSource's watch).
    },
    { immediate: true },
  )

  const columns = useColumns<TRow>(
    () => columnsOf(),
    {
      groups: () => columnGroupsOf(),
      sortFor: state.sortFor,
      sortIndexFor: state.sortIndexFor,
      // Same test `ActiveFilters` uses, so the header's funnel and the chip row
      // can never disagree about whether a column is filtered.
      hasFilter: (id) => !isEmptyFilter(state.filters.value[id]),
      initialLayout: options.initialLayout,
      storage: options.storageKey
        ? { key: options.storageKey, fields: options.storageFields }
        : undefined,
    },
  )

  /*
   * A sort naming a column nobody declared sorts by nothing at all: `sortRows`
   * looks the column up to find its accessor and skips a rule it cannot
   * resolve. That is the right behaviour — a typo in restored state or a URL
   * must not break the table — but it is indistinguishable from a sort that
   * simply did not work, which is the kind of thing a reader blames on the
   * library.
   *
   * A watcher rather than a check inside the pipeline, because the pipeline is
   * where this must *not* live: the stages are what the perf invariants count,
   * and the whole `devChecksEnabled()` block folds away in a consumer's
   * production build only if nothing downstream depends on it.
   */
  if (devChecksEnabled()) {
    watchEffect(() => {
      const declared = new Set(columnsOf().map((column) => column.id))
      for (const rule of state.sort.value) {
        if (declared.has(rule.columnId)) continue
        devWarn(
          `Sorting by "${rule.columnId}", which no column declares. The rule is ignored — ` +
            'check the id against the column definitions.',
        )
      }
    })
  }

  /**
   * Applies a drop. Landing on a pinned column adopts that column's pin side —
   * without it, dragging into a pinned region would reorder the column but leave
   * it rendered back in the middle group, since `visible` hoists pins to the
   * edges regardless of order.
   */
  function applyColumnMove(columnId: string, targetId: string, side: DropSide): void {
    const all = columns.all.value
    const dragged = all.find((column) => column.id === columnId)
    const target = all.find((column) => column.id === targetId)
    if (dragged && target && dragged.pinned !== target.pinned) {
      columns.setPinned(columnId, target.pinned)
    }
    columns.moveColumnTo(columnId, targetId, side)
  }

  const columnDnd = useColumnDnd({
    columnIds: () => columns.visible.value.map((column) => column.id),
    move: applyColumnMove,
    canDrag: (columnId) =>
      reorderable() &&
      columns.all.value.find((column) => column.id === columnId)?.reorderable !== false,
  })

  /*
   * A key press stops at the pin boundary instead of adopting the neighbour's
   * pin side as `applyColumnMove` does for a drop. A drop adopts the side
   * because a reorder into a pinned region would otherwise be invisible; a key
   * press has no landing to show, and pinning is an explicit menu action. The
   * guard lives here, not in `useColumnDnd`, because the pinning model is the
   * table's. The stop writes no state at all.
   */
  function moveColumnBy(columnId: string, delta: number): void {
    const visible = columns.visible.value
    const index = visible.findIndex((column) => column.id === columnId)
    const target = visible[index + delta]
    if (index !== -1 && target && target.pinned !== visible[index]!.pinned) return
    columnDnd.moveBy(columnId, delta)
  }
  const dnd: UseColumnDnd = { ...columnDnd, moveBy: moveColumnBy }

  const rows = computed(() => sourceOf().rows.value)

  /**
   * Grouping sits above the source and below the markup: it groups the page the
   * source produced, which is why it works the same for local and server data.
   *
   * `groupCounts` lets a header say "Engineering (240)" rather than
   * "Engineering (12 of them on page 3)". A local source counts the rows it
   * holds; server and infinite sources answer it when the fetcher reports
   * `groups`; otherwise the count falls back to the page.
   */
  const grouping = useRowGrouping<TRow>(
    rows,
    () => columnsOf(),
    {
      groupBy: () => state.groupBy.value,
      sort: () => state.sort.value,
      /**
       * True group sizes, but only when the source is the one grouping. Under
       * `'client'` the bands describe the loaded rows and nothing else, so a
       * count reaching past them would contradict what is on screen.
       */
      totals: () =>
        state.groupMode.value === 'server'
          ? sourceOf().groupCounts?.(state.groupBy.value)
          : undefined,
      /** Same gate, same reason: a band's figures must describe the rows under it. */
      aggregates: () =>
        state.groupMode.value === 'server'
          ? sourceOf().groupAggregates?.(state.groupBy.value)
          : undefined,
      collapsedByDefault: options.groupsCollapsed,
      blankLabel: options.blankGroupLabel ?? (() => blankGroupOf.value),
      locale: () => localeOf.value,
    },
  )

  // Written through rather than read at setup, so the option still governs a
  // state the caller built. Left alone when unset, so that state keeps its own.
  watch(
    () => groupModeOf(),
    (mode) => {
      if (mode) state.groupMode.value = mode
    },
    { immediate: true },
  )

  /*
   * `initialGroupBy` is config set where the table is used, so it has to reach a
   * state built elsewhere too — hoisting the query into a store or the URL must
   * not silently drop the grouping the table asked for.
   *
   * Seeding only: a state that already carries a grouping keeps it, because the
   * option is a default and the caller's own state outranks a default. Runs
   * after the mode is settled above, so the seed lands in the home that mode
   * designates rather than relying on the flip to carry it across.
   */
  if (options.state && options.initialGroupBy?.length && state.groupBy.value.length === 0) {
    state.setGroupBy(options.initialGroupBy)
  }

  /**
   * Strict identity, for selection: a wrong id there silently corrupts the
   * selection, so a row with no id and no `getRowId` throws rather than guess.
   */
  function getRowId(row: TRow): RowId {
    return (options.getRowId ?? defaultRowId<TRow>)(row)
  }

  function getRowKey(row: TRow, index: number): RowId {
    if (options.getRowId) return options.getRowId(row)
    return (row as { id?: RowId }).id ?? index
  }

  // The session is built before the table, so the table hands it the identity,
  // source and wording it lacks. `source` goes as a getter so a swapped source
  // is followed, and the watch is sync so no edit can run before it is bound.
  watch(
    () => editingOf(),
    (session, _previous, onCleanup) => {
      if (!session) return
      const binding = {
        getRowId: options.getRowId,
        source: sourceOf,
        labels: () => labels.value,
      }
      bindEditingSession(session, binding)
      // Runs when the session changes and when the scope is disposed: a session
      // that outlives its table goes back to standalone behaviour instead of
      // holding the dead table's source and labels.
      onCleanup(() => unbindEditingSession(session, binding))
    },
    { immediate: true, flush: 'sync' },
  )

  /**
   * The cells the cursor walks: the rows actually rendered, in the order they are
   * rendered in, under the columns actually on screen.
   *
   * Not `rows` — grouping bands the page into a different order, so the source's
   * page order and what is on screen are two different lists, and a cursor
   * walking the first would jump about under the user. Narrowing `displayRows`
   * gets a folded band right for nothing as well: its rows are already absent
   * here, so the cursor steps over it rather than into it, and a group header is
   * never a cursor target because it is not a row.
   *
   * `columns.visible` for the same reason: it has already dropped the columns the
   * user hid and the ones a folded header band is withholding.
   */
  const cursorRows = computed(() =>
    grouping.displayRows.value.flatMap((item) => (item.kind === 'row' ? [item.row] : [])),
  )

  // Built unconditionally and gated on the way out: creating it lazily would
  // freeze the answer at setup, so flipping `selectable` on later would render a
  // checkbox column with nothing behind it.
  const rowSelection = useRowSelection<TRow>(rows, () => sourceOf().total.value, {
    mode: () => (selectableOf() === 'single' ? 'single' : 'multiple'),
    getRowId,
    isSelectable: (row) => options.isRowSelectable?.(row) ?? true,
    /*
     * `filteredRows` is optional on `DataSource`, which is exactly the split
     * `selectedRows` wants: only a source holding every row can name the
     * selected ones beyond the current page, and a server source falling back
     * to what is loaded is the honest answer rather than a degraded one.
     * Optional-chained off the source for that reason — the same shape
     * `groupCounts` and `groupAggregates` already have.
     */
    allRows: () => sourceOf().filteredRows?.value,
    rangeRows: cursorRows,
  })

  const selection = computed(() => (selectableOf() === false ? undefined : rowSelection))

  // Built unconditionally and gated on the way out, for the reason the selection
  // is: creating it lazily would freeze the answer at setup, so turning the
  // option on later would render a grid with nothing behind it.
  const cellCursor = useCellCursor<TRow>(cursorRows, columns.visible, {
    getRowId,
    initial: options.initialCursor,
    renderedRowIds: () => renderedRowIdsOf(),
  })

  /*
   * The default start — the first rendered cell — waits for the cursor to be
   * switched on, and deliberately does not go through `useCellCursor`'s
   * `initial`.
   *
   * Two reasons, and the first is a bug the suite caught. Resolving "the first
   * rendered cell" reads every rendered row's identity, and `getRowId` throws for
   * rows carrying no `id` unless the caller supplied one. A table with the cursor
   * off never asked for identities and must not be made to produce them, so the
   * read cannot happen at setup, where `initial` is consumed. The second is the
   * reason the cursor is built unconditionally in the first place: the option can
   * be switched on later, and an answer frozen at setup would leave that table
   * with a cursor starting nowhere.
   *
   * `immediate`, so the ordinary case — the option true from the first render —
   * still seeds on mount; `anchorAt` then does the waiting when the rows have
   * not arrived. Silent, asking for no focus: a ring is a hint about where the
   * arrow keys will start, but a caret nobody asked for is a scroll and a lost
   * keystroke.
   */
  watch(
    cursorEnabled,
    (on) => {
      if (!on || cellCursor.position.value) return
      cellCursor.anchorAt(0)
    },
    { immediate: true },
  )

  /*
   * `autofocusCursor`, and the two things that make it more than one call.
   *
   * `onMounted` rather than setup: the watcher that moves the DOM focus lives in
   * `TableGrid` and is created during *its* setup, which runs after this. A
   * `focusRequests` bump made here at setup is therefore captured as that
   * watcher's starting value and never seen as a change — which would make this
   * silently do nothing against a source that answers immediately and work
   * against one that fetches, the worst of both.
   *
   * And it waits, because a server source has no rows at mount and so no cell to
   * hand the caret to. `tabStop` turning non-null is exactly "there is one now",
   * whether that happens on the first render or three ticks later. One shot
   * either way: the watcher stops itself, so nothing here survives to pull the
   * caret back out of the search box on the re-filter three keystrokes later.
   *
   * `flush: 'post'`, so the cell is in the DOM and the roving tabindex has been
   * patched before anything is focused. Same reason `TableGrid`'s own focus
   * watcher uses it.
   *
   * Lifecycle in a composable, deliberately: this is *table* lifecycle, and the
   * three paragraphs above are about why it cannot be a setup-time call. Moving
   * the hook out would strand them from the code they explain.
   */
  /*
   * Registered only when it was asked for, rather than registered always with
   * the guard inside. The two are identical inside a component — `autofocusCursor`
   * is read once — but `useTable` is meant to be callable outside one, and an
   * `onMounted` with no component instance to attach to draws a Vue warning.
   * A table that never asked to take the caret should not have to hear about a
   * lifecycle hook it does not use.
   */
  if (options.autofocusCursor) onMounted(() => {
    /** Whether there is a cell to hand the caret to at all. */
    const ready = (): boolean => cursorEnabled() && cellCursor.tabStop.value !== null

    // The ordinary case, answered outright rather than through a watcher with
    // `immediate` — which would have to stop a handle it has not been given yet.
    if (ready()) {
      cellCursor.requestFocus()
      return
    }

    const stop = watch(
      ready,
      (isReady) => {
        if (!isReady) return
        stop()
        cellCursor.requestFocus()
      },
      { flush: 'post' },
    )
  })

  const cursor = computed(() => (cursorEnabled() ? cellCursor : undefined))

  /**
   * Where the cursor last sat on the screen, recorded the moment it moves.
   *
   * The page watcher below runs *after* the write that turned the page, and by
   * then a local source already answers for the new page, so `rowOffset` says
   * `-1` and the outgoing rows are gone from every reactive read. A sync
   * watcher on the position keeps the answer from before; the post-flush
   * `rendered` effect further down refreshes it when the rows change under a
   * still cursor. Returning before reading anything when the cursor is off or
   * unplaced keeps a cursor-less table from ever asking `getRowId`.
   */
  let lastPlace: { offset: number; columnId: string; rowIds: readonly RowId[] } | undefined
  watch(
    () => (cursorEnabled() ? cellCursor.position.value : null),
    (position) => {
      if (position === null) {
        // Nowhere to come back to once the cursor is off or unplaced: a stale
        // place would anchor a later page turn at a row nobody was reading.
        lastPlace = undefined
        return
      }
      const offset = cellCursor.rowOffset.value
      if (offset < 0) return
      lastPlace = { offset, columnId: position.columnId, rowIds: cellCursor.rowIds.value }
    },
    { flush: 'sync' },
  )

  /**
   * Where the cursor sat on the screen at the end of the last render, or
   * `undefined` when it sat nowhere a person could see.
   *
   * A position is an identity everywhere else in the table; this is the one
   * place that also needs the *offset*, and needs it from before the change
   * that is about to read it. The watcher below runs before the render, so by
   * the time it asks, `rowOffset` and `rowIds` have already been recomputed
   * against the new query — the rows the user was looking at are gone from
   * every reactive read. Recording them as they leave the screen is what makes
   * "the same place on the screen" answerable at all.
   *
   * `flush: 'post'` is the whole point: post is "what is on screen now".
   *
   * `watchEffect` rather than a watcher over the rows, because the offset moves
   * for two different reasons — the rows changed under the cursor, or the person
   * moved the cursor — and only an effect tracks both without listing them. It
   * also records the first render, which a watcher without `immediate` misses
   * and one with it runs too early.
   *
   * It returns before reading anything when there is no cursor. A table with the
   * cursor switched off must never be made to ask `getRowId` for identities its
   * rows may not carry — the same rule the `anchorAt(0)` seeding above obeys,
   * and here it matters more, because an effect is eager where that one waits to
   * be asked.
   */
  let rendered: { offset: number; columnId: string; rowIds: readonly RowId[] } | undefined
  watchEffect(
    () => {
      if (!cursorEnabled() || cellCursor.position.value === null) return
      const offset = cellCursor.rowOffset.value
      const columnId = cellCursor.columnId.value
      // Not "no rows" but "the cursor is on none of them": it names a row this
      // page does not hold, mid-anchor or after a filter took it away. There is
      // no visible place to keep, and overwriting the last one that *was*
      // visible with a `-1` would lose the offset the next change wants.
      if (offset < 0 || columnId === undefined) return
      rendered = { offset, columnId, rowIds: cellCursor.rowIds.value }
      lastPlace = rendered
    },
    { flush: 'post' },
  )

  /*
   * A change to the query's *shape* keeps the cursor where it is on the screen:
   * same offset down the rendered rows, same column.
   *
   * Every one of these four resets the table to page 1 — a sort and a filter
   * because page 7 of a 3-page result is empty, a search because it is a filter
   * by another name. So the row the cursor names is routinely not on the page
   * that comes back, and left alone the ring vanishes, `tabStop` falls back to
   * the first cell, and the focused cell leaves the document. That is the same
   * failure the page watcher below exists to prevent, arrived at by a different route, and
   * it gets the same answer.
   *
   * Silent — no `focus` flag — and that is not a hedge, it is the rule. These
   * changes are typed into a search box and clicked on a header button, both of
   * which must keep the caret: a focus request here would take it out of the box
   * on every keystroke, and off the sort button before a second Enter could
   * reverse the direction. `TableGrid` then focuses the new cell only if the
   * caret was already on one, which is exactly the keyboard user who wants to be
   * carried along.
   *
   * `rendered` is read rather than the cursor, because this runs before the
   * render and the cursor already answers about the new rows — see above.
   *
   * With nothing to keep, the old behaviour: drop an anchor still waiting. A
   * page whose fetch never arrives leaves one armed, and the next rows to land
   * need not be that page's — a new search produces rows too, and letting the
   * stale anchor resolve there would move the ring for a page turn the user has
   * already given up on. Where there *is* something to keep, `anchorAt` cancels
   * that anchor by replacing it.
   *
   * The four fields are the ones `shapeKey` reads, watched as fields rather
   * than as `state.query`, which is what keeps `page` and `pageSize` out of it:
   * an anchor must survive the page turn that created it.
   */
  const shapeOf = () =>
    [state.sort.value, state.filters.value, state.globalSearch.value, state.groupBy.value] as const
  let settledShape = shapeOf()
  watch(
    [
      () => state.sort.value,
      () => state.filters.value,
      () => state.globalSearch.value,
      () => state.groupBy.value,
    ],
    () => {
      settledShape = shapeOf()
      const keep = cursorEnabled() && cellCursor.position.value !== null ? rendered : undefined
      if (!keep) {
        cellCursor.cancelAnchor()
        return
      }
      // `replacing` for the reason the page watcher names it: a server source goes on
      // rendering the outgoing rows for the whole fetch, and they are not an
      // answer to where the cursor belongs in the result that has not landed.
      cellCursor.anchorAt(keep.offset, keep.columnId, { replacing: keep.rowIds })
    },
    { deep: true },
  )

  /*
   * Every page or page-size change carries the cursor along: same offset down
   * the page, same column, whichever handle made it — `state.setPage`, the
   * pager, or a write to a hoisted query ref.
   *
   * Paging is reading, and the eye is already at a height on the screen. Left
   * alone the cursor keeps naming a row this page does not hold, so the ring
   * vanishes, the tab stop falls back to the first cell and the focused cell is
   * gone from the document — the caret lands on `<body>`. `focus` because the
   * person asked for this move; `replacing` because a server source goes on
   * rendering the outgoing rows for the whole fetch, and `anchorAt` must wait
   * for rows that are not them.
   *
   * Sync, and a watcher rather than a wrapper on the setters, so the caller's
   * own `state` behaves like the one `useTable` returns — it *is* that object —
   * and a page written to an external ref is covered too. The price is that it
   * runs after the write, which is why the offset comes from `lastPlace`.
   *
   * Each return keeps an implicit change silent:
   * - `correcting`: the clamp below and virtual mode's page size are
   *   `useTable`'s own writes;
   * - a changed sort, filter, search or grouping: the page-1 reset of a new
   *   query shape, which the shape watcher below owns, silently, so typing in
   *   the search box keeps the caret;
   * - no placed cursor: paging must not give an untouched table a ring, nor
   *   pull the caret into it.
   */
  let burst: { place: typeof lastPlace; focused: boolean } | undefined
  watch(
    [() => state.page.value, () => state.pageSize.value],
    () => {
      if (correcting) return
      const shape = shapeOf()
      if (shape.some((field, i) => field !== settledShape[i])) return
      if (!cursorEnabled() || cellCursor.position.value === null) return
      /*
       * One anchor per synchronous burst of writes, whatever order the fields
       * arrive in. `setPageSize` writes the size and then the page; an external
       * ref's `Object.assign` writes whichever the caller listed first. So the
       * second run of a burst is not skipped but redone from the first run's
       * place — `lastPlace` has already moved to wherever the first landed — and
       * without a second focus request when the first one already made one.
       * Reset on a microtask: everything after it is a new burst. The place is
       * the burst's first, so a cursor move between two writes of one tick
       * (`setPage(2); moveTo(y); setPage(3)`) is not seen by the later write.
       */
      const first = burst === undefined
      if (first) {
        burst = { place: lastPlace, focused: false }
        queueMicrotask(() => {
          burst = undefined
        })
      }
      const place = burst!.place
      const before = cellCursor.focusRequests.value
      cellCursor.anchorAt(place?.offset ?? 0, place?.columnId ?? cellCursor.columnId.value, {
        focus: !burst!.focused,
        replacing: place?.rowIds,
      })
      if (cellCursor.focusRequests.value !== before) burst!.focused = true
    },
    { flush: 'sync' },
  )

  const pagination = usePagination(
    () => state.page.value,
    // The pager's page size, not `state.pageSize`, so the query stays what was
    // asked for and the source still ignores it. `Math.max(1, …)` covers the 0 a
    // server source reports before its first answer.
    () =>
      sourceOf().ownsPaging
        ? Math.max(1, sourceOf().total.value)
        : state.pageSize.value,
    () => sourceOf().total.value,
    { siblingCount: () => siblingCountOf(), onChange: state.setPage },
  )

  /*
   * The pager clamps only what it displays and the local source only its slice,
   * so a restored or refreshed page past the end of a shrunken server result
   * used to ask for a page that does not exist and render nothing under
   * "21-25 of 25". Written inside `correct`: this is an
   * implicit correction, like the page-1 reset on a new filter, and must not
   * re-anchor the cursor. `total > 0` because a server source reports 0 before
   * its first answer and after a failure, which is "unknown", not "one page".
   * A page write redoes no filter or sort.
   */
  watch(
    [() => state.page.value, pagination.pageCount, () => sourceOf().total.value],
    ([page, count, total]) => {
      if (total > 0 && page > count) correct(() => state.setPage(count))
    },
    { immediate: true },
  )

  /**
   * The header, row by row.
   *
   * Derived rather than put on the context: a folded band has already taken its
   * columns out of `columns.visible`, so this describes whatever list survives
   * and needs no collapse state of its own. `buildHeaderRows` is exported from
   * core, so a hand-assembled table reaches the same answer without a context.
   */
  const headerRows = computed(() =>
    buildHeaderRows(columns.visible.value, columnGroupsOf()),
  )

  function getCellValue(row: TRow, column: ColumnDef<TRow>): unknown {
    return readValue(row, column)
  }

  /*
   * Delegated to `cellText` rather than spelled out here, so the text a cell
   * renders and the text `toDelimited` writes into an exported file are one
   * definition. Two copies of these four lines would agree today and diverge
   * the first time either grows a case.
   */
  function getCellText(row: TRow, column: ColumnDef<TRow>): string {
    return cellText(row, column)
  }

  return {
    labels,
    state,
    columns,
    // A getter, so swapping the source (local ⇄ server) reaches everyone holding
    // the context rather than only the pieces that read it reactively.
    get source() {
      return sourceOf()
    },
    selection,
    rowSelection,
    pagination,
    dnd,
    grouping,
    // A getter, for the reason `source` is one: swapping the session must reach
    // everyone holding the context, not only what reads it reactively.
    get editing() {
      return editingOf()
    },
    rows,
    displayRows: grouping.displayRows,
    visibleColumns: columns.visible,
    columnDefs: computed(() => columnsOf()),
    headerRows,
    cursor,
    cellCursor,
    getRowId,
    getRowKey,
    getCellValue,
    getCellText,
  }
}
