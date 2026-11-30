import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useInfiniteDataSource } from '../src/core/useInfiniteDataSource'
import { useTableState } from '../src/core/useTableState'
import { valuesFilter } from '../src/core/filters/model'
import { groupPathKey } from '../src/core/grouping'
import type { FetchParams, FetchResult } from '../src/core/types'

/**
 * A source that grows.
 *
 * Everything here is about the one difference from `useServerDataSource`: a
 * page replaces the list, and a *further* page is added to the end of it. The
 * two failure modes that follow are appending the wrong page and appending the
 * same one twice, and both are what the guards below exist for.
 */

interface Row {
  id: number
}

const TOTAL = 250

/** A server holding `TOTAL` rows, answering whatever page it is asked for. */
function pagedServer() {
  const calls: { page: number; pageSize: number }[] = []
  const fetcher = async ({ query }: FetchParams): Promise<FetchResult<Row>> => {
    calls.push({ page: query.page, pageSize: query.pageSize })
    const from = (query.page - 1) * query.pageSize
    const rows = Array.from(
      { length: Math.max(0, Math.min(query.pageSize, TOTAL - from)) },
      (_, index) => ({ id: from + index }),
    )
    return { rows, total: TOTAL }
  }
  return { fetcher, calls }
}

function setup(
  fetcher: (params: FetchParams) => Promise<FetchResult<Row>>,
  options: Record<string, unknown> = {},
  stateOptions: Record<string, unknown> = {},
) {
  const scope = effectScope()
  const result = scope.run(() => {
    // A page size of 10 in the *state*, which this source must ignore: virtual
    // mode writes the dataset's length into it, and reading it would ask the
    // server for everything at once.
    const state = useTableState({ pageSize: 10, ...stateOptions })
    const source = useInfiniteDataSource<Row>(fetcher, state.query, {
      debounceMs: 20,
      pageSize: 100,
      ...options,
    })
    return { state, source }
  })!
  return { ...result, dispose: () => scope.stop() }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useInfiniteDataSource', () => {
  it('loads the first page immediately, and asks for its own page size', async () => {
    const { fetcher, calls } = pagedServer()
    const { source, dispose } = setup(fetcher)

    expect(source.initialLoading.value).toBe(true)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    expect(source.rows.value).toHaveLength(100)
    expect(source.total.value).toBe(TOTAL)
    expect(source.loaded.value).toBe(100)
    // The option, not `query.pageSize` — which is 10 here and would be the
    // whole dataset under `virtual`.
    expect(calls[0]).toEqual({ page: 1, pageSize: 100 })
    dispose()
  })

  it('appends the next page rather than replacing the list', async () => {
    const { fetcher, calls } = pagedServer()
    const { source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    source.loadMore()
    // A further page is not the initial load: the table stays on screen, and
    // only the footer spinner is running.
    expect(source.loadingMore.value).toBe(true)
    expect(source.initialLoading.value).toBe(false)
    expect(source.rows.value).toHaveLength(100)

    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    expect(source.rows.value).toHaveLength(200)
    expect(source.rows.value[150]).toEqual({ id: 150 })
    expect(calls[1]).toEqual({ page: 2, pageSize: 100 })
    dispose()
  })

  it('runs one request at a time, however often a scroll handler asks', async () => {
    const { fetcher, calls } = pagedServer()
    const { source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    // What a scroll handler does: call on every event and let the source
    // decide. Anything else would append page 2 three times over.
    source.loadMore()
    source.loadMore()
    source.loadMore()
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    expect(calls).toHaveLength(2)
    expect(source.rows.value).toHaveLength(200)
    dispose()
  })

  it('stops at the end of the list, and says so', async () => {
    const { fetcher, calls } = pagedServer()
    const { source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    expect(source.hasMore.value).toBe(true)

    source.loadMore()
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(200))
    source.loadMore()
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(TOTAL))

    expect(source.hasMore.value).toBe(false)
    source.loadMore()
    expect(calls).toHaveLength(3)
    dispose()
  })

  it('starts the list again when the filters change, debounced', async () => {
    const { fetcher, calls } = pagedServer()
    const { state, source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    source.loadMore()
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(200))

    state.setFilter('department', valuesFilter(['Engineering']))
    await vi.waitFor(() => expect(calls).toHaveLength(3))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    // Page 1 of the new shape, and only page 1: what "the next page" means
    // changed the moment the filters did.
    expect(calls[2]).toEqual({ page: 1, pageSize: 100 })
    expect(source.rows.value).toHaveLength(100)
    dispose()
  })

  it('coalesces a burst of keystrokes into one request', async () => {
    const { fetcher, calls } = pagedServer()
    const { state, source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    for (const term of ['a', 'ad', 'ada']) state.setSearch(term)
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    expect(calls).toHaveLength(2)
    dispose()
  })

  it('ignores the pager entirely', async () => {
    vi.useFakeTimers()
    const { fetcher, calls } = pagedServer()
    const { state, source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    // The one query field this source does not answer to. Under `virtual` the
    // page size is written to the dataset's length on every load, and a source
    // refetching on that would never stop.
    state.setPage(3)
    state.setPageSize(999)
    await nextTick()
    await vi.advanceTimersByTimeAsync(20)

    expect(calls).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
    dispose()
  })

  it('keeps a late response from appending the wrong page', async () => {
    let resolveFirst!: (result: FetchResult<Row>) => void
    const calls: number[] = []
    const fetcher = vi.fn(async ({ query }: FetchParams) => {
      calls.push(query.page)
      if (calls.length === 1) {
        return new Promise<FetchResult<Row>>((resolve) => {
          resolveFirst = resolve
        })
      }
      return { rows: [{ id: 999 }], total: TOTAL }
    })
    const { state, source, dispose } = setup(fetcher)

    // The filter change aborts the first request and starts a second. The first
    // then resolves anyway — an abort cannot un-send a request — and must not
    // be written anywhere.
    state.setFilter('department', valuesFilter(['Engineering']))
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    await vi.waitFor(() => expect(source.rows.value).toEqual([{ id: 999 }]))

    resolveFirst({ rows: [{ id: 1 }], total: 1 })
    await Promise.resolve()
    expect(source.rows.value).toEqual([{ id: 999 }])
    expect(source.total.value).toBe(TOTAL)
    dispose()
  })

  it('reports a failure and keeps the rows it had', async () => {
    const onError = vi.fn()
    let fail = false
    const { fetcher } = pagedServer()
    const failing = async (params: FetchParams) => {
      if (fail) throw new Error('nope')
      return fetcher(params)
    }
    const { source, dispose } = setup(failing, { onError })
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(100))

    fail = true
    source.loadMore()
    await vi.waitFor(() => expect(source.error.value).toBeInstanceOf(Error))

    expect(onError).toHaveBeenCalledTimes(1)
    // The list is what the user is looking at; a failed *further* page must not
    // take it away.
    expect(source.rows.value).toHaveLength(100)
    // And the failure is not the end of the list: it can be asked again.
    expect(source.hasMore.value).toBe(true)
    dispose()
  })

  it('refresh starts the list over', async () => {
    const { fetcher, calls } = pagedServer()
    const { source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    source.loadMore()
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(200))

    source.refresh()
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    expect(source.rows.value).toHaveLength(100)
    expect(calls[calls.length - 1]).toEqual({ page: 1, pageSize: 100 })
    dispose()
  })

  it('starts the list over when the page size changes, so offsets never overlap', async () => {
    const { fetcher, calls } = pagedServer()
    const size = ref(100)
    const { source, dispose } = setup(fetcher, { pageSize: size })
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(100))
    source.loadMore()
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(200))

    size.value = 50
    // The reset is in flight, so this is a no-op rather than page 3 at size 50.
    source.loadMore()
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    source.loadMore()
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(100))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    const ids = source.rows.value.map((row) => row.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(calls[calls.length - 1]).toEqual({ page: 2, pageSize: 50 })
    dispose()
  })

  it('ends the list on an empty page, whatever total says', async () => {
    const server = pagedServer()
    const fetcher = async (params: FetchParams): Promise<FetchResult<Row>> => {
      if (params.query.page === 3) {
        server.calls.push({ page: 3, pageSize: params.query.pageSize })
        return { rows: [], total: TOTAL }
      }
      return server.fetcher(params)
    }
    const { source, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(100))
    source.loadMore()
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(200))
    source.loadMore()
    await vi.waitFor(() => expect(server.calls).toHaveLength(3))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))

    expect(source.hasMore.value).toBe(false)
    source.loadMore()
    expect(server.calls).toHaveLength(3)
    dispose()
  })

  it('cancels an in-flight page on reset, so a late append cannot skip pages', async () => {
    const server = pagedServer()
    const pages: number[] = []
    let release!: (result: FetchResult<Row>) => void
    let call = 0
    const fetcher = (params: FetchParams): Promise<FetchResult<Row>> => {
      call += 1
      pages.push(params.query.page)
      if (call === 2) return new Promise((resolve) => (release = resolve))
      if (call === 3) return Promise.reject(new Error('reset failed'))
      return server.fetcher(params)
    }
    const { source, state, dispose } = setup(fetcher)
    await vi.waitFor(() => expect(source.rows.value).toHaveLength(100))

    source.loadMore()
    state.setFilter('department', valuesFilter(['Engineering']))
    release({ rows: Array.from({ length: 100 }, (_, id) => ({ id: 100 + id })), total: TOTAL })
    await vi.waitFor(() => expect(source.error.value).toBeInstanceOf(Error))

    source.loadMore()
    expect(pages).toEqual([1, 2, 1, 1])
    dispose()
  })

  it('keeps group counts across a load-more that omits them, and clears them on a query change', async () => {
    const fetcher = vi.fn(async ({ query }: FetchParams): Promise<FetchResult<Row>> => ({
      rows: [{ id: query.page }],
      total: TOTAL,
      ...(query.page === 1 && query.groupBy[0] === 'dept' ? { groups: [{ path: ['Eng'], count: 7 }] } : {}),
    }))
    const { state, source, dispose } = setup(fetcher, {}, { groupMode: 'server', initialGroupBy: ['dept'] })
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    const key = groupPathKey(['Eng'])
    expect(source.groupCounts!(['dept'])?.get(key)).toBe(7)

    source.loadMore()
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    expect(source.rows.value).toHaveLength(2)
    expect(source.groupCounts!(['dept'])?.get(key)).toBe(7)

    state.setGroupBy(['team'])
    expect(source.groupCounts!(['team'])).toBeUndefined()
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
    await vi.waitFor(() => expect(source.loading.value).toBe(false))
    // The reset dropped the old counts, and this response carried none: going
    // back to 'dept' must not resurrect them.
    expect(source.groupCounts!(['team'])).toBeUndefined()
    state.setGroupBy(['dept'])
    expect(source.groupCounts!(['dept'])).toBeUndefined()
    dispose()
  })
})
