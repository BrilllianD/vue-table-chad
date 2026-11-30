import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createRequestLifecycle } from '../src/core/requestLifecycle'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function setup() {
  const loading = ref(false)
  const lifecycle = createRequestLifecycle(loading)
  const result = vi.fn()
  const error = vi.fn()
  return { loading, lifecycle, result, error, handlers: { result, error } }
}

afterEach(() => vi.useRealTimers())

describe('createRequestLifecycle', () => {
  it('is not started before the first run', () => {
    const { lifecycle } = setup()
    expect(lifecycle.started).toBe(false)
    void lifecycle.run(() => Promise.resolve(1), { result() {}, error() {} })
    expect(lifecycle.started).toBe(true)
  })

  it('hands only the newest value on when the older one resolves last', async () => {
    const { lifecycle, handlers, result } = setup()
    const older = deferred<string>()
    const newer = deferred<string>()
    const a = lifecycle.run(() => older.promise, handlers)
    const b = lifecycle.run(() => newer.promise, handlers)
    newer.resolve('new')
    await b
    older.resolve('old')
    await a
    expect(result).toHaveBeenCalledTimes(1)
    expect(result).toHaveBeenCalledWith('new')
  })

  it('keeps loading true until the newest request settles', async () => {
    const { lifecycle, handlers, loading } = setup()
    const older = deferred<string>()
    const newer = deferred<string>()
    const a = lifecycle.run(
      (signal) =>
        new Promise<string>((_, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
      handlers,
    )
    void older
    const b = lifecycle.run(() => newer.promise, handlers)
    await a
    expect(loading.value).toBe(true)
    newer.resolve('x')
    await b
    expect(loading.value).toBe(false)
  })

  it('calls neither handler for an aborted run', async () => {
    const { lifecycle, handlers, result, error } = setup()
    const first = deferred<string>()
    const second = deferred<string>()
    const a = lifecycle.run(() => first.promise, handlers)
    const b = lifecycle.run(() => second.promise, handlers)
    first.reject(new Error('late'))
    await a
    expect(error).not.toHaveBeenCalled()
    expect(result).not.toHaveBeenCalled()
    second.resolve('ok')
    await b
  })

  it('calls no handler for a failure after a newer success', async () => {
    const { lifecycle, handlers, result, error } = setup()
    const older = deferred<string>()
    const newer = deferred<string>()
    const a = lifecycle.run(() => older.promise, handlers)
    const b = lifecycle.run(() => newer.promise, handlers)
    // Abort is signalled by the second run, so settle the newer one first and
    // then fail the older one: neither path may reach the error handler.
    newer.resolve('ok')
    await b
    older.reject(new Error('stale'))
    await a
    expect(result).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
  })

  it('reports a failure of the newest request', async () => {
    const { lifecycle, handlers, error } = setup()
    const boom = new Error('boom')
    await lifecycle.run(() => Promise.reject(boom), handlers)
    expect(error).toHaveBeenCalledWith(boom)
  })

  it('coalesces schedule calls into one task and reports debouncing', () => {
    vi.useFakeTimers()
    const { lifecycle } = setup()
    const task = vi.fn()
    lifecycle.schedule(100, task)
    lifecycle.schedule(100, task)
    expect(lifecycle.debouncing).toBe(true)
    vi.advanceTimersByTime(100)
    expect(task).toHaveBeenCalledTimes(1)
    expect(lifecycle.debouncing).toBe(false)
  })

  it('runs the task at once for a delay of zero', () => {
    const { lifecycle } = setup()
    const task = vi.fn()
    lifecycle.schedule(0, task)
    expect(task).toHaveBeenCalledTimes(1)
    expect(lifecycle.debouncing).toBe(false)
  })

  it('cancel clears the timer and aborts the signal', () => {
    vi.useFakeTimers()
    const { lifecycle, handlers } = setup()
    let seen!: AbortSignal
    void lifecycle.run((signal) => {
      seen = signal
      return new Promise<string>(() => {})
    }, handlers)
    const task = vi.fn()
    lifecycle.schedule(100, task)
    lifecycle.cancel()
    expect(seen.aborted).toBe(true)
    expect(lifecycle.debouncing).toBe(false)
    vi.advanceTimersByTime(200)
    expect(task).not.toHaveBeenCalled()
  })
})
