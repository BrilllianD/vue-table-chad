import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, effectScope, h, ref, shallowRef } from 'vue'
import { mount } from '@vue/test-utils'
import { createTableLabels } from '../src/core/plugin'
import type { ColumnDef } from '../src/core/types'
import { useLocalDataSource, type LocalDataSourceOptions } from '../src/core/useLocalDataSource'
import { useTableState } from '../src/core/useTableState'
import { computeFacets } from '../src/core/filters/facets'
import { conditionsFilter, valuesFilter } from '../src/core/filters/model'
import { names, people, personColumns } from './fixtures'

function setup() {
  const scope = effectScope()
  const result = scope.run(() => {
    const state = useTableState({ pageSize: 3 })
    // Synchronous: these assert what the pipeline produces, not when. The
    // debounce has its own block at the bottom of the file.
    const source = useLocalDataSource(people, personColumns, state.query, { debounceMs: 0 })
    return { state, source }
  })!
  return { ...result, dispose: () => scope.stop() }
}

describe('useLocalDataSource', () => {
  it('paginates and reports the unpaginated total', () => {
    const { state, source, dispose } = setup()
    expect(source.total.value).toBe(7)
    expect(source.rows.value).toHaveLength(3)

    state.setPage(3)
    expect(source.rows.value).toHaveLength(1)
    dispose()
  })

  it('clamps a page index left over from a bigger result set', () => {
    const { state, source, dispose } = setup()
    state.setPage(3)
    state.setFilter('department', valuesFilter(['Engineering']))
    // setFilter resets to page 1; force the stale index back to prove clamping.
    state.page.value = 9
    expect(source.rows.value.length).toBeGreaterThan(0)
    expect(names(source.rows.value)).toEqual(['Ada Lovelace', 'Grace Hopper'])
    dispose()
  })

  it('applies filter then sort then slice', () => {
    const { state, source, dispose } = setup()
    state.setFilter('salary', conditionsFilter([{ operator: 'gte', value: 120000 }]))
    state.setSort('salary', 'desc')
    expect(source.total.value).toBe(4)
    expect(names(source.rows.value)).toEqual(['Barbara Liskov', 'Grace Hopper', 'Alan Turing'])
    dispose()
  })

  it('combines filters across columns with AND', () => {
    const { state, source, dispose } = setup()
    state.setFilter('department', valuesFilter(['Engineering', 'Research']))
    state.setFilter('active', valuesFilter([true]))
    expect(names(source.filteredRows.value)).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
      'Katherine Johnson',
    ])
    dispose()
  })

  it('searches across every column', () => {
    const { state, source, dispose } = setup()
    state.setSearch('research')
    expect(source.total.value).toBe(2)
    dispose()
  })

  it('reacts to the underlying array changing', () => {
    const scope = effectScope()
    const rows = ref([...people])
    const { source } = scope.run(() => {
      const state = useTableState({ pageSize: 100 })
      return { source: useLocalDataSource(rows, personColumns, state.query) }
    })!
    expect(source.total.value).toBe(7)
    rows.value = rows.value.slice(0, 2)
    expect(source.total.value).toBe(2)
    scope.stop()
  })

  it('recomputes on refresh() when rows were mutated in place', () => {
    const scope = effectScope()
    const rows = [...people]
    const { source } = scope.run(() => {
      const state = useTableState({ pageSize: 100 })
      return { source: useLocalDataSource(() => rows, personColumns, state.query) }
    })!
    expect(source.total.value).toBe(7)
    rows.pop()
    source.refresh()
    expect(source.total.value).toBe(6)
    scope.stop()
  })

  it('exposes itself as a local source', () => {
    const { source, dispose } = setup()
    expect(source.remote).toBe(false)
    expect(source.loading.value).toBe(false)
    dispose()
  })
})

describe('facets', () => {
  const departmentColumn = personColumns.find((c) => c.id === 'department')!
  const salaryColumn = personColumns.find((c) => c.id === 'salary')!

  it('lists distinct values with counts, blanks last', () => {
    const facets = computeFacets(people, personColumns, departmentColumn, {
      filters: {},
      globalSearch: '',
    })
    expect(facets.map((f) => f.value)).toEqual(['Engineering', 'Research', 'Support', null])
    expect(facets.find((f) => f.value === 'Engineering')!.count).toBe(2)
    expect(facets.at(-1)!.count).toBe(1)
  })

  it('narrows when ANOTHER column is filtered', () => {
    const facets = computeFacets(people, personColumns, departmentColumn, {
      filters: { active: valuesFilter([false]) },
      globalSearch: '',
    })
    // Only Alan (Research) and Item 10 (Support) are inactive.
    expect(facets.map((f) => f.value)).toEqual(['Research', 'Support'])
  })

  it('ignores the column\'s OWN filter, so unchecked values stay re-checkable', () => {
    const facets = computeFacets(people, personColumns, departmentColumn, {
      filters: { department: valuesFilter(['Engineering'], false) },
      globalSearch: '',
    })
    // Support and Research must still be offered even though they are filtered out.
    expect(facets.map((f) => f.value)).toEqual(['Engineering', 'Research', 'Support', null])
  })

  it('sorts numeric facets numerically', () => {
    const facets = computeFacets(people, personColumns, salaryColumn, {
      filters: {},
      globalSearch: '',
    })
    const values = facets.map((f) => f.value).filter((v): v is number => typeof v === 'number')
    expect(values).toEqual([...values].sort((a, b) => a - b))
  })

  it('keeps declared enum options that no row currently uses', () => {
    const withOptions = { ...departmentColumn, options: ['Engineering', 'Research', 'Support', 'Legal'] }
    const facets = computeFacets(people, personColumns, withOptions, { filters: {}, globalSearch: '' })
    const legal = facets.find((f) => f.value === 'Legal')
    expect(legal).toBeDefined()
    expect(legal!.count).toBe(0)
  })

  it('is available through the data source', async () => {
    const { source, dispose } = setup()
    const facets = await source.facets('department')
    expect(facets.map((f) => f.value)).toContain('Engineering')
    expect(source.facetsSync('nope')).toEqual([])
    dispose()
  })
})

describe('useTableState', () => {
  it('resets to page 1 whenever the result shape changes', () => {
    const scope = effectScope()
    const state = scope.run(() => useTableState({ pageSize: 3 }))!
    state.setPage(3)
    state.setFilter('department', valuesFilter(['Engineering']))
    expect(state.page.value).toBe(1)

    state.setPage(3)
    state.setSearch('x')
    expect(state.page.value).toBe(1)

    state.setPage(3)
    state.setSort('name', 'asc')
    expect(state.page.value).toBe(1)

    state.setPage(3)
    state.clearSort()
    expect(state.page.value).toBe(1)
    scope.stop()
  })

  it('drops no-op filters instead of storing them', () => {
    const scope = effectScope()
    const state = scope.run(() => useTableState())!
    state.setFilter('name', valuesFilter(null))
    expect(state.filters.value.name).toBeUndefined()
    expect(state.hasActiveFilters.value).toBe(false)

    state.setFilter('name', valuesFilter(['Ada Lovelace']))
    expect(state.activeFilterIds.value).toEqual(['name'])

    state.clearAllFilters()
    expect(state.hasActiveFilters.value).toBe(false)
    scope.stop()
  })

  it('tracks multi-sort direction and position per column', () => {
    const scope = effectScope()
    const state = scope.run(() => useTableState())!
    state.toggleSort('department', true)
    state.toggleSort('salary', true)
    expect(state.sortFor('department')).toBe('asc')
    expect(state.sortIndexFor('salary')).toBe(2)
    expect(state.sortIndexFor('name')).toBe(0)
    scope.stop()
  })

  it('mirrors an external state ref both ways', () => {
    const scope = effectScope()
    const external = ref({ sort: [], filters: {}, groupBy: [], page: 2, pageSize: 10, globalSearch: '' })
    const state = scope.run(() => useTableState({ state: external }))!
    expect(state.page.value).toBe(2)

    state.setPage(5)
    expect(external.value.page).toBe(5)
    scope.stop()
  })

  it('exposes a query object that stays reactive', () => {
    const scope = effectScope()
    const { state, seen } = scope.run(() => {
      const s = useTableState({ pageSize: 5 })
      const seen = computed(() => s.query.value.pageSize)
      return { state: s, seen }
    })!
    expect(seen.value).toBe(5)
    state.setPageSize(50)
    expect(seen.value).toBe(50)
    scope.stop()
  })
})

describe('debounced search', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('coalesces a burst of keystrokes into one pass', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const { state, source } = scope.run(() => {
      const state = useTableState({ pageSize: 100 })
      const source = useLocalDataSource(people, personColumns, state.query, { debounceMs: 150 })
      return { state, source }
    })!

    for (const term of ['r', 're', 'res', 'rese', 'resea', 'research']) state.setSearch(term)
    // Still showing everything: nothing has settled yet.
    expect(source.total.value).toBe(7)
    // The query is truthful throughout — only the filter lags.
    expect(state.globalSearch.value).toBe('research')

    vi.advanceTimersByTime(150)
    expect(source.total.value).toBe(2)
    scope.stop()
  })

  it('restores every row the moment the box is cleared', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const { state, source } = scope.run(() => {
      const state = useTableState({ pageSize: 100 })
      const source = useLocalDataSource(people, personColumns, state.query, { debounceMs: 150 })
      return { state, source }
    })!

    state.setSearch('research')
    vi.advanceTimersByTime(150)
    expect(source.total.value).toBe(2)

    // No wait: emptying can only widen the result, so there is nothing to
    // coalesce and nothing that could flash.
    state.setSearch('')
    expect(source.total.value).toBe(7)
    scope.stop()
  })

  it('is genuinely absent at debounceMs: 0, not merely brief', () => {
    const scope = effectScope()
    const { state, source } = scope.run(() => {
      const state = useTableState({ pageSize: 100 })
      const source = useLocalDataSource(people, personColumns, state.query, { debounceMs: 0 })
      return { state, source }
    })!

    state.setSearch('research')
    expect(source.total.value).toBe(2)
    scope.stop()
  })
})

describe('useLocalDataSource locale', () => {
  interface Name {
    name: string
  }
  const data = ['z', 'a', 'я', 'а'].map((name) => ({ name }))
  const columns: ColumnDef<Name>[] = [{ id: 'name', type: 'text' }]

  function ordered(locale: Parameters<typeof useLocalDataSource<Name>>[3] extends infer O ? O : never) {
    const scope = effectScope()
    const state = useTableState({ pageSize: 10 })
    state.setSort('name', 'asc')
    const source = scope.run(() =>
      useLocalDataSource<Name>(data, columns, state.query, { debounceMs: 0, ...locale }),
    )!
    return { source, stop: () => scope.stop() }
  }
  const namesOf = (rows: Name[]) => rows.map((row) => row.name)

  it('orders by an explicit locale, and re-orders when a ref changes', () => {
    const fixed = ordered({ locale: 'ru-RU' })
    expect(namesOf(fixed.source.rows.value)).toEqual(['а', 'я', 'a', 'z'])
    fixed.stop()

    const locale = shallowRef<string | undefined>('ru-RU')
    const live = ordered({ locale })
    expect(namesOf(live.source.rows.value)).toEqual(['а', 'я', 'a', 'z'])
    locale.value = 'en-US'
    expect(namesOf(live.source.rows.value)).toEqual(['a', 'z', 'а', 'я'])
    live.stop()
  })

  function inSetup(options: { locale?: LocalDataSourceOptions['locale'] }) {
    let result: string[] = []
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 10 })
        state.setSort('name', 'asc')
        const source = useLocalDataSource<Name>(data, columns, state.query, {
          debounceMs: 0,
          ...options,
        })
        result = namesOf(source.rows.value)
        return () => h('div')
      },
    })
    mount(Host, { global: { plugins: [createTableLabels({ locale: 'ru-RU' })] } }).unmount()
    return result
  }

  it('inherits the plugin locale when created in a setup, and an explicit one wins', () => {
    expect(inSetup({})).toEqual(['а', 'я', 'a', 'z'])
    expect(inSetup({ locale: 'en-US' })).toEqual(['a', 'z', 'а', 'я'])
  })

  it('falls back to the plugin locale when the option yields undefined, and a tag wins', () => {
    const tag = shallowRef<string | undefined>(undefined)
    let source!: ReturnType<typeof useLocalDataSource<Name>>
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 10 })
        state.setSort('name', 'asc')
        source = useLocalDataSource<Name>(data, columns, state.query, {
          debounceMs: 0,
          locale: () => tag.value,
        })
        return () => h('div')
      },
    })
    const wrapper = mount(Host, { global: { plugins: [createTableLabels({ locale: 'ru-RU' })] } })
    expect(namesOf(source.rows.value)).toEqual(['а', 'я', 'a', 'z'])
    tag.value = 'en-US'
    expect(namesOf(source.rows.value)).toEqual(['a', 'z', 'а', 'я'])
    tag.value = undefined
    expect(namesOf(source.rows.value)).toEqual(['а', 'я', 'a', 'z'])
    wrapper.unmount()
  })

  it('still passes nullsLast: false to the sort when a locale is set', () => {
    const blanks = [{ name: 'b' }, { name: '' }, { name: 'a' }]
    const state = useTableState({ pageSize: 10 })
    state.setSort('name', 'asc')
    const scope = effectScope()
    const source = scope.run(() =>
      useLocalDataSource<Name>(blanks, columns, state.query, {
        debounceMs: 0,
        nullsLast: false,
        locale: 'en-US',
      }),
    )!
    expect(namesOf(source.rows.value)).toEqual(['', 'a', 'b'])
    scope.stop()
  })
})
