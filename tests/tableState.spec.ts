import { describe, expect, it } from 'vitest'
import { computed, ref } from 'vue'
import { valuesFilter } from '../src/core/filters/model'
import type { QueryState } from '../src/core/types'
import { createQueryState, DEFAULT_PAGE_SIZE, useTableState } from '../src/core/useTableState'

/**
 * The query's defaults, which no other spec asserts because every other spec
 * passes them explicitly.
 *
 * `pageSize` in particular is read from four places — `createQueryState`,
 * `TableRoot`, `DataTable` and a standalone `TablePagination` — and three of
 * them get there by declaring no default at all. That only stays true if
 * something checks the fourth.
 */
describe('query defaults', () => {
  it('pages ten rows at a time', () => {
    expect(DEFAULT_PAGE_SIZE).toBe(10)
    expect(createQueryState().pageSize).toBe(DEFAULT_PAGE_SIZE)
    expect(useTableState().pageSize.value).toBe(DEFAULT_PAGE_SIZE)
  })

  it('lets a caller say otherwise', () => {
    expect(createQueryState({ pageSize: 25 }).pageSize).toBe(25)
    expect(useTableState({ pageSize: 25 }).pageSize.value).toBe(25)
  })

  it('starts on the first page, unsorted, unfiltered and ungrouped', () => {
    // The rest of the shape, so a stray default added later has to be
    // deliberate rather than merely unnoticed.
    expect(createQueryState()).toEqual({
      sort: [],
      filters: {},
      groupBy: [],
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      globalSearch: '',
    })
  })
})

describe('the external mirror', () => {
  /** A writable computed, as a router-backed query would be: every write is observable. */
  function mirrored() {
    const store = ref(createQueryState({ pageSize: 25 }))
    const writes: QueryState[] = []
    const external = computed<QueryState>({
      get: () => store.value,
      set: (value) => {
        writes.push(JSON.parse(JSON.stringify(value)) as QueryState)
        store.value = value
      },
    })
    const state = useTableState({ pageSize: 25, state: external })
    state.setPage(3)
    writes.length = 0
    return { state, writes }
  }

  it.each([
    ['setFilter', (s: ReturnType<typeof useTableState>) => s.setFilter('department', valuesFilter(['Engineering']))],
    ['setSort', (s: ReturnType<typeof useTableState>) => s.setSort('name', 'asc')],
    ['setSearch', (s: ReturnType<typeof useTableState>) => s.setSearch('x')],
    ['reset', (s: ReturnType<typeof useTableState>) => s.reset()],
  ])('%s publishes one finished query, not one write per field', (_name, act) => {
    const { state, writes } = mirrored()
    act(state)
    expect(writes).toHaveLength(1)
    expect(writes[0]!.page).toBe(1)
  })

  it('clearing filters that are not set publishes only the page write', () => {
    const { state, writes } = mirrored()
    state.setPage(1)
    writes.length = 0
    state.clearAllFilters()
    expect(writes).toHaveLength(0)
  })
})
