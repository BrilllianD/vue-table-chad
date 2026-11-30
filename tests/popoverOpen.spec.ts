import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import CellEditor from '../src/components/primitives/CellEditor.vue'
import ColumnFilterPopover from '../src/components/primitives/ColumnFilterPopover.vue'
import ColumnVisibilityMenu from '../src/components/primitives/ColumnVisibilityMenu.vue'
import RowGroupMenu from '../src/components/primitives/RowGroupMenu.vue'
import TableRoot from '../src/components/primitives/TableRoot.vue'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useTableState } from '../src/core/useTableState'
import type { ColumnDef } from '../src/core/types'
import { people, personColumns, type Person } from './fixtures'

/** Every popover can be opened from outside; unbound, each keeps the state it always had. */

let wrapper: VueWrapper | undefined

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

const panelOf = (selector: string) => document.body.querySelector<HTMLElement>(selector)

function mountFilter(props: Record<string, unknown>) {
  const options: Record<string, unknown> = {
    props: { columnId: 'name', type: 'text', facets: [], ...props },
    attachTo: document.body,
  }
  wrapper = mount(ColumnFilterPopover, options as never) as VueWrapper
  return wrapper
}

describe('ColumnFilterPopover open', () => {
  it('opens and closes through its open prop', async () => {
    const w = mountFilter({ open: true })
    await nextTick()
    expect(panelOf('.vt-filter-panel')).not.toBeNull()
    await w.setProps({ open: false })
    expect(panelOf('.vt-filter-panel')).toBeNull()
  })

  it('reports a close as update:open', async () => {
    const w = mountFilter({
      open: true,
      'onUpdate:open': (value: boolean) => w.setProps({ open: value }),
    })
    await nextTick()
    panelOf('.vt-filter-panel')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    await nextTick()
    expect(w.emitted('update:open')).toEqual([[false]])
    expect(panelOf('.vt-filter-panel')).toBeNull()
  })

  it('still opens by its trigger when open is unbound', async () => {
    const w = mountFilter({})
    document.body.querySelector<HTMLElement>('.vt-filter-trigger')!.click()
    await nextTick()
    expect(panelOf('.vt-filter-panel')).not.toBeNull()
    expect(w.emitted('update:open')).toEqual([[true]])
  })
})

describe('menus open', () => {
  for (const [name, menu, selector] of [
    ['RowGroupMenu', RowGroupMenu, '.vt-group-panel'],
    ['ColumnVisibilityMenu', ColumnVisibilityMenu, '.vt-columns-panel'],
  ] as const) {
    it(`${name} opens through its open prop`, async () => {
      const open = ref(true)
      const Host = defineComponent({
        setup() {
          const state = useTableState({ pageSize: 3 })
          const source = useLocalDataSource<Person>(people, personColumns, state.query)
          return () =>
            h(
              TableRoot as never,
              { columns: personColumns, source, state },
              { default: () => h(menu as never, { open: open.value }) },
            )
        },
      })
      wrapper = mount(Host, { attachTo: document.body })
      await nextTick()
      expect(panelOf(selector), name).not.toBeNull()
      open.value = false
      await nextTick()
      expect(panelOf(selector), name).toBeNull()
    })
  }
})

describe('CellEditor focus()', () => {
  type Row = Record<string, unknown>
  function mountEditor(column: ColumnDef<Row>, modelValue: unknown) {
    const editor = ref<{ focus: () => void } | null>(null)
    const Host = defineComponent({
      setup: () => () =>
        h(CellEditor as never, { ref: editor, column, modelValue, autofocus: false }),
    })
    wrapper = mount(Host, { attachTo: document.body })
    return editor
  }

  it('focuses the field and selects its value', async () => {
    const editor = mountEditor({ id: 'name', header: 'Name', type: 'text' }, 'Ada')
    const input = document.body.querySelector<HTMLInputElement>('input')!
    expect(document.activeElement).not.toBe(input)
    editor.value!.focus()
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3])
  })

  it('focuses a dropdown trigger', async () => {
    const editor = mountEditor(
      { id: 'department', header: 'Department', type: 'enum', options: ['Design', 'Sales'] },
      'Design',
    )
    editor.value!.focus()
    expect(document.activeElement?.closest('.vt-cell-editor')).not.toBeNull()
  })
})
