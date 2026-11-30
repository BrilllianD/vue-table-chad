import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { useServerDataSource } from '../src/core/useServerDataSource'
import { useTableState } from '../src/core/useTableState'
import { usePagination } from '../src/core/usePagination'
import { conditionsFilter, valuesFilter } from '../src/core/filters/model'
import { groupPathKey } from '../src/core/grouping'
import type { ConditionsFilter, FetchParams, FetchResult } from '../src/core/types'

interface Row {
  id: number
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function setup(
  fetcher: (params: FetchParams) => Promise<FetchResult<Row>>,
  options = {},
) {
  const scope = effectScope()
  const result = scope.run(() => {
    const state = useTableState({ pageSize: 10 })
    const source = useServerDataSource<Row>(fetcher, state.query, { debounceMs: 50, ...options })
    return { state, source }
  })!
  return { ...result, dispose: () => scope.stop() }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useServerDataSource', () => {
  it('fetches immediately and exposes rows and total', async () => {
    const fetcher = vi.fn(async () => ({ rows: [{ id: 1 }], total: 42 }))
    const { source, dispose } = setup(fetcher)

    expect(source.loading.value).toBe(true)
    expect(source.initialLoading.value).toBe(true)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    expect(source.rows.value).toEqual([{ id: 1 }])
    expect(source.total.value).toBe(42)
    expect(source.initialLoading.value).toBe(false)
    expect(source.remote).toBe(true)
    dispose()
  })

  it('does not send incomplete rules to the fetcher', async () => {
    const fetcher = vi.fn(async (_params: FetchParams) => ({ rows: [] as Row[], total: 0 }))
    const { state, source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    state.setFilter(
      'name',
      conditionsFilter(
        [
          { operator: 'contains', value: 'x' },
          { operator: 'contains', value: '' },
        ],
        'or',
      ),
    )
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))

    const { query } = fetcher.mock.calls[1]![0]
    expect((query.filters.name as ConditionsFilter).rules).toHaveLength(1)
    dispose()
  })

  it('passes the query through to the fetcher', async () => {
    const fetcher = vi.fn(async (_params: FetchParams) => ({ rows: [] as Row[], total: 0 }))
    const { state, source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    state.setFilter('department', valuesFilter(['Engineering']))
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))

    const { query } = fetcher.mock.calls[1]![0]
    expect(query.filters.department).toEqual({
      kind: 'values',
      include: ['Engineering'],
      includeBlanks: false,
    })
    dispose()
  })

  it('does NOT let a slow earlier response overwrite a fast later one', async () => {
    const first = deferred<FetchResult<Row>>()
    const second = deferred<FetchResult<Row>>()
    const responses = [first, second]
    let call = 0
    const fetcher = vi.fn(() => responses[call++]!.promise)

    const { state, source, dispose } = setup(fetcher, { debounceMs: 0 })
    await nextTick()

    state.setPage(2)
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))

    // The second request finishes first...
    second.resolve({ rows: [{ id: 2 }], total: 2 })
    await vi.waitFor(() => expect(source.rows.value).toEqual([{ id: 2 }]))

    // ...then the stale first one lands and must be ignored.
    first.resolve({ rows: [{ id: 1 }], total: 1 })
    await nextTick()
    await nextTick()

    expect(source.rows.value).toEqual([{ id: 2 }])
    expect(source.total.value).toBe(2)
    dispose()
  })

  it('aborts the in-flight request when a new one starts', async () => {
    const signals: AbortSignal[] = []
    const fetcher = vi.fn(({ signal }: FetchParams) => {
      signals.push(signal)
      return new Promise<FetchResult<Row>>(() => {})
    })

    const { state, dispose } = setup(fetcher, { debounceMs: 0 })
    await nextTick()
    state.setPage(2)
    await vi.waitFor(() => expect(signals).toHaveLength(2))

    expect(signals[0]!.aborted).toBe(true)
    expect(signals[1]!.aborted).toBe(false)
    dispose()
  })

  it('debounces filter changes but never debounces paging', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { state, dispose } = setup(fetcher, { debounceMs: 50 })
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))

    state.setSearch('a')
    state.setSearch('ab')
    state.setSearch('abc')
    // All three keystrokes coalesce into one request.
    await nextTick()
    await vi.advanceTimersByTimeAsync(49)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetcher).toHaveBeenCalledTimes(2)

    // Paging fires on the next tick, long before the 50ms debounce would elapse.
    state.setPage(2)
    await nextTick()
    expect(fetcher).toHaveBeenCalledTimes(3)
    dispose()
  })

  it('keeps the previous rows visible while loading by default', async () => {
    let resolveSecond!: (value: FetchResult<Row>) => void
    let call = 0
    const fetcher = vi.fn(() => {
      call += 1
      if (call === 1) return Promise.resolve({ rows: [{ id: 1 }], total: 1 })
      return new Promise<FetchResult<Row>>((resolve) => {
        resolveSecond = resolve
      })
    })

    const { state, source, dispose } = setup(fetcher, { debounceMs: 0 })
    await vi.waitFor(() => expect(source.rows.value).toEqual([{ id: 1 }]))

    state.setPage(2)
    await vi.waitFor(() => expect(source.loading.value).toBe(true))
    expect(source.rows.value).toEqual([{ id: 1 }])

    resolveSecond({ rows: [{ id: 2 }], total: 2 })
    await vi.waitFor(() => expect(source.rows.value).toEqual([{ id: 2 }]))
    dispose()
  })

  it('clears rows while loading when keepPreviousData is off', async () => {
    let call = 0
    const fetcher = vi.fn(() => {
      call += 1
      if (call === 1) return Promise.resolve({ rows: [{ id: 1 }], total: 1 })
      return new Promise<FetchResult<Row>>(() => {})
    })

    const { state, source, dispose } = setup(fetcher, { debounceMs: 0, keepPreviousData: false })
    await vi.waitFor(() => expect(source.rows.value).toEqual([{ id: 1 }]))

    state.setPage(2)
    await vi.waitFor(() => expect(source.rows.value).toEqual([]))
    dispose()
  })

  it('clears the total with the rows when a fetch fails under keepPreviousData: false', async () => {
    let call = 0
    const fetcher = vi.fn(async () => {
      call += 1
      if (call === 1) return { rows: [{ id: 1 }], total: 42 }
      throw new Error('boom')
    })
    const { state, source, dispose } = setup(fetcher, { debounceMs: 0, keepPreviousData: false })
    await vi.waitFor(() => expect(source.total.value).toBe(42))

    state.setPage(2)
    await vi.waitFor(() => expect(source.error.value).not.toBeNull())
    expect(source.rows.value).toEqual([])
    expect(source.total.value).toBe(0)
    dispose()
  })

  it('keeps rows and total when a fetch fails under keepPreviousData', async () => {
    let call = 0
    const fetcher = vi.fn(async () => {
      call += 1
      if (call === 1) return { rows: [{ id: 1 }], total: 42 }
      throw new Error('boom')
    })
    const { state, source, dispose } = setup(fetcher, { debounceMs: 0 })
    await vi.waitFor(() => expect(source.total.value).toBe(42))

    state.setPage(2)
    await vi.waitFor(() => expect(source.error.value).not.toBeNull())
    expect(source.rows.value).toEqual([{ id: 1 }])
    expect(source.total.value).toBe(42)
    dispose()
  })

  it('does not refetch a page-1 set it already holds in full when the page size changes', async () => {
    const fetcher = vi.fn(async () => ({ rows: [{ id: 1 }, { id: 2 }, { id: 3 }], total: 3 }))
    const { state, source, dispose } = setup(fetcher, { debounceMs: 0 })
    await vi.waitFor(() => expect(source.total.value).toBe(3))
    expect(fetcher).toHaveBeenCalledTimes(1)

    state.setPageSize(3)
    await nextTick()
    expect(fetcher).toHaveBeenCalledTimes(1)
    state.setPageSize(50)
    await nextTick()
    expect(fetcher).toHaveBeenCalledTimes(1)

    state.setPageSize(2)
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    dispose()
  })

  it('captures a fetch error without wedging loading on', async () => {
    const onError = vi.fn()
    const fetcher = vi.fn(async () => {
      throw new Error('boom')
    })
    const { source, dispose } = setup(fetcher, { onError })

    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    expect((source.error.value as Error).message).toBe('boom')
    expect(onError).toHaveBeenCalledOnce()
    dispose()
  })

  it('refresh() refetches the same query', async () => {
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))

    source.refresh()
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    dispose()
  })

  it('skips the initial fetch when immediate is false', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { dispose } = setup(fetcher, { immediate: false })
    await vi.advanceTimersByTimeAsync(50)
    expect(fetcher).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    dispose()
  })

  it('aborts the in-flight request when the scope is disposed', async () => {
    const signals: AbortSignal[] = []
    const fetcher = vi.fn(({ signal }: FetchParams) => {
      signals.push(signal)
      return new Promise<FetchResult<Row>>(() => {})
    })
    const { dispose } = setup(fetcher)
    await vi.waitFor(() => expect(signals).toHaveLength(1))

    dispose()
    expect(signals[0]!.aborted).toBe(true)
  })

  it('excludes the column\'s own filter when fetching its facets', async () => {
    const fetchFacets = vi.fn(async (_columnId: string, _params: FetchParams) => [
      { value: 'Engineering', count: 3 },
    ])
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { state, source, dispose } = setup(fetcher, { fetchFacets })

    state.setFilter('department', valuesFilter(['Engineering']))
    state.setFilter('active', valuesFilter([true]))
    await source.facets('department')

    const [columnId, params] = fetchFacets.mock.calls[0]!
    expect(columnId).toBe('department')
    // Own filter dropped, every other filter kept.
    expect(params.query.filters.department).toBeUndefined()
    expect(params.query.filters.active).toBeDefined()
    dispose()
  })

  it('caches facet requests per column and filter shape', async () => {
    const fetchFacets = vi.fn(async () => [{ value: 'Engineering', count: 3 }])
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { source, dispose } = setup(fetcher, { fetchFacets })

    await source.facets('department')
    await source.facets('department')
    expect(fetchFacets).toHaveBeenCalledTimes(1)

    source.refresh()
    await source.facets('department')
    expect(fetchFacets).toHaveBeenCalledTimes(2)
    dispose()
  })

  // Sort reorders rows without changing which ones match, so it must not be
  // part of the facet cache key — every header click would refetch otherwise.
  it('does not refetch facets when only the sort changes', async () => {
    const fetchFacets = vi.fn(async () => [{ value: 'Engineering', count: 3 }])
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { state, source, dispose } = setup(fetcher, { fetchFacets })

    await source.facets('department')
    state.setSort('salary', 'desc')
    await source.facets('department')
    expect(fetchFacets).toHaveBeenCalledTimes(1)

    // A filter change does invalidate them, because it changes what matches.
    state.setFilter('active', valuesFilter([true]))
    await source.facets('department')
    expect(fetchFacets).toHaveBeenCalledTimes(2)
    dispose()
  })

  it('gives facet requests a signal that refresh actually aborts', async () => {
    const pending = deferred<Array<{ value: string; count: number }>>()
    const signals: AbortSignal[] = []
    const fetchFacets = vi.fn(async (_columnId: string, params: FetchParams) => {
      signals.push(params.signal)
      return pending.promise
    })
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { source, dispose } = setup(fetcher, { fetchFacets })

    void source.facets('department').catch(() => {})
    await nextTick()
    expect(signals[0]!.aborted).toBe(false)

    source.refresh()
    expect(signals[0]!.aborted).toBe(true)
    pending.resolve([])
    dispose()
  })

  it('drops a failed facet request from the cache so it can be retried', async () => {
    let attempt = 0
    const fetchFacets = vi.fn(async () => {
      attempt += 1
      if (attempt === 1) throw new Error('facet endpoint down')
      return [{ value: 'Engineering', count: 3 }]
    })
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { source, dispose } = setup(fetcher, { fetchFacets })

    await expect(source.facets('department')).rejects.toThrow('facet endpoint down')
    await expect(source.facets('department')).resolves.toEqual([
      { value: 'Engineering', count: 3 },
    ])
    dispose()
  })

  it('returns no facets when the caller supplied no facet fetcher', async () => {
    const fetcher = vi.fn(async () => ({ rows: [], total: 0 }))
    const { source, dispose } = setup(fetcher)
    expect(await source.facets('department')).toEqual([])
    dispose()
  })
})

describe('useServerDataSource group counts', () => {
  const grouped = (options: Record<string, unknown> = {}) => {
    const scope = effectScope()
    const result = scope.run(() => {
      const state = useTableState({ pageSize: 10, groupMode: 'server', initialGroupBy: ['dept'] })
      const fetcher = vi.fn(async (): Promise<FetchResult<Row>> => ({
        rows: [{ id: 1 }],
        total: 9,
        ...options,
      }))
      const source = useServerDataSource<Row>(fetcher, state.query, { debounceMs: 0 })
      return { state, source }
    })!
    return { ...result, dispose: () => scope.stop() }
  }

  it('answers groupCounts keyed by path, only for the grouping it was reported for', async () => {
    const { source, dispose } = grouped({
      groups: [
        { path: ['Eng'], count: 5 },
        { path: ['Eng', null], count: 2 },
        { path: [], count: 1 },
        { path: ['a', 'b', 'c'], count: 1 },
      ],
    })
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    const counts = source.groupCounts!(['dept'])!
    expect(counts.get(groupPathKey(['Eng']))).toBe(5)
    expect(counts.size).toBe(1)
    expect(source.groupCounts!(['dept', 'team'])).toBeUndefined()
    expect(source.groupCounts!(['other'])).toBeUndefined()
    dispose()
  })

  it('answers undefined when the fetcher omits groups', async () => {
    const { source, dispose } = grouped()
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    expect(source.groupCounts!(['dept'])).toBeUndefined()
    dispose()
  })
})

describe('usePagination', () => {
  it('computes page count, row range and boundaries', () => {
    const scope = effectScope()
    const page = { value: 2 }
    const pagination = scope.run(() => usePagination(() => page.value, 10, 95))!

    expect(pagination.pageCount.value).toBe(10)
    expect(pagination.firstRow.value).toBe(11)
    expect(pagination.lastRow.value).toBe(20)
    expect(pagination.canPrev.value).toBe(true)
    expect(pagination.canNext.value).toBe(true)
    scope.stop()
  })

  it('clamps a page index beyond the end', () => {
    const scope = effectScope()
    const pagination = scope.run(() => usePagination(99, 10, 25))!
    expect(pagination.page.value).toBe(3)
    expect(pagination.canNext.value).toBe(false)
    scope.stop()
  })

  it('handles an empty result set', () => {
    const scope = effectScope()
    const pagination = scope.run(() => usePagination(1, 10, 0))!
    expect(pagination.pageCount.value).toBe(1)
    expect(pagination.firstRow.value).toBe(0)
    expect(pagination.lastRow.value).toBe(0)
    scope.stop()
  })

  it('builds page items with ellipses only when needed', () => {
    const scope = effectScope()
    const short = scope.run(() => usePagination(1, 10, 50))!
    expect(short.items.value).toEqual([1, 2, 3, 4, 5])

    const middle = scope.run(() => usePagination(10, 10, 200))!
    expect(middle.items.value).toEqual([1, 'ellipsis', 9, 10, 11, 'ellipsis', 20])

    const start = scope.run(() => usePagination(1, 10, 200))!
    expect(start.items.value).toEqual([1, 2, 3, 4, 5, 'ellipsis', 20])

    const end = scope.run(() => usePagination(20, 10, 200))!
    expect(end.items.value).toEqual([1, 'ellipsis', 16, 17, 18, 19, 20])

    // An ellipsis never stands for a single page.
    const nearStart = scope.run(() => usePagination(4, 10, 200))!
    expect(nearStart.items.value).toEqual([1, 2, 3, 4, 5, 'ellipsis', 20])

    const nearEnd = scope.run(() => usePagination(17, 10, 200))!
    expect(nearEnd.items.value).toEqual([1, 'ellipsis', 16, 17, 18, 19, 20])
    scope.stop()
  })

  it('emits onChange only for real moves', () => {
    const scope = effectScope()
    const onChange = vi.fn()
    const pagination = scope.run(() => usePagination(1, 10, 100, { onChange }))!

    pagination.next()
    expect(onChange).toHaveBeenCalledWith(2)

    pagination.prev()
    expect(onChange).toHaveBeenCalledTimes(1) // already on page 1, no move

    pagination.last()
    expect(onChange).toHaveBeenLastCalledWith(10)
    scope.stop()
  })
})
