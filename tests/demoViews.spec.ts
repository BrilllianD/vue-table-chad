import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import EditingView from '../demo/src/views/EditingView.vue'
import OverviewView from '../demo/src/views/OverviewView.vue'
import VirtualView from '../demo/src/views/VirtualView.vue'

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

describe('EditingView', () => {
  const row = () => document.querySelector('.vt-tbody .vt-tr')!
  const cell = (columnId: string) => row().querySelector(`td[data-column="${columnId}"]`)!

  it('keeps the row\'s Manager when another field is saved', async () => {
    wrapper = mount(EditingView, { attachTo: document.body })
    const latency = wrapper.find('input[type="range"]')
    await latency.setValue('0')

    // The labels arrive from the fake server, so wait for a name rather than the id.
    await vi.waitFor(() => {
      const text = cell('managerId').textContent?.trim() ?? ''
      expect(text).not.toBe('')
      expect(text).not.toMatch(/^\d+$/)
    })
    const manager = cell('managerId').textContent!.trim()
    const before = cell('salary').textContent!.trim()

    ;(cell('salary').querySelector('.vt-cell-trigger') as HTMLElement).click()
    await vi.waitFor(() => expect(cell('salary').querySelector('input')).not.toBeNull())
    const input = cell('salary').querySelector('input')!
    input.value = '987654'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    await vi.waitFor(() => {
      expect(cell('salary').textContent).not.toBe(before)
      expect(cell('salary').textContent).toMatch(/987/)
    })
    expect(cell('managerId').textContent!.trim()).toBe(manager)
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
