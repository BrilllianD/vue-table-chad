import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import EditingView from '../demo/src/views/EditingView.vue'
import OverviewView from '../demo/src/views/OverviewView.vue'
import StateView from '../demo/src/views/StateView.vue'
import VirtualView from '../demo/src/views/VirtualView.vue'
import { employees } from '../demo/src/data/dataset'
import { requestLog, resetFakeServer, saveEmployee } from '../demo/src/data/fakeApi'

/**
 * The demo views, mounted. Until now `tests/` only read demo files as text, so a view that showed
 * the wrong thing (a Manager that emptied on save, a timer per visit, an export count one short)
 * could not fail anything. `App.vue` is not mounted here: it imports `@docs`, which vitest has no
 * alias for.
 */

let wrapper: VueWrapper | undefined

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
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
