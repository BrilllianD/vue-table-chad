import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import DataTable from '../src/components/preset/DataTable.vue'
import ColumnResizeHandle from '../src/components/primitives/ColumnResizeHandle.vue'
import { TableContextKey } from '../src/core/context'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useTableState } from '../src/core/useTableState'
import { people, personColumns, type Person } from './fixtures'
import type { ColumnDef } from '../src/core/types'

function pointerEvent(type: string, init: Record<string, unknown> = {}): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 0, clientX: 0, clientY: 0 }, init)
  return event
}

function mountTable(format?: (value: unknown) => string) {
  const columns: ColumnDef<Person>[] = personColumns.map((column) =>
    column.id === 'name'
      ? { ...column, width: 200, minWidth: 100, maxWidth: 300, ...(format ? { format } : {}) }
      : column,
  )
  const Host = defineComponent({
    setup() {
      const state = useTableState({ pageSize: 3 })
      const source = useLocalDataSource<Person>(people, columns, state.query)
      return () => h(DataTable as never, { columns, source, state })
    },
  })
  return mount(Host, { attachTo: document.body })
}

function handleOf(wrapper: VueWrapper, id: string) {
  const found = wrapper
    .findAllComponents(ColumnResizeHandle)
    .find((handle) => handle.props('columnId') === id)!
  const el = found.element as HTMLElement
  if (!vi.isMockFunction(el.setPointerCapture)) {
    el.setPointerCapture = vi.fn()
    el.releasePointerCapture = vi.fn()
  }
  return found
}

const widthOf = (wrapper: VueWrapper) => wrapper.find('colgroup col').attributes('style')
const headerIds = (wrapper: VueWrapper) =>
  wrapper.findAll('thead th').map((th) => th.attributes('data-column'))

async function drag(wrapper: VueWrapper, id: string, dx: number) {
  const el = handleOf(wrapper, id).element
  el.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, buttons: 1 }))
  el.dispatchEvent(pointerEvent('pointermove', { clientX: dx, buttons: 1 }))
  el.dispatchEvent(pointerEvent('pointerup', { clientX: dx }))
  await wrapper.vm.$nextTick()
}

describe('column resize handle', () => {
  it('Alt+Arrow on the handle changes neither width nor order', async () => {
    const wrapper = mountTable()
    const order = headerIds(wrapper)
    await handleOf(wrapper, 'name').trigger('keydown', { key: 'ArrowRight', altKey: true })
    expect(headerIds(wrapper)).toEqual(order)
    expect(widthOf(wrapper)).toContain('width: 200px')
    wrapper.unmount()
  })

  it('emits the width the layout stored', async () => {
    const wrapper = mountTable()
    await drag(wrapper, 'name', 200)
    const handle = handleOf(wrapper, 'name')
    expect(handle.emitted('resize')!.at(-1)).toEqual(['name', 300])
    expect(widthOf(wrapper)).toContain('width: 300px')
    expect(handle.attributes('aria-valuenow')).toBe('300')
    wrapper.unmount()
  })

  it('clamps a drag at minWidth and maxWidth', async () => {
    const wrapper = mountTable()
    await drag(wrapper, 'name', -500)
    expect(widthOf(wrapper)).toContain('width: 100px')
    await drag(wrapper, 'name', 500)
    expect(widthOf(wrapper)).toContain('width: 300px')
    expect(handleOf(wrapper, 'name').element.setPointerCapture).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('a lost capture, or a move with no button held, ends the drag', async () => {
    const wrapper = mountTable()
    const el = handleOf(wrapper, 'name').element
    el.dispatchEvent(pointerEvent('pointerdown', { buttons: 1 }))
    el.dispatchEvent(pointerEvent('lostpointercapture'))
    el.dispatchEvent(pointerEvent('pointermove', { clientX: 100, buttons: 1 }))
    await wrapper.vm.$nextTick()
    expect(widthOf(wrapper)).toContain('width: 200px')
    expect(handleOf(wrapper, 'name').emitted('resize')).toBeUndefined()

    el.dispatchEvent(pointerEvent('pointerdown', { buttons: 1 }))
    el.dispatchEvent(pointerEvent('pointermove', { clientX: 50, buttons: 0 }))
    el.dispatchEvent(pointerEvent('pointermove', { clientX: 100, buttons: 1 }))
    await wrapper.vm.$nextTick()
    expect(widthOf(wrapper)).toContain('width: 200px')
    expect(handleOf(wrapper, 'name').emitted('resize')).toBeUndefined()
    wrapper.unmount()
  })

  it('keyboard resizes re-derive no cell value', async () => {
    const format = vi.fn((value: unknown) => String(value))
    const wrapper = mountTable(format)
    format.mockClear()
    const handle = handleOf(wrapper, 'name')
    await handle.trigger('keydown', { key: 'ArrowRight' })
    await handle.trigger('keydown', { key: 'ArrowRight' })
    expect(widthOf(wrapper)).toContain('width: 220px')
    expect(format).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('a standalone double-click emits reset', async () => {
    const wrapper = mount(ColumnResizeHandle, { props: { columnId: 'x', width: 120 } })
    await wrapper.trigger('dblclick')
    expect(wrapper.emitted('reset')).toEqual([['x']])
  })

  it('a prop bound narrows the column bounds inside a table', async () => {
    const wrapper = mountTable()
    // The preset's own handle passes no prop bounds, so mount one against the same context.
    const context = (handleOf(wrapper, 'name').vm.$ as unknown as { provides: Record<symbol, unknown> })
      .provides[TableContextKey as unknown as symbol]
    const handle = mount(ColumnResizeHandle, {
      props: { columnId: 'name', minWidth: 150, maxWidth: 250 },
      global: { provide: { [TableContextKey as unknown as symbol]: context } },
    })
    handle.element.setPointerCapture = vi.fn()
    handle.element.releasePointerCapture = vi.fn()
    expect(handle.attributes('aria-valuemin')).toBe('150')
    expect(handle.attributes('aria-valuemax')).toBe('250')

    handle.element.dispatchEvent(pointerEvent('pointerdown', { clientX: 0, buttons: 1 }))
    handle.element.dispatchEvent(pointerEvent('pointermove', { clientX: -500, buttons: 1 }))
    await wrapper.vm.$nextTick()
    expect(widthOf(wrapper)).toContain('width: 150px')
    expect(handle.emitted('resize')!.at(-1)).toEqual(['name', 150])
    handle.element.dispatchEvent(pointerEvent('pointermove', { clientX: 500, buttons: 1 }))
    await wrapper.vm.$nextTick()
    expect(widthOf(wrapper)).toContain('width: 250px')
    handle.unmount()
    wrapper.unmount()
  })

  it('carries aria-valuenow, min and max', () => {
    const wrapper = mountTable()
    const handle = handleOf(wrapper, 'name')
    expect(handle.attributes('aria-valuenow')).toBe('200')
    expect(handle.attributes('aria-valuemin')).toBe('100')
    expect(handle.attributes('aria-valuemax')).toBe('300')
    wrapper.unmount()
  })
})
