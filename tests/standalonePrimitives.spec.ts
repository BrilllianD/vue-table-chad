import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, type VNodeChild } from 'vue'
import TableRoot from '../src/components/primitives/TableRoot.vue'
import ColumnFilterPopover from '../src/components/primitives/ColumnFilterPopover.vue'
import ColumnResizeHandle from '../src/components/primitives/ColumnResizeHandle.vue'
import ColumnDragGhost from '../src/components/primitives/ColumnDragGhost.vue'
import SortTrigger from '../src/components/primitives/SortTrigger.vue'
import TableGroupRow from '../src/components/primitives/TableGroupRow.vue'
import TableRow from '../src/components/primitives/TableRow.vue'
import { DEFAULT_LABELS } from '../src/core/labels'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useTableState } from '../src/core/useTableState'
import type { RowGroup } from '../src/core/types'
import { people, personColumns, resolved, type Person } from './fixtures'

enableAutoUnmount(afterEach)

/**
 * Standalone, a primitive knows only its props. Under a root it also knows the
 * column, so a prop it was not given (`type`, `label`) comes from there instead
 * of falling back to the raw id and a text filter.
 */

/** A real `TableRoot` over `personColumns`, rendering `child` in its default slot. */
function underRoot(child: () => VNodeChild) {
  const host = defineComponent({
    setup() {
      const state = useTableState({ pageSize: 25 })
      const source = useLocalDataSource<Person>(people, personColumns, state.query, {
        debounceMs: 0,
      })
      // `as never`: `h` cannot infer an SFC's own generic (see `cellCursorRoot.spec.ts`).
      return () =>
        h(
          TableRoot as never,
          { columns: personColumns, source, state },
          { default: () => child() },
        )
    },
  })
  return mount(host)
}

const group: RowGroup = {
  key: 'department:Research',
  columnId: 'department',
  value: 'Research',
  path: ['Research'],
  depth: 0,
  label: 'Research',
  rows: [],
  count: 2,
  totalCount: 2,
  aggregates: {},
}

describe('column metadata from the root', () => {
  it('opens a ColumnFilterPopover for an enum column on the value list', async () => {
    const w = underRoot(() => h(ColumnFilterPopover, { columnId: 'department', teleport: false }))
    const trigger = w.find('.vt-filter-trigger')
    expect(trigger.attributes('aria-label')).toBe(DEFAULT_LABELS.filterColumn('Department'))
    await trigger.trigger('click')
    expect(w.find('.vt-valuelist').exists()).toBe(true)
    expect(w.find('.vt-conditions').exists()).toBe(false)
  })

  it('names a SortTrigger after the column header', () => {
    const w = underRoot(() => h(SortTrigger, { columnId: 'department' }))
    const button = w.find('.vt-sort')
    expect(button.attributes('title')).toBe(DEFAULT_LABELS.sortByColumn('Department'))
    expect(w.find('.vt-sort-label').text()).toBe('Department')
  })

  it('names a ColumnResizeHandle after the column header', () => {
    const w = underRoot(() => h(ColumnResizeHandle, { columnId: 'department' }))
    expect(w.find('.vt-resize').attributes('aria-label')).toBe(
      DEFAULT_LABELS.resizeColumn('Department'),
    )
  })
})

describe('ColumnDragGhost without a root', () => {
  it('throws the requireTableContext message instead of rendering nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(() => mount(ColumnDragGhost)).toThrow('<ColumnDragGhost> needs a <TableRoot> ancestor, or a provideTableContext() call above it.')
    } finally {
      warn.mockRestore()
    }
  })
})

describe('explicit props, with no table context above', () => {
  it('SortTrigger shows the badge for an explicit index, and none for 0', () => {
    const shown = mount(SortTrigger, { props: { columnId: 'x', index: 2 } })
    expect(shown.find('.vt-sort-index').text()).toBe('2')
    const none = mount(SortTrigger, { props: { columnId: 'x', index: 0 } })
    expect(none.find('.vt-sort-index').exists()).toBe(false)
  })

  it('TableGroupRow takes the column label from a prop', () => {
    const w = mount(TableGroupRow, { props: { group, colspan: 1, columnLabel: 'Department' } })
    expect(w.find('.vt-group-toggle').attributes('aria-label')).toBe(
      DEFAULT_LABELS.collapseGroup('Department', 'Research'),
    )
    expect(w.find('.vt-group-column').text()).toBe('Department')
  })
})

describe('renders standalone, with no table context above it', () => {
  it('ColumnFilterPopover lists the facets it was given and emits on Apply', async () => {
    const w = mount(ColumnFilterPopover, {
      props: {
        columnId: 'department',
        type: 'enum',
        teleport: false,
        facets: [
          { value: 'Research', count: 2 },
          { value: 'Support', count: 2 },
        ],
      },
    })
    await w.find('.vt-filter-trigger').trigger('click')
    expect(w.findAll('.vt-valuelist-items .vt-valuelist-row')).toHaveLength(2)
    await w.find('.vt-valuelist-items .vt-valuelist-row input').trigger('click')
    await w.find('.vt-btn-primary').trigger('click')
    expect(w.emitted('update:modelValue')?.[0]?.[0]).toEqual({
      kind: 'values',
      include: ['Support'],
      includeBlanks: true,
    })
  })

  it('SortTrigger emits sort on click', async () => {
    const w = mount(SortTrigger, { props: { columnId: 'name', label: 'Name' } })
    await w.find('.vt-sort').trigger('click')
    expect(w.emitted('sort')).toEqual([['name', false]])
  })

  it('TableRow reports its rowState as data-row-state and to the trailing slot', () => {
    const w = mount(TableRow, {
      props: { row: people[0] as unknown as Record<string, unknown>, columns: [resolved('name')], rowState: 'saving' },
      slots: { trailing: (slot: { rowState?: string }) => h('span', { class: 'probe' }, slot.rowState) },
    })
    expect(w.find('tr').attributes('data-row-state')).toBe('saving')
    expect(w.find('.probe').text()).toBe('saving')
  })

  it('TableGroupRow counts leadingCells into its colspan', () => {
    const span = (leadingCells?: number) =>
      Number(
        mount(TableGroupRow, { props: { group, columns: [resolved('name')], leadingCells } })
          .find('td')
          .attributes('colspan'),
      )
    expect(span(1)).toBe(span() + 1)
  })

  it('TableGroupRow emits toggle on click', async () => {
    const w = mount(TableGroupRow, { props: { group, colspan: 1 } })
    await w.find('.vt-group-toggle').trigger('click')
    expect(w.emitted('toggle')).toEqual([['department:Research', true]])
  })
})
