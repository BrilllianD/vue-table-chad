import { describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { usePagination } from '../src/core/usePagination'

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
