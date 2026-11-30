import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { DEFAULT_LABELS, createQueryState, useServerDataSource } from '@brillliand/vue-table-chad'
import App from '../demo/src/App.vue'
import { readTabLabels } from '../scripts/generate-docs-index.ts'
import ComposedView from '../demo/src/views/ComposedView.vue'
import LabelsView from '../demo/src/views/LabelsView.vue'
import HeadlessView from '../demo/src/views/HeadlessView.vue'
import EditingView from '../demo/src/views/EditingView.vue'
import OverviewView from '../demo/src/views/OverviewView.vue'
import StateView from '../demo/src/views/StateView.vue'
import VirtualView from '../demo/src/views/VirtualView.vue'
import { employees } from '../demo/src/data/dataset'
import { employeeColumns } from '../demo/src/columns'
import {
  clearRequestLog,
  fetchEmployees,
  requestLog,
  resetFakeServer,
  saveEmployee,
} from '../demo/src/data/fakeApi'

/**
 * The demo views, mounted. Until now `tests/` only read demo files as text, so a view that showed
 * the wrong thing (a Manager that emptied on save, a timer per visit, an export count one short)
 * could not fail anything. `describe('every demo tab')` at the end mounts `App.vue` once per tab.
 */

let wrapper: VueWrapper | undefined

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.useRealTimers()
  resetFakeServer()
  history.replaceState(null, '', location.pathname)
})

describe('VirtualView', () => {
  it('starts its interval on mount and clears it on unmount', () => {
    vi.useFakeTimers()
    // Vue's own renderer arms one timer (its devtools probe) the first time anything is mounted
    // under the fake clock. That is not the view's, so warm it up first and count from there.
    mount({ template: '<i />' }).unmount()
    const baseline = vi.getTimerCount()

    wrapper = mount(VirtualView, { attachTo: document.body })
    expect(vi.getTimerCount()).toBeGreaterThan(baseline)

    wrapper.unmount()
    wrapper = undefined
    expect(vi.getTimerCount()).toBe(baseline)
  })

  it('moves the sampled window when the table box scrolls', async () => {
    wrapper = mount(VirtualView, { attachTo: document.body })
    const inspector = (): { start: number } =>
      JSON.parse(
        wrapper!
          .findAll('details.inspector')
          .find((node) => node.find('summary').text() === 'useVirtualRows over the rows held now')!
          .find('pre')
          .text(),
      ) as { start: number }
    expect(inspector().start).toBe(0)

    const box = wrapper.find('.vt-scroll')
    ;(box.element as HTMLElement).scrollTop = 38 * 500
    await box.trigger('scroll')
    expect(inspector().start).toBeGreaterThan(0)
  })
})

/** The first body row of whichever view is mounted, and one of its cells. */
const row = () => document.querySelector('.vt-tbody .vt-tr')!
const cell = (columnId: string) => row().querySelector(`td[data-column="${columnId}"]`)!

describe('EditingView', () => {
  /** Mounts the view with no latency and saves `salary` on its first row. */
  async function saveSalary(value: string): Promise<{ manager: string }> {
    wrapper = mount(EditingView, { attachTo: document.body })
    await wrapper.find('input[type="range"]').setValue('0')

    // The labels arrive from the fake server, so wait for a name rather than the id.
    await vi.waitFor(() => {
      const text = cell('managerId').textContent?.trim() ?? ''
      expect(text).not.toBe('')
      expect(text).not.toMatch(/^\d+$/)
    })
    const manager = cell('managerId').textContent!.trim()

    ;(cell('salary').querySelector('.vt-cell-trigger') as HTMLElement).click()
    await vi.waitFor(() => expect(cell('salary').querySelector('input')).not.toBeNull())
    const input = cell('salary').querySelector('input')!
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    // The settled cell, not merely a changed one: the open editor changes the text too.
    await vi.waitFor(() => expect(cell('salary').textContent!.replace(/\D/g, '')).toBe(value))
    return { manager }
  }

  it("keeps the row's Manager when another field is saved", async () => {
    const { manager } = await saveSalary(String(employees[0]!.salary! + 7))
    expect(cell('managerId').textContent!.trim()).toBe(manager)
  })

  it('does not write the shared fixture, so another view still shows the original', async () => {
    const original = employees[0]!.salary!
    await saveSalary(String(original + 7))

    expect(employees[0]!.salary).toBe(original)
  })
})

describe('the fake server', () => {
  const ok = { latencyMs: 0 }

  it('remembers a save within a view and forgets it on reset', async () => {
    const id = employees[0]!.id
    const signal = new AbortController().signal

    await saveEmployee(id, { salary: 1234 }, signal, ok)
    const second = await saveEmployee(id, { name: 'Renamed' }, signal, ok)
    expect(second.salary).toBe(1234)

    resetFakeServer()
    const fresh = await saveEmployee(id, { name: 'Again' }, signal, ok)
    expect(fresh.salary).toBe(employees[0]!.salary)
  })

  it('starts each view with an empty request log', async () => {
    await saveEmployee(employees[0]!.id, { salary: 1 }, new AbortController().signal, ok)
    expect(requestLog.length).toBeGreaterThan(0)

    resetFakeServer()
    expect(requestLog).toHaveLength(0)
  })
})

describe('StateView', () => {
  const inspected = () => {
    const panel = [...document.querySelectorAll('details.inspector')].find((node) =>
      node.querySelector('summary')?.textContent?.startsWith('external ref'),
    )!
    return JSON.parse(panel.querySelector('pre')!.textContent!) as Record<string, unknown>
  }

  it('renders the default query for a link whose sort is not a list', () => {
    history.replaceState(null, '', '#state?q=%7B%22sort%22%3A1%7D')
    wrapper = mount(StateView, { attachTo: document.body })

    expect(inspected()).toMatchObject({ sort: [], page: 1, pageSize: 10 })
    expect(document.querySelectorAll('.vt-tbody .vt-tr')).toHaveLength(10)
  })

  it('drops a filter of the wrong shape and keeps the rest', () => {
    history.replaceState(null, '', '#state?q=' + encodeURIComponent('{"filters":{"department":1},"page":2}'))
    wrapper = mount(StateView, { attachTo: document.body })

    expect(inspected()).toMatchObject({ filters: {}, page: 2 })
  })

  const link = (value: unknown) => '#state?q=' + encodeURIComponent(JSON.stringify(value))
  const defaults = { sort: [], filters: {}, groupBy: [], page: 1, pageSize: 10 }

  it.each([
    ['1', 1],
    ['[]', []],
    ['null', null],
  ])('renders the default query for a link holding %s', (_label, value) => {
    history.replaceState(null, '', link(value))
    wrapper = mount(StateView, { attachTo: document.body })

    expect(inspected()).toMatchObject(defaults)
  })

  it.each([[0], ['2']])('keeps page 1 for a link whose page is %j', (page) => {
    history.replaceState(null, '', link({ page }))
    wrapper = mount(StateView, { attachTo: document.body })

    expect(inspected()).toMatchObject({ page: 1 })
  })

  it('drops a conditions filter whose op is neither and nor or', () => {
    history.replaceState(null, '', link({ filters: { name: { kind: 'conditions', op: 'xor', rules: [] } } }))
    wrapper = mount(StateView, { attachTo: document.body })

    expect(inspected()).toMatchObject({ filters: {} })
  })

  it('drops sort, filter and groupBy entries naming a column the table does not have', () => {
    history.replaceState(
      null,
      '',
      link({
        sort: [
          { columnId: 'nope', direction: 'asc' },
          { columnId: 'name', direction: 'desc' },
        ],
        filters: {
          nope: { kind: 'values', include: [], includeBlanks: false },
          department: { kind: 'values', include: [], includeBlanks: false },
        },
        groupBy: ['nope', 'department'],
      }),
    )
    wrapper = mount(StateView, { attachTo: document.body })

    const shown = inspected()
    expect(shown.sort).toEqual([{ columnId: 'name', direction: 'desc' }])
    expect(Object.keys(shown.filters as object)).toEqual(['department'])
    expect(shown.groupBy).toEqual(['department'])
  })
})

describe('OverviewView', () => {
  it('reports N rows for N exported', async () => {
    wrapper = mount(OverviewView, { attachTo: document.body })
    const intercept = wrapper
      .findAll('label.toggle')
      .find((label) => label.text().startsWith('@export'))!
      .find('input')
    await intercept.setValue(true)

    const button = wrapper.findAll('.vt-toolbar button').find((node) => node.text() === 'Export')!
    await button.trigger('click')

    const inspector = wrapper
      .findAll('details.inspector')
      .find((node) => node.find('summary').text() === 'TableExportPayload from @export')!
    const shown = JSON.parse(inspector.find('pre').text()) as { rows: number; head: string }
    expect(shown.rows).toBe(800)
    expect(shown.head).not.toContain('\r')
  })
})

describe('fake server ignoreAbort', () => {
  /** Page 1 is slow, page 2 fast, asked for back to back; resolves once nothing is pending. */
  async function race(ignoreAbort: boolean, failureRate = 0) {
    clearRequestLog()
    const scope = effectScope()
    try {
      const query = ref(createQueryState({ pageSize: 10 }))
      const source = scope.run(() =>
        useServerDataSource<(typeof employees)[number]>(
          (p) =>
            fetchEmployees(p.query, employeeColumns, p.signal, {
              ignoreAbort,
              failureRate,
              latencyMs: p.query.page === 1 ? 200 : 10,
            }),
          query,
          { debounceMs: 0 },
        ),
      )!
      query.value = { ...query.value, page: 2 }
      await vi.waitFor(() => expect(requestLog.length).toBeGreaterThanOrEqual(2))
      await vi.waitFor(() => expect(requestLog.some((entry) => entry.outcome === 'pending')).toBe(false))
      await new Promise((resolve) => setTimeout(resolve, 50))
      return { scope, source }
    } catch (error) {
      scope.stop()
      throw error
    }
  }

  it('lets a superseded answer arrive, logs it late, and still ends on page 2', async () => {
    const { scope, source } = await race(true)
    try {
      expect(requestLog.find((entry) => entry.label.startsWith('page 1'))!.outcome).toBe('late')

      const direct = await fetchEmployees(
        { ...createQueryState({ pageSize: 10 }), page: 2 },
        employeeColumns,
        new AbortController().signal,
        { latencyMs: 0 },
      )
      expect(source.rows.value.map((r) => r.id)).toEqual(direct.rows.map((r) => r.id))
      expect(source.total.value).toBe(direct.total)
    } finally {
      scope.stop()
    }
  })

  it('logs a superseded request that fails as an error when the server ignores the abort', async () => {
    const { scope } = await race(true, 1)
    try {
      expect(requestLog.find((entry) => entry.label.startsWith('page 1'))!.outcome).toBe('error')
    } finally {
      scope.stop()
    }
  })

  it('aborts the superseded request without the switch', async () => {
    const { scope } = await race(false)
    try {
      expect(requestLog.find((entry) => entry.label.startsWith('page 1'))!.outcome).toBe('aborted')
    } finally {
      scope.stop()
    }
  })
})

describe('accessible state', () => {
  const interactive = 'button, a[href], input, select, textarea, summary, label'
  let listeners: Array<[Element, string]> = []
  let spy: ReturnType<typeof vi.spyOn>

  function record() {
    // The prototype that owns `addEventListener` for elements, found rather than named: under
    // happy-dom the global `EventTarget` is not the one its elements inherit from.
    let owner: object = document.createElement('div')
    while (!Object.prototype.hasOwnProperty.call(owner, 'addEventListener')) {
      owner = Object.getPrototypeOf(owner)
    }
    const original = (owner as EventTarget).addEventListener
    spy = vi.spyOn(owner as EventTarget, 'addEventListener').mockImplementation(function (
      this: EventTarget,
      ...args: Parameters<typeof original>
    ) {
      if (this instanceof Element) listeners.push([this, args[0]])
      return original.apply(this, args)
    })
  }

  afterEach(() => {
    spy?.mockRestore()
    listeners = []
  })

  const has = (el: Element, type: string) => listeners.some(([t, n]) => t === el && n === type)

  describe.each([
    ['ComposedView', ComposedView],
    ['HeadlessView', HeadlessView],
  ] as const)('%s', (_name, view) => {
    function mountView() {
      record()
      wrapper = mount(view, { attachTo: document.body })
    }

    it('records click listeners at all', () => {
      mountView()
      expect(listeners.some(([, type]) => type === 'click')).toBe(true)
    })

    // Limit: a first render and click listeners only; an element a later interaction adds is not seen.
    it('has no click-only element', () => {
      mountView()
      const bad = [...new Set(listeners.filter(([, type]) => type === 'click').map(([el]) => el))]
        // The mounted root carries a `click` listener of test-utils' own, not the view's.
        .filter((el) => el.isConnected && el !== wrapper?.element)
        .filter(
          (el) =>
            !el.matches(interactive) &&
            !(el.getAttribute('tabindex') === '0' && el.hasAttribute('role') && has(el, 'keydown')),
        )
        .map((el) => el.outerHTML.slice(0, 80))
      expect(bad).toEqual([])
    })

    it('names every button', () => {
      mountView()
      const bad = [...document.querySelectorAll('button')]
        .filter(
          (button) =>
            !button.getAttribute('aria-label')?.trim() &&
            !button.hasAttribute('aria-labelledby') &&
            !/[\p{L}\p{N}]/u.test(button.textContent ?? ''),
        )
        .map((button) => button.outerHTML.slice(0, 80))
      expect(bad).toEqual([])
    })
  })

  it.each([
    ['Enter', 'Enter'],
    ['Space', ' '],
  ])('selects a Composed card with %s', async (_label, key) => {
    record()
    wrapper = mount(ComposedView, { attachTo: document.body })
    const option = document.querySelector('[role="option"]')!
    expect(option.getAttribute('aria-selected')).toBe('false')

    option.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(option.getAttribute('aria-selected')).toBe('true')
  })

  it.each([
    ['MiniRoot', 'Employees, MiniRoot'],
    ['WiredRoot', 'Employees, WiredRoot'],
  ])('selects a %s row from the keyboard', async (_name, label) => {
    wrapper = mount(ComposedView, { attachTo: document.body })
    const option = document.querySelector(`[role="listbox"][aria-label="${label}"] [role="option"]`)!
    expect(option.getAttribute('aria-selected')).toBe('false')

    option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(option.getAttribute('aria-selected')).toBe('true')
  })
})

describe('LabelsView', () => {
  it('prints the merged pagination label from the injected labels, not the English fallback', async () => {
    wrapper = mount(LabelsView, { attachTo: document.body })
    await wrapper.find('select').setValue('ru')

    const injected = wrapper.find('[data-test="labels-injected"]').text()
    const keyed = wrapper.find('[data-test="labels-keyed"]').text()
    expect(injected).not.toBe('')
    expect(injected).not.toBe(DEFAULT_LABELS.pagination)
    // The same string by the raw key, not an empty <code>.
    expect(keyed).toBe(injected)
  })
})

/**
 * Above the slowest timer a view starts on mount: fake server latency up to 2000 ms, a detail load
 * up to 1200 ms, then frames. The view reaches rest as a user would see it before it is unmounted.
 */
const SETTLE_MS = 5000

describe('every demo tab', () => {
  const tabs = [...readTabLabels()]

  it('finds the tabs to mount', () => {
    expect(tabs.length).toBeGreaterThanOrEqual(20)
  })

  it.each(tabs)('mounts %s (%s), settles, and leaves nothing running', async (id, label) => {
    vi.useFakeTimers()
    // Vue's devtools probe arms one timer the first time anything mounts under the fake clock and
    // never clears it, so count from after a throwaway mount.
    mount({ template: '<i />' }).unmount()
    const baseline = vi.getTimerCount()

    history.replaceState(null, '', `#${id}`)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnings: string[] = []
    const errors: string[] = []

    wrapper = mount(App, {
      attachTo: document.body,
      global: {
        config: {
          warnHandler: (message) => void warnings.push(message),
          errorHandler: (err) => void errors.push(String(err)),
        },
      },
    })
    // The hash picked the tab, so 23 mounts are not 23 Overviews.
    expect(wrapper.get('nav.tabs button[data-active]').text()).toBe(label)

    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    // The nav label proves the hash was read; this proves the view behind it drew something. Every
    // view opens in a `DemoSection` (`ServerTable.vue` hands one to its child), so an empty or
    // title-less section is a view that rendered nothing.
    const section = wrapper.find('main .demo-section')
    const rendered = {
      title: section.exists() ? section.get('h2').text() : '',
      children: section.exists() ? section.element.children.length : 0,
    }
    wrapper.unmount()
    wrapper = undefined
    await flushPromises()

    expect(rendered.title, `${id} rendered no view title`).not.toBe('')
    expect(rendered.children, `${id} rendered a header and nothing else`).toBeGreaterThan(1)
    expect(errors, `${id} threw`).toEqual([])
    expect(warnings, `${id} raised Vue warnings`).toEqual([])
    expect(warn.mock.calls.map(String), `${id} called console.warn`).toEqual([])
    expect(error.mock.calls.map(String), `${id} called console.error`).toEqual([])
    expect(vi.getTimerCount(), `${id} left timers running after unmount`).toBe(baseline)
  }, 30_000)
})
