import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import {
  computed,
  defineComponent,
  effectScope,
  h,
  nextTick,
  reactive,
  shallowRef,
  watch,
  type ShallowRef,
} from 'vue'
import DataTable from '../src/components/preset/DataTable.vue'
import { useColumns } from '../src/core/useColumns'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useRowGrouping } from '../src/core/useRowGrouping'
import { useTable } from '../src/core/useTable'
import { useRowExpansion } from '../src/core/useRowExpansion'
import { withDetailRows } from '../src/core/expansion'
import { useRowSelection } from '../src/core/useRowSelection'
import { useCellCursor } from '../src/core/useCellCursor'
import { useVirtualRows } from '../src/core/useVirtualRows'
import { useRowEditing } from '../src/core/useRowEditing'
import { useAsyncOptions } from '../src/core/useAsyncOptions'
import { replaceRowIn } from '../src/core/editing'
import { useTableState } from '../src/core/useTableState'
import { foldTargetFor } from '../src/core/columnGroups'
import { valuesFilter } from '../src/core/filters/model'
import {
  employeeColumnGroups,
  employeeColumns,
  groupedEmployeeColumns,
  makeRows,
  type Employee,
} from '@fixtures'
import { deferred } from './fixtures'

/**
 * Performance as a correctness property.
 *
 * Every other spec here asks whether the table produced the right rows. This
 * one asks how much work it did to produce them — because "paging re-sorts the
 * whole dataset" is invisible to a correctness test (the rows come out right)
 * and invisible to a benchmark until someone reads the number and recognises it
 * as wrong. Counting passes catches it on the way in.
 *
 * The counters wrap the functions that are O(dataset). An interaction that
 * changes nothing about which rows exist or what order they are in must move
 * none of them.
 */
const counters = vi.hoisted(() => ({
  filter: 0,
  sort: 0,
  count: 0,
  aggregate: 0,
  aggregateRow: 0,
  flatten: 0,
  tree: 0,
  walk: 0,
}))

vi.mock('../src/core/filters/facets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/filters/facets')>()
  return {
    ...actual,
    filterRows: (...args: Parameters<typeof actual.filterRows>) => {
      counters.filter += 1
      return actual.filterRows(...args)
    },
  }
})

vi.mock('../src/core/sorting', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/sorting')>()
  return {
    ...actual,
    sortRows: (...args: Parameters<typeof actual.sortRows>) => {
      counters.sort += 1
      return actual.sortRows(...args)
    },
  }
})

vi.mock('../src/core/grouping', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/grouping')>()
  return {
    ...actual,
    countGroups: (...args: Parameters<typeof actual.countGroups>) => {
      counters.count += 1
      return actual.countGroups(...args)
    },
    /*
     * `flattenGroups` is the combined convenience function, and **nothing in
     * the reactive path calls it** — `useRowGrouping` imports `buildGroupTree`
     * and `flattenTree` and calls those. So this counter was dead, and every
     * `expect(counters.flatten).toBe(0)` below was true by construction rather
     * than by the code behaving. It is kept, because a stage that started
     * calling the combined function would be a regression worth catching, and
     * the two that actually run are counted beside it.
     */
    flattenGroups: (...args: Parameters<typeof actual.flattenGroups>) => {
      counters.flatten += 1
      return actual.flattenGroups(...args)
    },
    // The expensive half. P1-6 split it from the walk precisely so that
    // collapsing a band would not run it, and until now nothing said so.
    buildGroupTree: (...args: Parameters<typeof actual.buildGroupTree>) => {
      counters.tree += 1
      return actual.buildGroupTree(...args)
    },
    // The cheap half, which a collapse *does* run — once.
    flattenTree: (...args: Parameters<typeof actual.flattenTree>) => {
      counters.walk += 1
      return actual.flattenTree(...args)
    },
  }
})

vi.mock('../src/core/aggregation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/aggregation')>()
  return {
    ...actual,
    aggregateGroups: (...args: Parameters<typeof actual.aggregateGroups>) => {
      counters.aggregate += 1
      return actual.aggregateGroups(...args)
    },
    /*
     * The footer's pass, and the one a client-side table actually runs:
     * `aggregateGroups` is only reached when the *source* supplies the figures,
     * which is the server-grouping case. Counted separately because it is also
     * a band's own aggregate — per band, over a band's rows — so the number it
     * reports says which of the two happened.
     *
     * Only external callers land here. `aggregateGroups` calls `aggregateRow`
     * inside this module, and a module mock does not intercept that.
     */
    aggregateRow: (...args: Parameters<typeof actual.aggregateRow>) => {
      counters.aggregateRow += 1
      return actual.aggregateRow(...args)
    },
  }
})

/** Small: these tests count passes, so the dataset only has to be real, not big. */
const rows = makeRows(400)

function reset(): void {
  counters.filter = 0
  counters.sort = 0
  counters.count = 0
  counters.aggregate = 0
  counters.aggregateRow = 0
  counters.flatten = 0
  counters.tree = 0
  counters.walk = 0
}

/**
 * A table someone is actually using: a filter and a sort applied, and every
 * computed warmed. Both matter — a pristine table short-circuits each stage, so
 * an invariant proved against one would prove nothing about the real thing.
 */
function harness(groupBy: string[] = [], locale?: ShallowRef<string | undefined>) {
  const scope = effectScope()
  const built = scope.run(() => {
    const state = useTableState({ pageSize: 25, initialGroupBy: groupBy })
    // Counting synchronous passes, so the debounce is switched off here; that
    // it coalesces at all is asserted separately below.
    const source = useLocalDataSource<Employee>(rows, employeeColumns, () => state.query.value, {
      debounceMs: 0,
      locale,
    })
    // Banded columns here, so the collapse invariant below has something to
    // fold. The bands are inert for every other case: `filterRows`, `sortRows`,
    // `countGroups` and `aggregateGroups` read none of them.
    const columns = useColumns<Employee>(groupedEmployeeColumns, {
      sortFor: state.sortFor,
      sortIndexFor: state.sortIndexFor,
      groups: employeeColumnGroups,
    })
    const grouping = useRowGrouping<Employee>(() => source.rows.value, employeeColumns, {
      groupBy: () => state.groupBy.value,
      sort: () => state.sort.value,
      totals: () => source.groupCounts(state.groupBy.value),
      aggregates: () => source.groupAggregates(state.groupBy.value),
      locale,
    })
    const selection = useRowSelection<Employee>(
      () => source.rows.value,
      () => source.total.value,
      // `allRows` the way `useTable` wires it, so `selectedRows` is under the
      // counters here rather than only in the component.
      { getRowId: (row) => row.id, allRows: () => source.filteredRows.value },
    )
    // Over the *rendered* rows and the *visible* columns, which is what the
    // cursor walks — and what makes the counters below meaningful, since both
    // of those lists sit downstream of every stage being counted.
    const cursor = useCellCursor<Employee>(
      () => grouping.displayRows.value.flatMap((item) => (item.kind === 'row' ? [item.row] : [])),
      () => columns.visible.value,
      { getRowId: (row) => row.id },
    )

    state.setFilter('department', valuesFilter(['Engineering', 'Research', 'Design']))
    state.setSort('name', 'asc')
    return { state, source, columns, grouping, selection, cursor, stop: () => scope.stop() }
  })!

  built.source.rows.value
  built.grouping.displayRows.value
  built.columns.visible.value
  built.cursor.tabStop.value

  // Warming is setup, not subject. Without this the harness's own first pass
  // lands in the counters and every test measures construction instead of the
  // interaction it names.
  reset()
  return built
}

/** Every column writable, so an edit has somewhere to land. */
const editableColumns = employeeColumns.map((column) => ({ ...column, editable: true }))

/**
 * The same used table, plus an editing session over a row array this harness
 * owns — the shared `rows` is module-level and a test that wrote into it would
 * leak into every other one.
 */
function editingHarness(
  save: (change: { nextRow: Employee }) => Promise<Employee | void> = async ({ nextRow }) =>
    nextRow,
  groupBy: string[] = ['department'],
  optimistic = false,
) {
  const scope = effectScope()
  const data = shallowRef<Employee[]>([...rows])
  const built = scope.run(() => {
    const state = useTableState({ pageSize: 25, initialGroupBy: groupBy })
    const source = useLocalDataSource<Employee>(data, editableColumns, () => state.query.value, {
      debounceMs: 0,
    })
    const grouping = useRowGrouping<Employee>(() => source.rows.value, editableColumns, {
      groupBy: () => state.groupBy.value,
      sort: () => state.sort.value,
      totals: () => source.groupCounts(state.groupBy.value),
      aggregates: () => source.groupAggregates(state.groupBy.value),
    })
    const editing = useRowEditing<Employee>(source, editableColumns, {
      save,
      optimistic,
      apply: (next) => {
        data.value = replaceRowIn(data.value, next, (row) => row.id)
      },
    })

    state.setFilter('department', valuesFilter(['Engineering', 'Research', 'Design']))
    state.setSort('name', 'asc')
    return { state, source, grouping, editing, data, stop: () => scope.stop() }
  })!

  built.source.rows.value
  built.grouping.displayRows.value
  reset()
  return built
}

beforeEach(reset)
afterEach(() => {
  vi.useRealTimers()
})

describe('what editing is allowed to recompute', () => {
  /** The column every case below edits: a plain number, no accessor to invert. */
  const salary = editableColumns.find((column) => column.id === 'salary')!

  it('opening a draft and typing into it never reaches the pipeline', () => {
    const h = editingHarness()
    const row = h.source.rows.value[0]!

    h.editing.begin(row, 'salary')
    for (const input of ['9', '92', '920', '9200', '92000']) {
      h.editing.setValue(row, salary, input)
    }
    h.editing.stateFor(h.editing.getRowId(row))
    h.source.rows.value
    h.grouping.displayRows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    h.stop()
  })

  it('a draft that fails validation never reaches the pipeline', async () => {
    const h = editingHarness()
    const row = h.source.rows.value[0]!

    h.editing.begin(row, 'salary')
    h.editing.setValue(row, salary, 'not a number')
    await expect(h.editing.commit(row)).resolves.toBe(false)
    h.source.rows.value
    h.grouping.displayRows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    h.stop()
  })

  it('a save the server rejects leaves the data, and the pipeline, alone', async () => {
    // The rows never changed, so nothing below the edit has anything to redo —
    // a failed save must cost exactly as little as a keystroke.
    const h = editingHarness(async () => {
      throw new Error('Simulated server error (503)')
    })
    const row = h.source.rows.value[0]!

    h.editing.begin(row, 'salary')
    h.editing.setValue(row, salary, '92000')
    await expect(h.editing.commit(row)).resolves.toBe(false)
    h.source.rows.value
    h.grouping.displayRows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    h.stop()
  })

  it('a portion of async options arriving never reaches the pipeline', async () => {
    /*
     * The trap this guards, which is a rendered one rather than a composable
     * one — so this case mounts the table rather than driving composables.
     *
     * A column whose options load in portions has to show a *label* for the id
     * in the cell, and the obvious place to put that lookup is the column's
     * `format`. It is the wrong place: `format` is what `getCellText` calls,
     * and `getCellText` is what the global search reads inside `filterRows`.
     * A label landing in the cache would then invalidate the filter pass and
     * re-run it over the whole dataset — once per portion, per column. So the
     * lookup lives in the render instead, and this counts the difference.
     */
    // Rows that actually hold the id whose label is about to arrive, and a
    // column the search reads — without both, the assertion below passes for
    // the boring reason that nothing ever looked the label up.
    const searched = shallowRef<Employee[]>(rows.map((row) => ({ ...row, managerId: row.id })))
    const scope = effectScope()
    const options = scope.run(() =>
      useAsyncOptions(
        async () => ({ options: [], hasMore: false }),
        {
          // Through the resolver, which is the path a real table takes: the
          // cells ask for the ids they hold and the labels arrive afterwards.
          // A reactive write landing mid-render is exactly the shape that
          // would re-run a pass if the lookup sat in `format`.
          resolveOptions: async (values) =>
            values.map((value) => ({ value, label: 'A label nothing had before' })),
        },
      ),
    )!

    /*
     * First in the list, and searchable, so the search reads this column for
     * every row rather than short-circuiting on a `name` that already matched.
     * That is what makes the counters below mean something: were the label
     * looked up through `format`, the filter pass would depend on the cache
     * and a portion arriving would re-run it over all 400 rows.
     */
    const asyncColumns = [
      { id: 'managerId', header: 'Manager', searchable: true, asyncOptions: options },
      ...employeeColumns,
    ]

    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 25 })
        const source = useLocalDataSource<Employee>(searched, asyncColumns, () => state.query.value, {
          debounceMs: 0,
        })
        // A search active, so the filter pass is real work rather than a
        // short-circuit — the cache invalidating it would be visible here.
        state.setSearch('a')
        return () => h(DataTable as never, { columns: asyncColumns, source, state })
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    const managerCell = () =>
      wrapper.find('tbody tr:first-child td[data-column="managerId"]').text()
    const before = managerCell()
    reset()

    await vi.waitFor(() =>
      expect(options.labelFor(rows[0]!.id)).toBe('A label nothing had before'),
    )
    await nextTick()

    // The label did reach the cell — without this the counters below are flat
    // for the boring reason that nothing looked anything up.
    expect(before).not.toBe('A label nothing had before')
    expect(managerCell()).toBe('A label nothing had before')
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.flatten).toBe(0)
    wrapper.unmount()
    scope.stop()
  })

  it('a save that succeeds does redo the pipeline, and only once', async () => {
    // The mirror image, the same one `changing the sort` makes below: an edited
    // row genuinely changed the dataset, so it must be allowed — and required —
    // to re-sort, and to filter itself out of view. An invariant suite that only
    // says "do less" is satisfied by a table that never updates.
    const h = editingHarness()
    const row = h.source.rows.value[0]!

    h.editing.begin(row, 'salary')
    h.editing.setValue(row, salary, '92000')
    await expect(h.editing.commit(row)).resolves.toBe(true)
    h.source.rows.value
    h.source.rows.value

    // The work that was asked for, once each: a narrower row set is a new list,
    // so the sort over it is the ordinary cost of a filter rather than the
    // menu's.
    expect(counters.filter).toBe(1)
    expect(counters.sort).toBe(1)
    h.stop()
  })

  // `optimistic` is the stated exception to "exactly once": one pass when the
  // edit is applied, one more when the server returns a different row or when
  // the save fails and the row is put back. Each pass is one filter and two
  // sorts here: the grouping stage sorts again beside the source's own sort.
  it('an optimistic save the server corrects costs two passes', async () => {
    const gate = deferred<Employee>()
    const h = editingHarness(() => gate.promise, ['department'], true)
    const row = h.source.rows.value[0]!

    h.editing.begin(row, 'salary')
    h.editing.setValue(row, salary, '92000')
    const pending = h.editing.commit(row)
    h.source.rows.value
    h.grouping.displayRows.value
    expect(counters.filter).toBe(1)
    expect(counters.sort).toBe(2)

    gate.resolve({ ...row, salary: 93000 })
    await expect(pending).resolves.toBe(true)
    h.source.rows.value
    h.grouping.displayRows.value
    expect(counters.filter).toBe(2)
    expect(counters.sort).toBe(4)
    h.stop()
  })

  it('an optimistic save that fails costs two passes, the edit and the rollback', async () => {
    const gate = deferred<Employee>()
    const h = editingHarness(() => gate.promise, ['department'], true)
    const row = h.source.rows.value[0]!

    h.editing.begin(row, 'salary')
    h.editing.setValue(row, salary, '92000')
    const pending = h.editing.commit(row)
    h.source.rows.value
    h.grouping.displayRows.value
    expect(counters.filter).toBe(1)
    expect(counters.sort).toBe(2)

    gate.reject(new Error('nope'))
    await expect(pending).resolves.toBe(false)
    h.source.rows.value
    h.grouping.displayRows.value
    expect(counters.filter).toBe(2)
    expect(counters.sort).toBe(4)
    h.stop()
  })
})

/**
 * Copy is a read, and a read must cost nothing.
 *
 * Through the preset because that is where the clipboard lives: `core/` may not
 * touch the DOM, so a copy is `DataTable` reading one cell's text. The guard is
 * that it stays one cell — resolving the copied row by walking the filtered set
 * would put a dataset pass behind a keystroke people press constantly.
 */
describe('what the clipboard is allowed to recompute', () => {
  it('copying a cell reaches the pipeline not at all', async () => {
    const data = shallowRef<Employee[]>([...rows])
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 25 })
        const source = useLocalDataSource<Employee>(data, employeeColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(DataTable as never, { columns: employeeColumns, source, state, cellCursor: true })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    reset()

    const cell = wrapper.get('tbody tr:first-child td[data-column="name"]')
    await cell.trigger('focusin')
    const event = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { setData: () => {}, getData: () => '' },
    })
    cell.element.dispatchEvent(event)
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    wrapper.unmount()
  })
})

describe('what the export is allowed to recompute', () => {
  it('exporting reaches the pipeline not at all', async () => {
    const data = shallowRef<Employee[]>([...rows])
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 25 })
        const source = useLocalDataSource<Employee>(data, employeeColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(DataTable as never, {
            columns: employeeColumns,
            source,
            state,
            showExport: true,
            // The download is the DOM's business and jsdom has no `Blob` URL to
            // give; cancelling it leaves the part under test — the serialisation
            // — and nothing else.
            onExport: (payload: { preventDefault: () => void }) => payload.preventDefault(),
          })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    reset()

    /*
     * The export reads `filteredRows`, which the pipeline has already produced.
     * Nothing about writing a file changes which rows exist or what order they
     * are in, so a click here must move none of the five counters — the same
     * rule the clipboard follows above, and the one that keeps a 10k-row export
     * from re-running the filter and the sort to serialise what is already
     * sitting in a computed.
     */
    const button = wrapper.get('.vt-toolbar .vt-btn')
    await button.trigger('click')
    await nextTick()

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    wrapper.unmount()
  })
})

describe('what an interaction is allowed to recompute', () => {
  /*
   * Every case states an interaction that must not reach (or must reach exactly
   * once) the O(dataset) stages. Each "does nothing" case also asserts the
   * effect it was asked for, so a table that ignored the call would fail
   * instead of passing on zero counters.
   */
  it('clearing filters that are not there redoes neither the filter nor the sort', () => {
    const h = harness()
    h.state.clearAllFilters()
    h.source.rows.value
    reset()

    h.state.clearAllFilters()
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(h.state.hasActiveFilters.value).toBe(false)
    h.stop()
  })

  it('removing a filter that is not set redoes neither the filter nor the sort', () => {
    const h = harness()
    h.state.setFilter('salary', undefined)
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(h.state.filterFor('department')).toBeDefined()
    h.stop()
  })

  it('setting the same filter object again redoes neither the filter nor the sort', () => {
    const h = harness()
    const same = valuesFilter(['Engineering'])
    h.state.setFilter('department', same)
    h.source.rows.value
    reset()

    h.state.setFilter('department', same)
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(h.state.filterFor('department')).toEqual(same)
    h.stop()
  })

  it('setPage redoes neither the filter nor the sort', () => {
    const h = harness()
    const pageOne = h.source.rows.value.map((row) => row.id)
    h.state.setPage(2)
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(h.state.page.value).toBe(2)
    expect(h.source.rows.value).toHaveLength(25)
    const pageTwo = h.source.rows.value.map((row) => row.id)
    expect(pageTwo).not.toEqual(pageOne)
    expect(pageTwo.some((id) => pageOne.includes(id))).toBe(false)
    h.stop()
  })

  it('setPage while grouped re-counts and re-aggregates nothing', () => {
    const h = harness(['department', 'role'])
    h.state.setPage(2)
    h.grouping.displayRows.value

    expect(counters.filter).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    // Exactly one sort, and it is the *page* — 25 rows gathered into bands,
    // which a new page genuinely needs. The dataset-sized passes are the ones
    // that must not happen, and none of them do.
    expect(counters.sort).toBe(1)
    h.stop()
  })

  it('collapsing a group does not re-scan the dataset', () => {
    const h = harness(['department', 'role'])
    const first = h.grouping.displayRows.value.find((item) => item.kind === 'group')
    const key = first && first.kind === 'group' ? first.group.key : ''

    h.grouping.toggle(key)
    h.grouping.displayRows.value

    // Re-flattening the page is the actual work of collapsing. Re-counting and
    // re-aggregating the whole filtered set is not.
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    // And the tree it walks is the one it already had. This is the half P1-6
    // split out, and the assertion it never got: rebuilding here would make a
    // collapse cost what a regroup costs.
    expect(counters.tree).toBe(0)
    expect(counters.walk).toBe(1)
    h.stop()
  })

  it('folding a whole grouping level costs one walk, not one per band', () => {
    const h = harness(['department', 'role'])
    h.grouping.displayRows.value

    h.grouping.toggleColumn('role')
    h.grouping.displayRows.value

    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.tree).toBe(0)
    // The whole level in one write. A loop over `toggle` would reassign the
    // collapse list once per band and re-walk the tree behind each one — the
    // reason `toggleColumn` exists rather than being spelled out at the caller.
    expect(counters.walk).toBe(1)
    h.stop()
  })

  it('one search change costs exactly one filter pass', () => {
    const h = harness()
    h.state.setSearch('ada')
    h.source.rows.value

    expect(counters.filter).toBe(1)
    h.stop()
  })

  it('a column resize never reaches the pipeline', () => {
    const h = harness()
    h.columns.setWidth('name', 240)
    h.columns.visible.value
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(h.columns.visible.value.find((column) => column.id === 'name')!.resolvedWidth).toBe(240)
    h.stop()
  })

  it('measuring the columns never reaches the pipeline', () => {
    const h = harness()
    h.columns.setAutoWidths({ name: 92 })
    h.columns.visible.value
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    h.stop()
  })

  it('a column pin never reaches the pipeline', () => {
    const h = harness()
    h.columns.setPinned('email', 'left')
    h.columns.visible.value
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(h.columns.visible.value.find((column) => column.id === 'email')!.pinned).toBe('left')
    h.stop()
  })

  it('a column reorder never reaches the pipeline', () => {
    const h = harness(['department', 'role'])
    h.columns.moveColumnTo('email', 'name', 'before')
    h.columns.visible.value
    h.source.rows.value
    h.grouping.displayRows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    // `name` is pinned left, so it still renders first; the reorder shows in
    // `all` and in `order`.
    expect(h.columns.all.value.map((column) => column.id).slice(0, 2)).toEqual(['email', 'name'])
    expect(h.columns.visible.value.find((column) => column.id === 'email')!.order).toBe(0)
    h.stop()
  })

  it('collapsing a column group never reaches the pipeline', () => {
    const h = harness()
    h.columns.toggleGroup('location')
    h.columns.visible.value
    h.source.rows.value

    // Folding a band is layout, the same as a pin or a resize: it changes which
    // columns are on screen and nothing at all about which rows are, or in what
    // order. The pipeline reads the declared column defs, never `visible`.
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    // And it did do the work it was asked for.
    expect(h.columns.visible.value.map((column) => column.id)).not.toContain('city')
    h.stop()
  })

  /**
   * The pipeline is not the only thing a click must not reach. `headerState`
   * answers "are all of these selected", and virtual mode hands the composable
   * the whole dataset as its page — 8.2ms a click at 100k before this counted
   * from the selection instead of from the rows.
   *
   * `getRowId` is the probe: it is called once per row by anything walking
   * them, so its call count *is* the pass count. No module mock can see this
   * one — it is a computed, not an exported function.
   */
  it('a selection toggle costs no pass over the rows', () => {
    let idReads = 0
    const scope = effectScope()
    const selection = scope.run(() =>
      useRowSelection<Employee>(
        () => rows,
        () => rows.length,
        {
          getRowId: (row) => {
            idReads += 1
            return row.id
          },
        },
      ),
    )!

    // Warming is the pass that is allowed: one walk of the rows, when the rows
    // arrive. What follows is the interaction.
    selection.headerState.value
    expect(idReads).toBe(rows.length)
    idReads = 0

    selection.toggle(rows[0]!)
    selection.headerState.value

    // Twice for the row clicked — once to write it, once to read its current
    // state — and once more for the single id now in the selection.
    expect(idReads).toBeLessThan(10)
    expect(selection.headerState.value).toBe('some')
    scope.stop()
  })

  it('a selection toggle costs no pass over allRows for its count', () => {
    let idReads = 0
    const scope = effectScope()
    const selection = scope.run(() =>
      useRowSelection<Employee>(
        () => rows,
        () => rows.length,
        {
          getRowId: (row) => {
            idReads += 1
            return row.id
          },
          allRows: () => rows,
        },
      ),
    )!

    selection.count.value
    selection.headerState.value
    expect(idReads).toBeLessThanOrEqual(2 * rows.length)
    idReads = 0

    selection.toggle(rows[0]!)
    expect(selection.count.value).toBe(1)
    expect(idReads).toBeLessThan(10)
    scope.stop()
  })

  it('a selection toggle never reaches the pipeline', () => {
    const h = harness()
    const row = h.source.rows.value[0]!
    h.selection.toggle(row)
    h.selection.selectedIds.value
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(h.selection.isSelected(row)).toBe(true)
    expect(h.selection.selectedIds.value).toEqual([row.id])
    h.stop()
  })

  /**
   * A range is the gesture that could most easily be n writes: the naive
   * implementation calls `select()` per row, rebuilding the state object and
   * its `Set` each time. One write is the contract, and this is the probe for
   * it — the state object is replaced wholesale, so counting replacements
   * counts writes.
   */
  it('a shift-click range is one state write, and no pipeline pass', () => {
    const h = harness()
    const rowsOnPage = h.source.rows.value
    h.selection.selectFromClick(rowsOnPage[0]!, { ctrlKey: true })
    reset()

    let writes = 0
    const stopCounting = watch(() => h.selection.state.value, () => (writes += 1), {
      flush: 'sync',
    })
    h.selection.selectFromClick(rowsOnPage[9]!, { shiftKey: true })
    stopCounting()

    expect(writes).toBe(1)
    expect(h.selection.count.value).toBe(10)
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    h.stop()
  })

  /**
   * `selectedRows` walks the filtered set, which is a pass over the rows — but
   * over rows the pipeline has *already* produced. Resolving them must not make
   * it produce them again.
   */
  it('resolving the selected rows re-runs no stage', () => {
    const h = harness()
    h.selection.toggle(h.source.rows.value[0]!)
    reset()

    expect(h.selection.selectedRows.value).toHaveLength(1)
    h.selection.selectedRows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    h.stop()
  })

  it('moving the cell cursor never reaches the pipeline', () => {
    const h = harness()
    const first = h.source.rows.value[0]!
    h.cursor.moveTo({ rowId: first.id, columnId: 'name' })
    reset()

    h.cursor.move({ kind: 'by', rows: 1, columns: 0 })
    h.cursor.move({ kind: 'by', rows: 0, columns: 1 })
    h.cursor.move({ kind: 'columnEdge', to: 'last' })
    h.cursor.move({ kind: 'corner', to: 'last' })
    h.cursor.position.value
    h.cursor.tabStop.value
    h.source.rows.value
    h.grouping.displayRows.value

    // The cursor is interaction state, like a selection or a pin. It changes
    // which cell is outlined and nothing whatever about which rows exist, what
    // order they are in, or what they add up to.
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.flatten).toBe(0)
    // And it did do the work it was asked for: four moves, ending in the corner.
    const rows = h.source.rows.value
    expect(h.cursor.position.value).toEqual({
      rowId: rows[rows.length - 1]!.id,
      columnId: h.columns.visible.value[h.columns.visible.value.length - 1]!.id,
    })
    h.stop()
  })

  it('folding a band from the cursor never reaches the pipeline', () => {
    const h = harness()
    const first = h.source.rows.value[0]!
    h.cursor.moveTo({ rowId: first.id, columnId: 'city' })
    reset()

    // What `DataTable` does for a bare `=`: decide the band, fold it, and
    // carry the ring to the column the fold left standing.
    const target = foldTargetFor(
      h.columns.all.value.find((column) => column.id === 'city'),
      employeeColumnGroups,
      h.columns.isGroupCollapsed,
    )!
    h.columns.toggleGroup(target.groupId, target.collapsed)
    h.cursor.moveTo({ rowId: first.id, columnId: 'country' })
    h.columns.visible.value
    h.cursor.position.value
    h.source.rows.value
    h.grouping.displayRows.value

    // Both halves are interaction state: the fold is column layout, and the
    // carry is a cursor move. Neither says anything about which rows exist.
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.flatten).toBe(0)
    // And it did do the work it was asked for.
    expect(h.columns.visible.value.map((column) => column.id)).not.toContain('city')
    expect(h.cursor.position.value).toEqual({ rowId: first.id, columnId: 'country' })
    h.stop()
  })

  it('turning the page from the cursor costs what turning it always did', () => {
    const h = harness()
    const rows = h.source.rows.value
    h.cursor.moveTo({ rowId: rows[2]!.id, columnId: 'salary' })
    reset()

    // What `Ctrl`+`→` does through the preset, without the preset: read the
    // offset, move the page, re-anchor. The page change is the only part that
    // touches data, and it is the same `setPage` the pager calls — so this
    // inherits "paging redoes nothing", and says so where a new binding cannot
    // quietly stop inheriting it.
    const offset = h.cursor.rowOffset.value
    h.state.setPage(h.state.page.value + 1)
    h.cursor.anchorAt(offset, 'salary')
    h.source.rows.value
    h.grouping.displayRows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    // And it landed: same offset down the new page, same column.
    expect(h.cursor.position.value).toEqual({
      rowId: h.source.rows.value[offset]!.id,
      columnId: 'salary',
    })
    h.stop()
  })

  it('a page turn on the caller\'s state carries the cursor and redoes nothing', () => {
    const scope = effectScope()
    const h = scope.run(() => {
      const state = useTableState({ pageSize: 25 })
      const source = useLocalDataSource<Employee>(rows, employeeColumns, () => state.query.value, {
        debounceMs: 0,
      })
      const table = useTable<Employee>({
        columns: () => employeeColumns,
        source: () => source,
        state,
        cellCursor: () => true,
      })
      return { state, source, table }
    })!
    h.table.rows.value
    h.table.displayRows.value
    h.table.cellCursor.moveTo({ rowId: h.table.rows.value[2]!.id, columnId: 'salary' })
    reset()

    h.state.setPage(2)
    h.table.rows.value
    h.table.displayRows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(h.table.cellCursor.position.value).toEqual({
      rowId: h.table.rows.value[2]!.id,
      columnId: 'salary',
    })
    scope.stop()
  })

  it('a cursor clamped at the edge writes no state at all', () => {
    const h = harness()
    h.cursor.moveTo({ rowId: h.source.rows.value[0]!.id, columnId: 'name' })
    reset()
    const position = h.cursor.position.value
    const focus = h.cursor.focusRequests.value

    expect(h.cursor.move({ kind: 'by', rows: -1, columns: 0 })).toBe(false)
    h.source.rows.value

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    // Same reference: a clamped move writes no position. It still asks for
    // focus, exactly once (the root CLAUDE.md names this exception).
    expect(h.cursor.position.value).toBe(position)
    expect(h.cursor.focusRequests.value).toBe(focus + 1)
    h.stop()
  })

  it('a re-sort under a set cursor costs one sort, and the cursor keeps its row', () => {
    // The mirror image again. Sorting is work that *was* asked for, so it must
    // happen — and the cursor must survive it, which is the whole reason a
    // position is a pair of ids rather than a pair of indices.
    const h = harness()
    const row = h.source.rows.value[3]!
    h.cursor.moveTo({ rowId: row.id, columnId: 'salary' })
    reset()

    h.state.setSort('salary', 'desc')
    h.source.rows.value
    h.grouping.displayRows.value

    expect(counters.sort).toBe(1)
    expect(counters.filter).toBe(0)
    expect(h.cursor.position.value).toEqual({ rowId: row.id, columnId: 'salary' })
    h.stop()
  })

  it('P1-5: a burst of keystrokes costs one filter pass, not one each', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const built = scope.run(() => {
      const state = useTableState({ pageSize: 25 })
      const source = useLocalDataSource<Employee>(rows, employeeColumns, () => state.query.value, {
        debounceMs: 150,
      })
      return { state, source }
    })!
    built.source.rows.value
    reset()

    for (const term of ['a', 'ad', 'ada', 'adam']) {
      built.state.setSearch(term)
      built.source.rows.value
    }
    expect(counters.filter).toBe(0)

    vi.advanceTimersByTime(150)
    built.source.rows.value
    expect(counters.filter).toBe(1)

    scope.stop()
  })

  it('changing the sort does redo the sort, and only once', () => {
    // The mirror image: work that *is* asked for must actually happen. An
    // invariant suite that only ever says "do less" can be satisfied by a
    // table that does nothing.
    const h = harness()
    h.state.toggleSort('salary', true)
    h.source.rows.value

    expect(counters.sort).toBe(1)
    h.stop()
  })

  it('changing the locale re-sorts once and re-filters nothing', () => {
    const locale = shallowRef<string | undefined>(undefined)
    const h = harness([], locale)
    locale.value = 'ru-RU'
    h.source.rows.value

    expect(counters.sort).toBe(1)
    expect(counters.filter).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)

    // The same value again is not a change.
    reset()
    locale.value = 'ru-RU'
    h.source.rows.value
    expect(counters.sort).toBe(0)
    h.stop()
  })

  /**
   * The same claim for a scroll.
   *
   * Virtual mode is a page size of everything, so every pass below is running
   * over the whole dataset rather than over 25 rows — which makes "a scroll
   * costs none of them" a stronger statement here than the paging one it
   * mirrors, not a weaker one.
   */
  describe('virtual mode', () => {
    const ROW_HEIGHT = 38

    function virtualHarness() {
      const scope = effectScope()
      const built = scope.run(() => {
        const state = useTableState({ pageSize: 25 })
        const source = useLocalDataSource<Employee>(rows, employeeColumns, () => state.query.value, {
          debounceMs: 0,
        })
        state.setFilter('department', valuesFilter(['Engineering', 'Research', 'Design']))
        state.setSort('name', 'asc')
        // Built through `useTable`, so the page-size watcher measured is the
        // one the package ships: its immediate run sizes the page to the
        // filtered total before the first read.
        const table = useTable<Employee>({
          columns: () => employeeColumns,
          source: () => source,
          state,
          virtual: () => true,
        })
        const grouping = table.grouping
        const virtual = useVirtualRows(() => grouping.displayRows.value, {
          rowHeight: ROW_HEIGHT,
          viewportHeight: 400,
        })
        return { state, source, table, grouping, virtual, stop: () => scope.stop() }
      })!

      built.source.rows.value
      built.grouping.displayRows.value
      built.virtual.items.value
      reset()
      return built
    }

    it('scrolling the window never reaches the pipeline', () => {
      const h = virtualHarness()

      // The window has to be a window, or every assertion below holds for the
      // boring reason: an unwindowed list cannot move.
      expect(h.virtual.items.value.length).toBeLessThan(h.grouping.displayRows.value.length)

      // The shipped watcher did the sizing: the page is the whole filtered set.
      expect(h.state.pageSize.value).toBe(h.source.total.value)

      for (const row of [1, 5, 50, 300, 12]) {
        h.virtual.setScrollOffset(row * ROW_HEIGHT)
        h.virtual.items.value
      }
      h.grouping.displayRows.value
      h.source.rows.value

      // Every one of them. A scroll moves a window over a list that already
      // exists; it is not allowed to touch the list.
      expect(counters.filter).toBe(0)
      expect(counters.sort).toBe(0)
      expect(counters.count).toBe(0)
      expect(counters.aggregate).toBe(0)
      expect(counters.flatten).toBe(0)
      expect(counters.tree).toBe(0)
      expect(counters.walk).toBe(0)
      h.stop()
    })

    it('a scroll inside one row does not even move the window', () => {
      const h = virtualHarness()
      h.virtual.setScrollOffset(20 * ROW_HEIGHT)
      const before = h.virtual.items.value

      h.virtual.setScrollOffset(20 * ROW_HEIGHT + ROW_HEIGHT - 1)

      // The same array by reference, so nothing downstream re-renders either.
      // This is the floored-integer non-propagation the composable is built on,
      // asserted where a future change would break it silently.
      expect(h.virtual.items.value).toBe(before)
      h.stop()
    })

    it('turning virtual mode on re-filters and re-sorts nothing', async () => {
      const on = shallowRef(false)
      const scope = effectScope()
      const built = scope.run(() => {
        const state = useTableState({ pageSize: 25 })
        const source = useLocalDataSource<Employee>(rows, employeeColumns, () => state.query.value, {
          debounceMs: 0,
        })
        state.setFilter('department', valuesFilter(['Engineering', 'Research', 'Design']))
        state.setSort('name', 'asc')
        useTable<Employee>({
          columns: () => employeeColumns,
          source: () => source,
          state,
          virtual: () => on.value,
        })
        return { state, source, stop: () => scope.stop() }
      })!
      built.source.rows.value
      const sizeBefore = built.state.pageSize.value
      reset()

      on.value = true
      // The watcher is a `pre` one outside a component, so it is queued.
      await nextTick()
      built.source.rows.value

      // A page size is a slice, and the field-level query dependencies are
      // what keep it one. Widening the slice to everything must cost what
      // widening it to 100 costs.
      expect(counters.filter).toBe(0)
      expect(counters.sort).toBe(0)
      // And the shipped watcher did widen it.
      expect(built.state.pageSize.value).toBe(built.source.total.value)
      expect(built.state.pageSize.value).not.toBe(sizeBefore)
      built.stop()
    })

    it('a virtual window still narrows when a filter does', async () => {
      const h = virtualHarness()
      const listBefore = h.grouping.displayRows.value.length
      const firstBefore = h.virtual.items.value[0]

      h.state.setSearch('ada')
      h.virtual.items.value

      // The mirror image again: the window is a view of the pipeline's output,
      // so it has to follow when the output changes. One filter pass, a
      // genuinely shorter list under it, and different rows in the window.
      expect(counters.filter).toBe(1)
      expect(h.grouping.displayRows.value.length).toBeLessThan(listBefore)
      expect(h.virtual.items.value[0]).not.toBe(firstBefore)

      // The shipped resize after the search re-sizes the page and re-filters nothing.
      const sortsBefore = counters.sort
      await nextTick()
      h.source.rows.value
      expect(h.state.pageSize.value).toBe(h.source.total.value)
      expect(counters.filter).toBe(1)
      expect(counters.sort).toBe(sortsBefore)
      h.stop()
    })
  })

  /*
   * Inbound props, through the preset: a host holds a `reactive` bag and spreads it into the
   * table, because `setProps` only reaches the host. Each case counts passes after the first
   * paint settled.
   */
  describe('inbound props', () => {
    async function mountBound(initial: Record<string, unknown>) {
      const live = reactive<Record<string, unknown>>({ ...initial })
      const Host = defineComponent({
        setup() {
          const state = useTableState({ pageSize: 25 })
          const source = useLocalDataSource<Employee>(shallowRef<Employee[]>([...rows]), employeeColumns, state.query, {
            debounceMs: 0,
          })
          return () => h(DataTable as never, { columns: employeeColumns, source, state, ...live })
        },
      })
      const wrapper = mount(Host, { attachTo: document.body })
      await nextTick()
      await nextTick()
      reset()
      return { wrapper, live }
    }
    const base = { sort: [], filters: {}, groupBy: [], page: 1, pageSize: 25, globalSearch: '' }

    it('an inbound query that only moves the page runs no filter or sort', async () => {
      const { wrapper, live } = await mountBound({ query: base })
      const first = wrapper.get('tbody tr:first-child').text()
      live.query = { ...base, page: 2 }
      await nextTick()
      await nextTick()
      expect(wrapper.get('tbody tr:first-child').text()).not.toBe(first)
      expect(counters.filter).toBe(0)
      expect(counters.sort).toBe(0)
      wrapper.unmount()
    })

    it('a pageSize change runs no filter or sort', async () => {
      const { wrapper, live } = await mountBound({ pageSize: 25 })
      live.pageSize = 10
      await nextTick()
      await nextTick()
      expect(wrapper.findAll('tbody tr')).toHaveLength(10)
      expect(counters.filter).toBe(0)
      expect(counters.sort).toBe(0)
      wrapper.unmount()
    })

    it('an inbound query with a new sort sorts exactly once', async () => {
      const { wrapper, live } = await mountBound({ query: base })
      live.query = { ...base, sort: [{ columnId: 'name', direction: 'desc' }] }
      await nextTick()
      await nextTick()
      expect(counters.sort).toBe(1)
      wrapper.unmount()
    })
    it('a v-model:query round trip writes once and runs no extra filter or sort', async () => {
      const writes: unknown[] = []
      const holder: { live?: Record<string, unknown> } = {}
      const { wrapper, live } = await mountBound({
        query: base,
        'onUpdate:query': (next: unknown) => {
          writes.push(next)
          if (holder.live) holder.live.query = next
        },
      })
      holder.live = live
      writes.length = 0
      live.query = { ...base, sort: [{ columnId: 'name', direction: 'desc' }] }
      await nextTick()
      await nextTick()
      expect(writes).toHaveLength(1)
      expect(counters.filter).toBe(0)
      expect(counters.sort).toBe(1)
      wrapper.unmount()
    })
  })
})

/**
 * The two stages a footer reaches, and the only two counted here that walk the
 * *filtered dataset* rather than the page: `countGroups` and `aggregateGroups`,
 * both resolved through the source. Everything above counts passes over a page;
 * these two are the ones that cost what the dataset costs, which in virtual
 * mode is the whole of it.
 */
describe('what whole-set figures are allowed to cost', () => {
  it('an ungrouped table asks the source for no whole-set figures at all', () => {
    const h = harness()
    h.state.setSearch('a')
    h.grouping.displayRows.value

    // The filter is the work that was asked for. The other two are not:
    // `buildGroupTree` returns the rows untouched when nothing is grouped, so
    // resolving totals and aggregates to hand it produced two dataset walks
    // whose results it then ignored.
    expect(counters.filter).toBe(1)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    h.stop()
  })

  it('a grouped table still asks — the guard above is not vacuous', () => {
    const h = harness(['department'])
    h.state.setSearch('a')
    h.grouping.displayRows.value

    expect(counters.count).toBe(1)
    expect(counters.aggregate).toBe(1)
    h.stop()
  })

  /** The preset, because the eagerness this pins was in a template binding. */
  function mountTable(props: Record<string, unknown> = {}) {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 25 })
        const source = useLocalDataSource<Employee>(rows, employeeColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(DataTable as never, { columns: employeeColumns, source, state, virtual: true, ...props })
      },
    })
    return mount(Host, { attachTo: document.body })
  }

  it('a table with no footer never aggregates the rows it was handed', async () => {
    const wrapper = mountTable()
    await nextTick()

    // Virtual mode, so "the rows it was handed" is the whole dataset. The
    // footer is the only thing that wants this figure, and there is no footer.
    expect(counters.aggregateRow).toBe(0)
    wrapper.unmount()
  })

  it('a table with a footer aggregates them exactly once', async () => {
    const wrapper = mountTable({ showFooter: true })
    await nextTick()

    // Once, not once per render: the pass is a computed and the footer reads it.
    expect(counters.aggregateRow).toBe(1)
    wrapper.unmount()
  })
})

/**
 * The gate F6 was written against: a detail panel is rendering, not data.
 *
 * The composable holds no reference to the dataset — `expandAll` takes its rows
 * as an argument — so the only thing an expand may cost is the walk in
 * `withDetailRows` over the rows already on screen. Every dataset-wide pass has
 * to stay at zero, the grouping tree and its flatten included: a panel opens
 * downstream of both.
 */
describe('what expanding a detail row is allowed to recompute', () => {
  function expansionHarness(groupBy: string[] = []) {
    const base = harness(groupBy)
    const scope = effectScope()
    const built = scope.run(() => {
      const expansion = useRowExpansion<Employee>({ getRowId: (row) => row.id })
      const items = computed(() =>
        withDetailRows(base.grouping.displayRows.value, expansion.isExpanded),
      )
      return { expansion, items }
    })!

    built.items.value
    reset()
    return {
      ...base,
      ...built,
      rowsOnScreen: () =>
        base.grouping.displayRows.value.flatMap((item) => (item.kind === 'row' ? [item.row] : [])),
      stop: () => {
        scope.stop()
        base.stop()
      },
    }
  }

  const detailCount = (items: { kind: string }[]) =>
    items.filter((item) => item.kind === 'detail').length

  function expectNoPasses() {
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.aggregateRow).toBe(0)
    expect(counters.flatten).toBe(0)
    expect(counters.tree).toBe(0)
    expect(counters.walk).toBe(0)
  }

  it('opening a panel does not reach the pipeline', () => {
    const h = expansionHarness()
    h.expansion.toggle(h.rowsOnScreen()[0]!)

    expect(detailCount(h.items.value)).toBe(1)
    expectNoPasses()
    h.stop()
  })

  it('shutting one does not either', () => {
    const h = expansionHarness()
    const row = h.rowsOnScreen()[0]!
    h.expansion.toggle(row)
    h.items.value
    reset()

    h.expansion.toggle(row)
    expect(detailCount(h.items.value)).toBe(0)
    expectNoPasses()
    h.stop()
  })

  it('opening every row on screen costs no pass, grouped or not', () => {
    const h = expansionHarness(['department', 'role'])
    const onScreen = h.rowsOnScreen()
    h.expansion.expandAll(onScreen)

    expect(detailCount(h.items.value)).toBe(onScreen.length)
    // The grouping tree is upstream of the panel, so even folding every band's
    // rows open must not rebuild or re-walk it.
    expectNoPasses()

    reset()
    h.expansion.collapseAll()
    expect(detailCount(h.items.value)).toBe(0)
    expectNoPasses()
    h.stop()
  })

  /*
   * The fetch a panel triggers is the consumer's request, not the table's: it
   * writes one entry in the detail cache and nothing that any pipeline stage
   * reads. An expand that calls `source.refresh()` instead would show up here
   * as a filter pass and a sort pass.
   */
  it('loading a panel’s children costs no pass, on the way out or back', async () => {
    let settle!: (value: string) => void
    const h = expansionHarness()
    const scope = effectScope()
    const expansion = scope.run(() =>
      useRowExpansion<Employee, string>({
        getRowId: (row) => row.id,
        loadDetail: () =>
          new Promise<string>((resolve) => {
            settle = resolve
          }),
      }),
    )!
    const row = h.rowsOnScreen()[0]!
    reset()

    expansion.toggle(row)
    expect(expansion.detailFor(row).status).toBe('loading')
    expectNoPasses()

    settle('two assignments')
    await nextTick()
    expect(expansion.detailFor(row).data).toBe('two assignments')
    expectNoPasses()

    scope.stop()
    h.stop()
  })

  /*
   * The identity half of the same invariant: with nothing open the list handed
   * downstream is the one that came in, so a table nobody has expanded
   * propagates nothing at all to the body it feeds.
   */
  it('hands its input straight back while nothing is open', () => {
    const h = expansionHarness()
    expect(h.items.value).toBe(h.grouping.displayRows.value)
    expectNoPasses()
    h.stop()
  })
})

/**
 * The gate F8 was written against: a menu is a way of asking, not a second
 * implementation of what is asked for.
 *
 * Opening it, walking it and dismissing it are rendering, so every dataset-wide
 * pass stays at zero — and hiding a column from it is column layout, which the
 * pipeline never reads. The three that *are* work must still happen, exactly
 * once each: an invariant suite saying only "do less" is satisfied by a menu
 * whose items do nothing at all.
 */
describe('what the context menu is allowed to recompute', () => {
  function mountTable(props: Record<string, unknown> = {}) {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 25 })
        const source = useLocalDataSource<Employee>(rows, employeeColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(DataTable as never, {
            columns: employeeColumns,
            source,
            state,
            contextMenu: true,
            ...props,
          })
      },
    })
    return mount(Host, { attachTo: document.body })
  }

  async function settle(): Promise<void> {
    await nextTick()
    await nextTick()
    await nextTick()
  }

  /** The first body cell of a column, by right-click. */
  async function openOn(columnId: string): Promise<void> {
    const cell = document
      .querySelector('.vt-tbody .vt-tr')
      ?.querySelector<HTMLElement>(`.vt-td[data-column="${columnId}"]`)
    cell!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await settle()
  }

  function press(action: string): void {
    document
      .querySelector<HTMLButtonElement>(`.vt-context-menu [data-action="${action}"]`)!
      .click()
  }

  function expectNoPasses(): void {
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.aggregateRow).toBe(0)
    expect(counters.flatten).toBe(0)
    expect(counters.tree).toBe(0)
    expect(counters.walk).toBe(0)
  }

  it('opening and dismissing it does not reach the pipeline', async () => {
    const wrapper = mountTable()
    await settle()
    reset()

    await openOn('department')
    expect(document.querySelector('.vt-context-menu')).not.toBeNull()
    expectNoPasses()

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await settle()
    expect(document.querySelector('.vt-context-menu')).toBeNull()
    expectNoPasses()
    wrapper.unmount()
  })

  it('hiding a column from it does not either', async () => {
    const wrapper = mountTable()
    await settle()
    await openOn('department')
    reset()

    press('hide')
    await settle()

    expect(document.querySelector('.vt-th[data-column="department"]')).toBeNull()
    // Column layout, which no pipeline stage reads — the same rule a hide from
    // the columns menu follows.
    expectNoPasses()
    wrapper.unmount()
  })

  it('filtering from it costs one filter pass, and one sort', async () => {
    const wrapper = mountTable()
    await settle()
    await openOn('department')
    reset()

    press('filter')
    await settle()

    // The work that was asked for, once. The sort runs because the surviving
    // rows are a new list, which is the ordinary cost of a filter — not the
    // menu's.
    // The work that was asked for, once each: a narrower row set is a new list,
    // so the sort over it is the ordinary cost of a filter rather than the
    // menu's.
    expect(counters.filter).toBe(1)
    expect(counters.sort).toBe(1)
    wrapper.unmount()
  })

  it('grouping from it builds the tree, without re-filtering or re-sorting', async () => {
    const wrapper = mountTable()
    await settle()
    await openOn('department')
    reset()

    press('group')
    await settle()

    // Client-side grouping rearranges rows that are already in hand: the tree
    // is built over them, and neither dataset pass upstream of it runs again.
    // The tree over rows already in hand, and the page gathered into bands —
    // the same single sort turning the page costs. Neither dataset pass
    // upstream of the tree runs again: only `groupBy` moved.
    expect(counters.tree).toBe(1)
    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(1)
    wrapper.unmount()
  })

  it('sorting from it re-sorts exactly once, and re-filters nothing', async () => {
    const wrapper = mountTable()
    await settle()
    await openOn('salary')
    reset()

    press('sort-desc')
    await settle()

    expect(counters.sort).toBe(1)
    // The row set did not change, so the filter must not run again — the stages
    // depend on query *fields*, and only `sort` moved.
    expect(counters.filter).toBe(0)
    wrapper.unmount()
  })
})

describe('what a locale change is allowed to recompute', () => {
  function mountTable() {
    const labels = shallowRef<Record<string, string>>({})
    const locale = shallowRef<string | undefined>(undefined)
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 25, initialGroupBy: ['department'] })
        const source = useLocalDataSource<Employee>(rows, employeeColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(DataTable as never, {
            columns: employeeColumns,
            source,
            state,
            labels: labels.value,
            locale: locale.value,
          })
      },
    })
    return { wrapper: mount(Host, { attachTo: document.body }), labels, locale }
  }

  async function settle(): Promise<void> {
    await nextTick()
    await nextTick()
    await nextTick()
  }

  it('rewording a label reaches no stage', async () => {
    const { wrapper, labels } = mountTable()
    await settle()
    reset()

    labels.value = { search: 'Find' }
    await settle()

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.aggregateRow).toBe(0)
    expect(counters.tree).toBe(0)
    expect(counters.walk).toBe(0)
    wrapper.unmount()
  })

  it('rewording the blank group rebuilds the bands once and reaches no other stage', async () => {
    const { wrapper, labels } = mountTable()
    await settle()
    reset()

    labels.value = { blankGroup: 'Empty' }
    await settle()

    expect(counters.filter).toBe(0)
    expect(counters.sort).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.aggregate).toBe(0)
    expect(counters.tree).toBe(1)
    expect(counters.walk).toBe(1)
    // The rebuilt tree totals each band once; the number is the bands on the page.
    expect(counters.aggregateRow).toBe(wrapper.findAll('.vt-group-row').length)
    wrapper.unmount()
  })

  it('setting the locale re-orders the bands once and filters nothing', async () => {
    const { wrapper, locale } = mountTable()
    await settle()
    reset()

    locale.value = 'ru-RU'
    await settle()

    expect(counters.filter).toBe(0)
    expect(counters.count).toBe(0)
    expect(counters.sort).toBe(1)
    // The re-order moves the page's rows, so the page is gathered into bands
    // once (one tree, one walk) and each band is totalled once: six row totals
    // as measured, and no whole-set aggregate or flatten.
    expect(counters.tree).toBe(1)
    expect(counters.walk).toBe(1)
    expect(counters.aggregateRow).toBe(6)
    expect(counters.aggregate).toBe(0)
    expect(counters.flatten).toBe(0)
    wrapper.unmount()
  })
})
