import { test } from 'vitest'

// A bench test asserts nothing, so a generous ceiling costs nothing. Vitest 5 samples longer than 4 did
// (the 100k global search took 153 s on its own), and the default 5 s `testTimeout` would fail it.
const BENCH_TIMEOUT_MS = 300_000

/**
 * Register one measurement. Vitest 5 removed the top-level `bench` export: `bench` is a
 * member of the test context, and `.run()` executes it. This keeps the call sites as
 * `bench(name, fn)`: one test per measurement, the name unchanged, with a timeout that
 * fits a 100k-row pass. Deliberately not `bench.compare`, which interleaves iterations
 * and ranks the results, meaningless across unrelated interactions.
 */
export function bench(name: string, fn: () => unknown): void {
  test(name, { timeout: BENCH_TIMEOUT_MS }, async (context) => {
    await context.bench(name, fn).run()
  })
}
