import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef, toValue } from 'vue'
import { useTable, type UseTableOptions } from '../src/core/useTable'
import { ru } from '../src/locales'
import type { TableLabels } from '../src/core/labels'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useInfiniteDataSource } from '../src/core/useInfiniteDataSource'
import { useServerDataSource } from '../src/core/useServerDataSource'
import { createQueryState, useTableState } from '../src/core/useTableState'
import type { ColumnDef, DataSource } from '../src/core/types'
import { useRowEditing, type RowChange, type UseRowEditingOptions } from '../src/core/useRowEditing'
import { valuesFilter } from '../src/core/filters/model'
import { people, personColumns, personColumnGroups, groupedPersonColumns, type Person } from './fixtures'

/**
 * The point of these: none of them mount anything.
 *
 * All of this wiring used to live inside `TableRoot.vue`, where the only way to
 * ask it a question was to render a component and read the DOM back. The rules
 * below are about state, not markup, and this is what they cost to check now.
 */
function setup(options: Partial<UseTableOptions<Person>> = {}) {
  const scope = effectScope()
  const table = scope.run(() => {
    const state = options.state ?? useTableState({ pageSize: 3 })
    const columns = options.columns ?? (() => personColumns)
    const source = useLocalDataSource<Person>(shallowRef(people), toValue(columns), state.query, {
      debounceMs: 0,
    })
    return useTable<Person>({ columns, source: () => source, ...options, state })
  })!
  return { table, dispose: () => scope.stop() }
}

describe('useTable locale', () => {
  const ru = { locale: 'ru-RU' }

  it('takes the labels locale, outranked by the option', () => {
    const a = setup({ labels: () => ru })
    expect(a.table.labels.value.locale).toBe('ru-RU')
    a.dispose()
    const b = setup({ labels: () => ru, locale: () => 'en-US' })
    expect(b.table.labels.value.locale).toBe('en-US')
    b.dispose()
    const c = setup()
    expect(c.table.labels.value.locale).toBeUndefined()
    c.dispose()
  })
})

describe('useTable options take a value, a ref or a getter', () => {
  it('follows a ref for labels and locale', () => {
    const labels = shallowRef<Partial<TableLabels> | undefined>({ noRows: 'X' })
    const locale = ref('ru-RU')
    const { table } = setup({ labels, locale })
    expect(table.labels.value.noRows).toBe('X')
    expect(table.labels.value.locale).toBe('ru-RU')
    labels.value = { noRows: 'Y' }
    locale.value = 'en-US'
    expect(table.labels.value.noRows).toBe('Y')
    expect(table.labels.value.locale).toBe('en-US')
  })

  it('takes plain values', () => {
    const { table } = setup({ columns: personColumns, selectable: true, cellCursor: true })
    expect(table.selection.value).toBeDefined()
    expect(table.cursor.value).toBeDefined()
    expect(table.visibleColumns.value).toHaveLength(personColumns.length)
  })

  it('follows a source ref', async () => {
    const state = useTableState({ pageSize: 3 })
    const scope = effectScope()
    const make = (rows: Person[]) =>
      scope.run(() =>
        useLocalDataSource<Person>(shallowRef(rows), personColumns, state.query, { debounceMs: 0 }),
      )!
    const sourceA = make(people.slice(0, 3))
    const sourceB = make(people.slice(3, 5))
    const source = shallowRef(sourceA)
    const { table, dispose } = setup({ state, source })
    expect(table.rows.value.map((r) => r.id)).toEqual(people.slice(0, 3).map((r) => r.id))
    source.value = sourceB
    await nextTick()
    expect(table.source).toBe(sourceB)
    expect(table.rows.value.map((r) => r.id)).toEqual(people.slice(3, 5).map((r) => r.id))
    dispose()
    scope.stop()
  })
})

describe('useTable blank group label', () => {
  const groups = (table: ReturnType<typeof setup>['table']) =>
    table.displayRows.value.flatMap((item) => (item.kind === 'group' ? [item.group] : []))

  it('relabels the blank band on a labels switch, keys unchanged', () => {
    const words = shallowRef<Partial<TableLabels> | undefined>(undefined)
    const { table, dispose } = setup({
      state: useTableState({ pageSize: 100, initialGroupBy: ['department'] }),
      labels: () => words.value,
    })
    const before = groups(table)
    expect(before.map((group) => group.label)).toContain('Blank')

    words.value = ru
    const after = groups(table)
    expect(after.map((group) => group.label)).toContain('Пусто')
    expect(after.map((group) => group.label)).not.toContain('Blank')
    expect(after.map((group) => group.key)).toEqual(before.map((group) => group.key))
    dispose()
  })

  it('keeps blankGroupLabel across the switch', () => {
    const words = shallowRef<Partial<TableLabels> | undefined>(undefined)
    const { table, dispose } = setup({
      state: useTableState({ pageSize: 100, initialGroupBy: ['department'] }),
      labels: () => words.value,
      blankGroupLabel: 'None',
    })
    expect(groups(table).map((group) => group.label)).toContain('None')
    words.value = ru
    expect(groups(table).map((group) => group.label)).toContain('None')
    dispose()
  })
})

describe('useTable without a component', () => {
  it('gives a source that owns its paging a one-page pager', async () => {
    const scope = effectScope()
    const { table, source } = scope.run(() => {
      const state = useTableState({ pageSize: 10 })
      const source = useInfiniteDataSource<Person>(
        async () => ({ rows: people, total: 250 }),
        state.query,
      )
      const table = useTable<Person>({ columns: () => personColumns, source: () => source, state })
      return { table, source }
    })!
    await vi.waitFor(() => expect(source.total.value).toBe(250))

    expect(table.pagination.pageCount.value).toBe(1)
    scope.stop()
  })

  it('assembles a context from nothing but options', () => {
    const { table, dispose } = setup()

    expect(table.rows.value.length).toBe(3)
    expect(table.visibleColumns.value.map((column) => column.id)).toEqual([
      'name',
      'department',
      'salary',
      'hiredAt',
      'active',
    ])
    expect(table.pagination.pageCount.value).toBe(3)
    expect(table.getCellText(table.rows.value[0]!, table.columnDefs.value[0]!)).toBe('Ada Lovelace')
    dispose()
  })

  // Both were built unconditionally inside TableRoot and gated on the way out,
  // so that flipping the option on later finds something already behind it.
  it('builds selection and the cursor even when neither was asked for', () => {
    const { table, dispose } = setup()

    expect(table.selection.value).toBeUndefined()
    expect(table.cursor.value).toBeUndefined()
    // ...but the ungated ones exist, which is what makes the flip work.
    expect(table.rowSelection).toBeDefined()
    expect(table.cellCursor).toBeDefined()
    dispose()
  })

  it('reveals selection the moment the option turns on', () => {
    const selectable = shallowRef<boolean>(false)
    const { table, dispose } = setup({ selectable: () => selectable.value })

    expect(table.selection.value).toBeUndefined()
    selectable.value = true
    expect(table.selection.value).toBe(table.rowSelection)
    dispose()
  })
})

describe('useTable grouping options', () => {
  it('writes groupMode through to a state built elsewhere', () => {
    const state = useTableState({ pageSize: 3 })
    const { table, dispose } = setup({ state, groupMode: () => 'server' })

    expect(table.state.groupMode.value).toBe('server')
    dispose()
  })

  // The option is a default, and a caller's own state outranks a default.
  it('seeds initialGroupBy into a supplied state that carries no grouping', () => {
    const state = useTableState({ pageSize: 3 })
    const { table, dispose } = setup({ state, initialGroupBy: ['department'] })

    expect(table.state.groupBy.value).toEqual(['department'])
    dispose()
  })

  it('leaves a supplied state that already carries a grouping alone', () => {
    const state = useTableState({ pageSize: 3 })
    state.setGroupBy(['active'])
    const { table, dispose } = setup({ state, initialGroupBy: ['department'] })

    expect(table.state.groupBy.value).toEqual(['active'])
    dispose()
  })

  it('bands the loaded rows once a grouping is set', () => {
    const state = useTableState({ pageSize: 100 })
    const { table, dispose } = setup({ state, initialGroupBy: ['department'] })

    const kinds = table.displayRows.value.map((item) => item.kind)
    expect(kinds).toContain('group')
    dispose()
  })

  it('a shift-click range selects the display rows between the two clicks', () => {
    const state = useTableState({ pageSize: 100 })
    const { table, dispose } = setup({
      state,
      initialGroupBy: ['active'],
      selectable: () => 'multiple',
    })
    const display = table.displayRows.value.flatMap((item) =>
      item.kind === 'row' ? [item.row] : [],
    )
    const a = display[1]!
    const b = display[3]!
    table.rowSelection.toggle(a)
    table.rowSelection.toggleRange(b)

    const expected = display.slice(1, 4).map((row) => row.id)
    expect(table.rowSelection.selectedIds.value.slice().sort()).toEqual(expected.slice().sort())
    // A source row between a and b in `people` order but outside the display range.
    const lo = people.indexOf(a)
    const hi = people.indexOf(b)
    const between = people.slice(Math.min(lo, hi) + 1, Math.max(lo, hi)).filter((row) => !expected.includes(row.id))
    expect(between.length).toBeGreaterThan(0)
    for (const row of between) expect(table.rowSelection.isSelected(row)).toBe(false)
    dispose()
  })
})

describe('useTable row identity', () => {
  it('getRowId refuses to guess, getRowKey falls back to the index', () => {
    const anonymous = [{ name: 'no id' }] as unknown as Person[]
    const { table, dispose } = setup({ columns: () => personColumns })

    expect(() => table.getRowId(anonymous[0]!)).toThrow()
    // A missing id is a rendering inconvenience, not a reason to blow up.
    expect(table.getRowKey(anonymous[0]!, 7)).toBe(7)
    dispose()
  })

  it('honours a supplied getRowId in both', () => {
    const getRowId = (row: Person) => `p${row.id}`
    const { table, dispose } = setup({ getRowId })

    expect(table.getRowId(people[0]!)).toBe('p1')
    expect(table.getRowKey(people[0]!, 7)).toBe('p1')
    dispose()
  })
})

describe('useTable over a hand-rolled source that declares filteredRows', () => {
  it('names selected rows beyond the page', () => {
    const scope = effectScope()
    const table = scope.run(() => {
      const state = useTableState({ pageSize: 3 })
      const source = {
        rows: shallowRef(people.slice(0, 3)),
        filteredRows: shallowRef(people),
        total: shallowRef(people.length),
        loading: shallowRef(false),
        error: shallowRef(null),
        refresh: () => {},
        facets: () => Promise.resolve([]),
        remote: false,
      } satisfies DataSource<Person>
      return useTable<Person>({
        columns: () => personColumns,
        source: () => source,
        selectable: () => 'multiple',
        state,
      })
    })!
    const selection = table.selection.value!
    selection.selectAllMatching()
    expect(selection.selectedRows.value).toHaveLength(people.length)
    scope.stop()
  })
})

describe('useTable column layout', () => {
  it('drops a folded band out of the visible columns and the header rows', () => {
    const { table, dispose } = setup({
      columns: () => groupedPersonColumns,
      columnGroups: () => personColumnGroups,
    })

    expect(table.headerRows.value.length).toBeGreaterThan(1)
    expect(table.visibleColumns.value.map((column) => column.id)).toContain('department')

    // `identity` holds name + department and names no `collapseTo`, so folding
    // it keeps the first member and withholds the rest. (`money` holds only
    // `salary` and collapses *to* it, so folding that one withholds nothing —
    // which is correct, and is why it is not the band under test here.)
    table.columns.toggleGroup('identity', true)
    expect(table.visibleColumns.value.map((column) => column.id)).toContain('name')
    expect(table.visibleColumns.value.map((column) => column.id)).not.toContain('department')
    dispose()
  })

  // `grouping` and `dnd` are optional on TableContext because a hand-built one
  // may omit them; useTable always builds both.
  it('always builds grouping and dnd', () => {
    const { table, dispose } = setup()

    expect(table.grouping).toBeDefined()
    expect(table.dnd).toBeDefined()
    dispose()
  })
})

/**
 * `virtual` sizes the page to the dataset, which means reading a total off the
 * source — and a *server* source does not have one yet when this composable is
 * first assembled.
 */
describe('useTable in virtual mode, over a source that has not loaded', () => {
  function setupVirtualServer(total: number, shrinkOnSearch = false) {
    const pageSizes: number[] = []
    const scope = effectScope()
    const result = scope.run(() => {
      const state = useTableState({ pageSize: 20 })
      const source = useServerDataSource<Person>(
        async ({ query }) => {
          pageSizes.push(query.pageSize)
          const matching = shrinkOnSearch && query.globalSearch ? people.slice(0, 3) : people
          const count = shrinkOnSearch ? matching.length : total
          return { rows: matching.slice(0, query.pageSize), total: count }
        },
        state.query,
        { debounceMs: 0 },
      )
      useTable<Person>({
        columns: () => personColumns,
        source: () => source,
        state,
        virtual: () => true,
      })
      return { state, source }
    })!
    return { ...result, pageSizes, dispose: () => scope.stop() }
  }

  it('never sizes the page to a total the source has not reported yet', async () => {
    const { state, source, pageSizes, dispose } = setupVirtualServer(people.length)

    await vi.waitFor(() => expect(state.pageSize.value).toBe(people.length))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    // The bug this guards: the watcher is `immediate`, a server source reports
    // `total: 0` until its first response lands, and sizing to that wrote a
    // page size of 1 — a real query change, so the source spent a whole round
    // trip fetching a single row before the true total arrived.
    expect(pageSizes).not.toContain(1)
    // With 7 people and a first page size of 20 the first response already
    // holds every row, so the resize to the dataset asks for nothing new and
    // the source skips it. Nothing else is fetched.
    expect(pageSizes).toEqual([20])
    dispose()
  })

  it('costs one fetch when a filter shrinks the total', async () => {
    const { state, source, pageSizes, dispose } = setupVirtualServer(people.length, true)
    await vi.waitFor(() => expect(state.pageSize.value).toBe(people.length))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    const before = pageSizes.length

    state.setSearch('x')
    await vi.waitFor(() => expect(state.pageSize.value).toBe(3))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    await nextTick()

    // The fetch for the filter itself, at the old page size. The resize to the
    // new total of 3 must not fetch the same three rows again.
    expect(pageSizes.slice(before)).toEqual([people.length])
    dispose()
  })

  it('leaves the page size alone when a filter matches nothing', async () => {
    const { state, pageSizes, dispose } = setupVirtualServer(0)

    await vi.waitFor(() => expect(pageSizes.length).toBeGreaterThan(0))
    await nextTick()

    // An empty result has no size to window to, and re-sizing to 1 would cost
    // another fetch to learn what it already knows: there is nothing to show.
    expect(state.pageSize.value).toBe(20)
    expect(pageSizes).toEqual([20])
    dispose()
  })
})

/**
 * The cursor across a page turn on a *server* source.
 *
 * Every other page-turn test in the suite is local, and a local source is
 * immune to what these cover: its rows are a computed, so the new page is
 * already readable in the tick the page was written. A remote one is still
 * rendering the outgoing page then — for the whole fetch, with
 * `keepPreviousData` — and re-anchoring against it puts the ring on a row that
 * is about to leave the document.
 */
describe('useTable over a server source, turning the page', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    // A rejection nobody has attached a handler to yet is still a rejection as
    // far as the runner is concerned.
    promise.catch(() => {})
    return { promise, resolve, reject }
  }

  function setupServer(options: { keepPreviousData?: boolean } = {}) {
    const pending: ReturnType<typeof deferred<{ rows: Person[]; total: number }>>[] = []
    const scope = effectScope()
    const result = scope.run(() => {
      const state = useTableState({ pageSize: 3 })
      const source = useServerDataSource<Person>(
        () => {
          const next = deferred<{ rows: Person[]; total: number }>()
          pending.push(next)
          return next.promise
        },
        state.query,
        { debounceMs: 0, ...options },
      )
      const table = useTable<Person>({
        columns: () => personColumns,
        source: () => source,
        state,
        cellCursor: () => true,
      })
      return { state, source, table }
    })!
    /** Answers the oldest unanswered request with a page of `people`. */
    const land = async (from: number, to: number) => {
      pending.shift()!.resolve({ rows: people.slice(from, to), total: people.length })
      await vi.waitFor(() => expect(result.source.rows.value.length).toBe(to - from))
      await nextTick()
    }
    return { ...result, pending, land, dispose: () => scope.stop() }
  }

  it('keeps the cursor on the page it can see until the next one arrives', async () => {
    const { table, land, dispose } = setupServer()
    await land(0, 3)

    table.cellCursor.moveTo({ rowId: 2, columnId: 'salary' })
    const requests = table.cellCursor.focusRequests.value

    table.state.setPage(2)
    await nextTick()
    // Mid-flight. The old page is still what is rendered, so the ring stays on
    // the row the user was reading — and no focus is asked for, because moving
    // the caret now would move it to a cell that is about to leave.
    expect(table.cellCursor.position.value).toEqual({ rowId: 2, columnId: 'salary' })
    expect(table.cellCursor.focusRequests.value).toBe(requests)

    await land(3, 6)
    // Second row of the new page, same column — what the local page turn does.
    expect(table.cellCursor.position.value).toEqual({ rowId: 5, columnId: 'salary' })
    expect(table.cellCursor.focusRequests.value).toBe(requests + 1)
    dispose()
  })

  it('lands on the new page when the old rows are cleared first', async () => {
    const { table, land, dispose } = setupServer({ keepPreviousData: false })
    await land(0, 3)

    table.cellCursor.moveTo({ rowId: 2, columnId: 'salary' })
    table.state.setPage(2)
    await nextTick()
    // The rows went before the replacements came. An empty list is not an
    // answer either, so the anchor outlives the interlude.
    expect(table.cellCursor.position.value).toEqual({ rowId: 2, columnId: 'salary' })

    await land(3, 6)
    expect(table.cellCursor.position.value).toEqual({ rowId: 5, columnId: 'salary' })
    dispose()
  })

  it('leaves the cursor where it validly is when the page never arrives', async () => {
    const { table, pending, land, dispose } = setupServer()
    await land(0, 3)

    table.cellCursor.moveTo({ rowId: 2, columnId: 'salary' })
    const requests = table.cellCursor.focusRequests.value

    pending.shift() // the request the mount made, already answered
    table.state.setPage(2)
    await nextTick()
    pending[pending.length - 1]!.reject(new Error('nope'))
    await nextTick()

    // The rows never changed, so the row the cursor names is still on screen.
    // Clearing it would cost the user their place over someone else's outage.
    expect(table.cellCursor.position.value).toEqual({ rowId: 2, columnId: 'salary' })
    expect(table.cellCursor.focusRequests.value).toBe(requests)
    dispose()
  })

  it('does not fire an abandoned anchor at the rows a new search brings back', async () => {
    const { state, table, pending, land, dispose } = setupServer()
    await land(0, 3)

    table.cellCursor.moveTo({ rowId: 2, columnId: 'salary' })
    const requests = table.cellCursor.focusRequests.value

    pending.shift()
    table.state.setPage(2)
    await nextTick()
    pending[pending.length - 1]!.reject(new Error('nope'))
    await nextTick()

    // The user gave up on that page and typed in the search box instead. Those
    // results are not the page that was asked for, and grabbing the caret out
    // of the box they are still typing in is exactly what the implicit resets
    // are kept out of `turnPage` to avoid.
    state.setSearch('a')
    await nextTick()
    await land(3, 6)

    expect(table.cellCursor.focusRequests.value).toBe(requests)
    dispose()
  })

  it('holds the ring on the page it can see when the sort changes', async () => {
    const { state, table, land, dispose } = setupServer()
    await land(0, 3)

    table.cellCursor.moveTo({ rowId: 2, columnId: 'salary' })
    await nextTick()
    const requests = table.cellCursor.focusRequests.value

    state.setSort('name', 'asc')
    await nextTick()

    // Mid-flight, and the outgoing page is what is still rendered. Moving the
    // ring to the second row of *that* would put it on a row about to leave.
    expect(table.cellCursor.position.value).toEqual({ rowId: 2, columnId: 'salary' })

    await land(3, 6)
    // Second row of the page that landed, same column — and still no focus
    // asked for, because the sort was a header click that keeps the caret.
    expect(table.cellCursor.position.value).toEqual({ rowId: 5, columnId: 'salary' })
    expect(table.cellCursor.focusRequests.value).toBe(requests)
    dispose()
  })
})

/**
 * The cursor across a change to the query's *shape*.
 *
 * A sort, a filter, a search and a delegated grouping all reset the table to
 * page 1, so between them they are how the cursor's row leaves the screen
 * without anybody turning a page. The rule is the one a page turn already
 * follows — same offset down the rendered rows, same column — and the rest of
 * these are about what it must *not* do while following it.
 */
describe('useTable across a query-shape change', () => {
  function setupCursor(pageSize = 3) {
    const state = useTableState({ pageSize })
    const { table, dispose } = setup({ state, cellCursor: () => true })
    return { state, table, dispose }
  }

  /** Ids of the rows the cursor is walking, for a test that wants the order. */
  const walked = (table: ReturnType<typeof setupCursor>['table']) => [...table.cellCursor.rowIds.value]

  it('keeps the cursor at the same offset when the sort changes', async () => {
    const { state, table, dispose } = setupCursor()
    await nextTick()

    table.cellCursor.moveTo({ rowId: 2, columnId: 'salary' })
    await nextTick()
    const requests = table.cellCursor.focusRequests.value

    state.setSort('name', 'asc')
    await nextTick()

    // Ada, Alan, Barbara: the second row of the new order, not the row that
    // was second before it.
    expect(walked(table)).toEqual([1, 3, 7])
    expect(table.cellCursor.position.value).toEqual({ rowId: 3, columnId: 'salary' })
    // Silent. The sort came from a header button that must keep the caret, and
    // `TableGrid` moves the focus itself when it was already on a cell.
    expect(table.cellCursor.focusRequests.value).toBe(requests)
    dispose()
  })

  it('clamps to the last row when the result set is shorter than the offset', async () => {
    const { state, table, dispose } = setupCursor()
    await nextTick()

    table.cellCursor.moveTo({ rowId: 3, columnId: 'name' })
    await nextTick()

    state.setSearch('Item')
    await nextTick()

    // Two rows match, and the cursor was on the third. The nearest row it can
    // have is the last one.
    expect(walked(table)).toEqual([5, 6])
    expect(table.cellCursor.position.value).toEqual({ rowId: 6, columnId: 'name' })
    dispose()
  })

  it('follows a filter the same way it follows a sort', async () => {
    const { state, table, dispose } = setupCursor()
    await nextTick()

    table.cellCursor.moveTo({ rowId: 1, columnId: 'department' })
    await nextTick()

    state.setFilter('department', valuesFilter(['Research']))
    await nextTick()

    expect(table.cellCursor.position.value).toEqual({ rowId: 3, columnId: 'department' })
    dispose()
  })

  it('follows a grouping that only reorders the page', async () => {
    const { state, table, dispose } = setupCursor(4)
    await nextTick()

    table.cellCursor.moveTo({ rowId: 2, columnId: 'name' })
    await nextTick()

    // Grouping bands the same four rows into a different order rather than
    // fetching different ones, and the cursor keeps the place on the screen
    // rather than the row that used to be there.
    state.setGroupBy(['active'])
    await nextTick()

    expect(walked(table)).toEqual([3, 1, 2, 4])
    expect(table.cellCursor.position.value).toEqual({ rowId: 1, columnId: 'name' })
    dispose()
  })

  it('falls back to the first column when the named one has gone', async () => {
    const { state, table, dispose } = setupCursor()
    await nextTick()

    table.cellCursor.moveTo({ rowId: 2, columnId: 'salary' })
    await nextTick()

    table.columns.toggleVisibility('salary', false)
    state.setSort('name', 'asc')
    await nextTick()

    expect(table.cellCursor.position.value).toEqual({ rowId: 3, columnId: 'name' })
    dispose()
  })

  it('leaves a cursor nobody has placed unplaced', async () => {
    const state = useTableState({ pageSize: 3 })
    const cellCursor = shallowRef(false)
    const { table, dispose } = setup({ state, cellCursor: () => cellCursor.value })
    await nextTick()

    state.setSort('name', 'asc')
    await nextTick()

    // The seeding `anchorAt(0)` waits on the option, so a table with the cursor
    // off has no position — and a sort must not hand it one.
    expect(table.cellCursor.position.value).toBeNull()
    dispose()
  })

  it('asks no identity of rows a table with the cursor off never promised', async () => {
    const scope = effectScope()
    const rows = shallowRef([{ name: 'Ada' }, { name: 'Grace' }])
    const columns = () => [{ id: 'name', header: 'Name' }]
    const result = scope.run(() => {
      const state = useTableState({ pageSize: 3 })
      const source = useLocalDataSource(rows, columns(), state.query, { debounceMs: 0 })
      const table = useTable({ columns, source: () => source, state })
      return { state, table }
    })!
    await nextTick()

    // `defaultRowId` throws on a row carrying no `id`. Recording where the
    // cursor sits reads every rendered row's identity, so the recorder has to
    // stay out of a table that never asked for a cursor.
    expect(() => {
      result.state.setSort('name', 'asc')
    }).not.toThrow()
    await nextTick()
    expect(result.table.rows.value.map((row) => row.name)).toEqual(['Ada', 'Grace'])
    scope.stop()
  })
})

describe('useTable hands back the caller\'s state', () => {
  function placed() {
    const state = useTableState({ pageSize: 3 })
    const { table, dispose } = setup({ state, cellCursor: () => true })
    return { state, table, dispose }
  }

  it('returns the very object it was given', () => {
    const { state, table, dispose } = placed()
    expect(table.state).toBe(state)
    dispose()
  })

  it('carries the cursor on the caller\'s own setPage', async () => {
    const { state, table, dispose } = placed()
    await nextTick()
    table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
    const requests = table.cellCursor.focusRequests.value

    state.setPage(2)

    expect(table.cellCursor.position.value).toEqual({ rowId: people[4]!.id, columnId: 'salary' })
    expect(table.cellCursor.focusRequests.value).toBe(requests + 1)
    dispose()
  })

  it('carries the cursor on a page written to a hoisted query', async () => {
    const external = ref(createQueryState({ pageSize: 3 }))
    const state = useTableState({ state: external })
    const { table, dispose } = setup({ state, cellCursor: () => true })
    await nextTick()
    table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
    const requests = table.cellCursor.focusRequests.value

    external.value = { ...external.value, page: 2 }

    expect(table.cellCursor.position.value).toEqual({ rowId: people[4]!.id, columnId: 'salary' })
    expect(table.cellCursor.focusRequests.value).toBe(requests + 1)
    dispose()
  })

  it('anchors once for a page-size change, from the same offset', async () => {
    const { state, table, dispose } = placed()
    await nextTick()
    table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
    state.setPage(2)
    await nextTick()
    const requests = table.cellCursor.focusRequests.value

    state.setPageSize(4)

    expect(table.cellCursor.position.value).toEqual({ rowId: people[1]!.id, columnId: 'salary' })
    expect(table.cellCursor.focusRequests.value).toBe(requests + 1)
    dispose()
  })

  describe('anchors once for a write to a hoisted query, whatever the field order', () => {
    function hoisted() {
      const external = ref(createQueryState({ pageSize: 3 }))
      const state = useTableState({ state: external })
      const { table, dispose } = setup({ state, cellCursor: () => true })
      return { external, state, table, dispose }
    }

    it('a size change that keeps page 2', async () => {
      const { external, table, dispose } = hoisted()
      await nextTick()
      table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
      external.value = { ...external.value, page: 2 }
      await nextTick()
      const requests = table.cellCursor.focusRequests.value

      external.value = { ...external.value, pageSize: 4 }

      expect(table.cellCursor.position.value).toEqual({ rowId: people[5]!.id, columnId: 'salary' })
      expect(table.cellCursor.focusRequests.value).toBe(requests + 1)
      dispose()
    })

    it('page 1 and a new size from page 2', async () => {
      const { external, table, dispose } = hoisted()
      await nextTick()
      table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
      external.value = { ...external.value, page: 2 }
      await nextTick()
      const requests = table.cellCursor.focusRequests.value

      external.value = { ...external.value, page: 1, pageSize: 4 }

      expect(table.cellCursor.position.value).toEqual({ rowId: people[1]!.id, columnId: 'salary' })
      expect(table.cellCursor.focusRequests.value).toBe(requests + 1)
      dispose()
    })
  })

  it('forgets where the cursor sat once it is cleared', async () => {
    const { state, table, dispose } = placed()
    await nextTick()
    table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
    await nextTick()
    table.cellCursor.clear()
    // A row on page 2 while page 1 shows: no offset, so nothing rewrites the
    // place the cursor sat at before the clear.
    table.cellCursor.moveTo({ rowId: people[4]!.id, columnId: 'salary' })

    state.setPage(2)

    expect(table.cellCursor.position.value).toEqual({ rowId: people[3]!.id, columnId: 'salary' })
    dispose()
  })

  describe('stays silent for the implicit changes', () => {
    it('a filter that resets the page', async () => {
      const { state, table, dispose } = placed()
      await nextTick()
      table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
      state.setPage(2)
      await nextTick()
      const requests = table.cellCursor.focusRequests.value

      state.setFilter('department', valuesFilter(['Research']))
      await nextTick()

      expect(table.cellCursor.focusRequests.value).toBe(requests)
      dispose()
    })

    it('a sort and a page write in one tick', async () => {
      const { state, table, dispose } = placed()
      await nextTick()
      table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
      await nextTick()
      const requests = table.cellCursor.focusRequests.value

      state.setSort('name', 'asc')
      state.setPage(2)
      await nextTick()

      expect(table.cellCursor.focusRequests.value).toBe(requests)
      dispose()
    })

    it('virtual mode sizing the page', async () => {
      const on = shallowRef(false)
      const { table, dispose } = setup({
        state: useTableState({ pageSize: 3 }),
        cellCursor: () => true,
        virtual: () => on.value,
      })
      await nextTick()
      table.cellCursor.moveTo({ rowId: people[1]!.id, columnId: 'salary' })
      await nextTick()
      const requests = table.cellCursor.focusRequests.value

      on.value = true
      await nextTick()

      expect(table.cellCursor.focusRequests.value).toBe(requests)
      dispose()
    })
  })
})

describe('useTable over a server source whose total shrank under the page', () => {
  it('moves to the last page instead of asking for one past the end', async () => {
    const pages: number[] = []
    const scope = effectScope()
    const { state, source } = scope.run(() => {
      const state = useTableState({ pageSize: 10 })
      state.setPage(9)
      const source = useServerDataSource<Person>(
        async ({ query }) => {
          pages.push(query.page)
          return { rows: query.page <= 3 ? people.slice(0, 3) : [], total: 25 }
        },
        state.query,
        { debounceMs: 0 },
      )
      useTable<Person>({ columns: () => personColumns, source: () => source, state })
      return { state, source }
    })!

    await vi.waitFor(() => expect(pages.at(-1)).toBe(3))
    await vi.waitFor(() => expect(source.rows.value.length).toBeGreaterThan(0))
    expect(state.page.value).toBe(3)
    scope.stop()
  })
})

describe('useTable over a server source that reports group counts', () => {
  const engineers = people.filter((person) => person.department === 'Engineering')

  function setupGrouped(groupMode: 'client' | 'server') {
    const scope = effectScope()
    const result = scope.run(() => {
      const state = useTableState({ pageSize: 2, groupMode, initialGroupBy: ['department'] })
      const source = useServerDataSource<Person>(
        async () => ({
          rows: engineers,
          total: 5,
          groups: [{ path: ['Engineering'], count: 5 }],
        }),
        state.query,
        { debounceMs: 0 },
      )
      const table = useTable<Person>({
        columns: () => personColumns,
        source: () => source,
        state,
        groupMode: () => groupMode,
      })
      return { source, table }
    })!
    const band = () =>
      result.table.displayRows.value.flatMap((item) =>
        item.kind === 'group' && item.group.label === 'Engineering' ? [item.group] : [],
      )[0]
    return { ...result, band, dispose: () => scope.stop() }
  }

  it("reports the fetcher's count as totalCount under 'server'", async () => {
    const { source, band, dispose } = setupGrouped('server')
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    await nextTick()
    expect(band()!.count).toBe(2)
    expect(band()!.totalCount).toBe(5)
    dispose()
  })

  it("counts the page under 'client'", async () => {
    const { source, band, dispose } = setupGrouped('client')
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    await nextTick()
    expect(band()!.totalCount).toBe(2)
    dispose()
  })
})

describe('useTable editing session', () => {
  type Keyed = { key: number; name: string }
  const keyed: Keyed[] = [
    { key: 10, name: 'Ada' },
    { key: 20, name: 'Grace' },
  ]
  const keyedColumns: ColumnDef<Keyed>[] = [{ id: 'name', header: 'Name', type: 'text', editable: true }]
  const editableColumns = personColumns.map((c) => (c.id === 'name' ? { ...c, editable: true } : c))

  function build<TRow>(
    rows: TRow[],
    columns: ColumnDef<TRow>[],
    save: (change: RowChange<TRow>) => Promise<TRow | void>,
    tableOptions: Partial<UseTableOptions<TRow>> | ((own: DataSource<TRow>) => Partial<UseTableOptions<TRow>>) = {},
    sessionOptions: Partial<UseRowEditingOptions<TRow>> = {},
  ) {
    const scope = effectScope()
    const result = scope.run(() => {
      const state = useTableState({ pageSize: 3 })
      const source = useLocalDataSource<TRow>(shallowRef(rows), columns, state.query, { debounceMs: 0 })
      const session = useRowEditing(source, columns, { save, ...sessionOptions })
      const table = useTable<TRow>({
        columns: () => columns,
        source: () => source,
        state, editing: () => session,
        ...(typeof tableOptions === 'function' ? tableOptions(source) : tableOptions),
      })
      return { session, table, source }
    })!
    return { ...result, dispose: () => scope.stop() }
  }

  it('returns a session to standalone behaviour once its table scope is disposed', () => {
    const save = vi.fn(async () => {})
    const { session, dispose } = build(keyed, keyedColumns, save, { getRowId: (r) => r.key })
    const row = keyed[0]!
    expect(session.getRowId(row)).toBe(10)

    dispose()

    expect(() => session.getRowId(row)).toThrow('Row has no `id`')
  })

  it('edits rows without an id through the table getRowId', async () => {
    const save = vi.fn(async () => {})
    const { session, dispose } = build(keyed, keyedColumns, save, { getRowId: (r) => r.key })

    const row = keyed[0]!
    session.begin(row, 'name')
    session.setValue(row, keyedColumns[0]!, 'Ada L.')
    expect(session.getRowId(row)).toBe(10)
    expect(await session.commit(row)).toBe(true)
    expect(save).toHaveBeenCalledTimes(1)
    dispose()
  })

  it('refreshes the current source after a save, not the one it was built with', async () => {
    const swapped = shallowRef<DataSource<Person> | undefined>()
    const { session, source, dispose } = build(
      people,
      editableColumns,
      async () => {},
      (own) => ({ source: () => swapped.value ?? own }),
    )
    const next = useLocalDataSource<Person>(shallowRef(people), editableColumns, useTableState().query, { debounceMs: 0 })
    swapped.value = next
    const oldRefresh = vi.spyOn(source, 'refresh')
    const newRefresh = vi.spyOn(next, 'refresh')

    const row = people[0]!
    session.begin(row, 'name')
    session.setValue(row, editableColumns[0]!, 'Ada L.')
    expect(await session.commit(row)).toBe(true)

    expect(newRefresh).toHaveBeenCalledTimes(1)
    expect(oldRefresh).not.toHaveBeenCalled()
    dispose()
  })

  it("words a save rejected with no message in the table's labels", async () => {
    const { session, dispose } = build(
      people,
      editableColumns,
      () => Promise.reject(undefined),
      { labels: () => ru },
    )
    const row = people[0]!
    session.begin(row, 'name')
    session.setValue(row, editableColumns[0]!, 'Ada L.')
    expect(await session.commit(row)).toBe(false)
    expect(session.stateFor(row.id)?.error).toBe(ru.saveFailed)
    dispose()
  })
})
