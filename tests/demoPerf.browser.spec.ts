import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { mount, type VueWrapper } from '@vue/test-utils'
import PerfView from '../demo/src/views/PerfView.vue'
// The published JS does not load the stylesheet; the scroll box needs its height.
import '../src/components/preset/table.css'

/**
 * The Performance view's honesty property, in the browser that paints for it: every timed step
 * changes what is on screen (its `Unchanged` column reads 0) and every button puts the query back.
 * It lives here because the measurement waits on real `requestAnimationFrame` frames and the
 * 5000-row render is not representative under happy-dom.
 */

let wrapper: VueWrapper | undefined

beforeEach(async () => {
  await page.viewport(1200, 800)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

function mountView(): VueWrapper {
  wrapper = mount(PerfView, { attachTo: document.body })
  return wrapper
}

/** The rendered rows by text: the view's rows carry no `data-row-id` without a cursor. */
function renderedRows(): string[] {
  return [...document.querySelectorAll('.vt-tbody .vt-tr')].map((row) => row.textContent ?? '')
}

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find((node) => node.textContent?.trim() === text)
  if (!found) throw new Error(`no button ${text}`)
  return found
}

function choice(group: string, text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll(`[role="group"][aria-label="${group}"] button`)].find(
    (node) => node.textContent?.trim() === text,
  )
  if (!found) throw new Error(`no ${group} option ${text}`)
  return found as HTMLButtonElement
}

/** The cells of the results row for `label`, keyed by column header. */
function resultRow(label: string): Record<string, string> | undefined {
  const headers = [...document.querySelectorAll('.perf-results th')].map((th) => th.textContent?.trim() ?? '')
  const row = [...document.querySelectorAll('.perf-results tbody tr')].find(
    (tr) => tr.querySelector('td')?.textContent?.trim() === label,
  )
  if (!row) return undefined
  const cells = [...row.querySelectorAll('td')].map((td) => td.textContent?.trim() ?? '')
  return Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']))
}

const finished = (label: string) => () => {
  expect(resultRow(label)).toBeDefined()
  expect(button('Clear results').disabled).toBe(false)
}

describe('Performance view', () => {
  for (const [click, label] of [
    ['Next page', 'Next page'],
    ['Search keystroke', 'Search keystroke'],
    ['Sort', 'Sort a text column'],
  ] as const) {
    it(`${click}: every sample changes the screen and the query is put back`, async () => {
      mountView()
      await vi.waitFor(() => expect(renderedRows().length).toBeGreaterThan(0))
      const before = renderedRows()

      button(click).click()
      await vi.waitFor(finished(label), { timeout: 30_000 })

      expect(resultRow(label)?.Unchanged).toBe('0')
      expect(renderedRows()).toEqual(before)
    }, 60_000)
  }

  it('Render 5000 rows: every sample renders the rows', async () => {
    mountView()
    await vi.waitFor(() => expect(renderedRows().length).toBeGreaterThan(0))

    choice('pageSize', '5000').click()
    await vi.waitFor(finished('Render 5000 rows'), { timeout: 140_000 })

    expect(resultRow('Render 5000 rows')?.Unchanged).toBe('0')
    // Five renders of ~4,800 rows, each from a one-row table, and the suite runs beside others.
  }, 150_000)

  it('Scroll: every sample moves the window', async () => {
    const host = mountView()
    await vi.waitFor(() => expect(renderedRows().length).toBeGreaterThan(0))

    choice('virtual', 'on — one page, windowed').click()
    await vi.waitFor(() => expect(host.find('.vt-scroll').exists()).toBe(true))
    await vi.waitFor(() => expect(renderedRows().length).toBeGreaterThan(0))

    const box = host.find('.vt-scroll').element
    const before = box.scrollTop

    button('Scroll 2000 rows').click()
    await vi.waitFor(finished('Scroll 2000 rows'), { timeout: 30_000 })

    expect(resultRow('Scroll 2000 rows')?.Unchanged).toBe('0')
    expect(box.scrollTop).toBe(before)
  }, 60_000)

  it('counts a sample that changes nothing as Unchanged', async () => {
    const host = mountView()
    await vi.waitFor(() => expect(renderedRows().length).toBeGreaterThan(0))

    // `measure` is the view's own, reached through the test-utils proxy over its setup state.
    const { measure } = host.vm as unknown as {
      measure: (label: string, runs: number, step: (run: number) => void) => Promise<void>
    }
    await measure('No-op', 3, () => {})
    await vi.waitFor(() => expect(resultRow('No-op')).toBeDefined())

    expect(resultRow('No-op')?.Unchanged).toBe('3')
  }, 30_000)
})
