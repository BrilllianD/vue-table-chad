import type { Ref } from 'vue'

/*
 * The race guard every remote source needs, written once so a fix to it lands
 * once. `useServerDataSource`, `useInfiniteDataSource` and `useAsyncOptions`
 * each used to carry a line-for-line copy; what differs between them is only
 * what they write when a response arrives, and that stays in their handlers.
 *
 * Internal: not exported from `src/index.ts`.
 */

export interface RequestHandlers<T> {
  /** The response, only when no newer request has settled and this one was not aborted. */
  result: (value: T) => void
  /** The failure, under the same rule. Never called for an aborted request. */
  error: (caught: unknown) => void
}

export interface RequestLifecycle {
  /** Abort the request in flight, set `loading`, run `request`, hand the outcome to `handlers`. */
  run<T>(request: (signal: AbortSignal) => Promise<T>, handlers: RequestHandlers<T>): Promise<void>
  /** Replace the pending timer: `delay <= 0` runs `task` now, else after `delay` ms. Aborts nothing. */
  schedule(delay: number, task: () => void): void
  /** Clear the pending timer and abort the request in flight. */
  cancel(): void
  /** A scheduled task is waiting on its timer. */
  readonly debouncing: boolean
  /** At least one request has been started. */
  readonly started: boolean
}

export function createRequestLifecycle(loading: Ref<boolean>): RequestLifecycle {
  let timer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined
  // Monotonic counter guards against out-of-order responses: a slow request
  // fired before a fast one must never overwrite the fast one's result. For a
  // source that accumulates, the stake is higher: an out-of-order response
  // would not overwrite the list, it would *append the wrong page to it*,
  // which no later request can undo.
  let sequence = 0
  let settled = 0

  async function run<T>(
    request: (signal: AbortSignal) => Promise<T>,
    handlers: RequestHandlers<T>,
  ): Promise<void> {
    controller?.abort()
    const localController = new AbortController()
    controller = localController
    const signal = localController.signal
    const id = ++sequence

    loading.value = true

    try {
      const value = await request(signal)
      if (id <= settled || signal.aborted) return
      settled = id
      handlers.result(value)
    } catch (caught) {
      // `id <= settled` is defence in depth: a newer run always aborts this one
      // first, so `signal.aborted` already covers it. It matters only if a
      // future change stops aborting the older run on a newer start.
      if (signal.aborted || id <= settled) return
      settled = id
      handlers.error(caught)
    } finally {
      // Only the newest request may clear the spinner; an aborted straggler
      // resolving late must not make a still-running fetch look finished.
      if (id === sequence) {
        loading.value = false
        controller = undefined
      }
    }
  }

  function schedule(delay: number, task: () => void): void {
    if (timer !== undefined) clearTimeout(timer)
    if (delay <= 0) {
      timer = undefined
      task()
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      task()
    }, delay)
  }

  function cancel(): void {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    controller?.abort()
    controller = undefined
  }

  return {
    run,
    schedule,
    cancel,
    get debouncing() {
      return timer !== undefined
    },
    get started() {
      return sequence > 0
    },
  }
}
