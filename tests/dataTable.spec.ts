import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, reactive, ref } from 'vue'
import DataTable from '../src/components/preset/DataTable.vue'
import TableRoot from '../src/components/primitives/TableRoot.vue'
import TablePagination from '../src/components/primitives/TablePagination.vue'
import TableRow from '../src/components/primitives/TableRow.vue'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useInfiniteDataSource } from '../src/core/useInfiniteDataSource'
import { useTableState } from '../src/core/useTableState'
import { useRowExpansion, type UseRowExpansion } from '../src/core/useRowExpansion'
import { valuesFilter } from '../src/core/filters/model'
import type { ResolvedColumn, SelectionState } from '../src/core/types'
import {
  aggregatedPersonColumns,
  groupedPersonColumns,
  headerIds,
  people,
  personColumnGroups,
  personColumns,
  resolved,
  type Person,
} from './fixtures'

// A failed assertion skips the case's own `wrapper.unmount()`; without this the
// teleported panel stays in <body> and the next case's lookup finds it.
enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.querySelectorAll('.vt-portal').forEach((node) => node.remove())
})

const columns = personColumns.map((column) =>
  column.id === 'name' ? { ...column, accessor: (row: Person) => row.name } : column,
)

function mountTable(props: Record<string, unknown> = {}, attachTo: Element = document.body) {
  const Host = defineComponent({
    setup() {
      const state = useTableState({ pageSize: 3 })
      // Synchronous by default here: these tests are about the markup the
      // preset renders, not about when the filter settles. The debounce gets
      // its own test below.
      const source = useLocalDataSource<Person>(people, columns, state.query, {
        debounceMs: (props.debounceMs as number) ?? 0,
      })
      const { debounceMs: _debounceMs, ...rest } = props
      return () => h(DataTable as never, { columns, source, state, ...rest })
    },
  })
  return mount(Host, { attachTo })
}

function bodyText(wrapper: ReturnType<typeof mountTable>): string[] {
  return wrapper.findAll('tbody tr').map((row) => row.text())
}

describe('DataTable rendering', () => {
  it('renders a header and the first page of rows', () => {
    const wrapper = mountTable()
    const headers = wrapper.findAll('thead th').map((th) => th.text())
    expect(headers.join(' ')).toContain('Name')
    expect(headers.join(' ')).toContain('Salary')
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
    wrapper.unmount()
  })

  it('reads cells through the column accessor and format', () => {
    const wrapper = mountTable()
    // `salary` has no format here, `active` does not either — but the date and
    // number columns must still stringify rather than render "[object Object]".
    expect(bodyText(wrapper)[0]).toContain('Ada Lovelace')
    expect(bodyText(wrapper)[0]).toContain('120000')
    wrapper.unmount()
  })

  it('sorts when a header trigger is clicked', async () => {
    const wrapper = mountTable()
    const salaryHeader = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'salary')!

    await salaryHeader.find('button.vt-sort').trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBe('asc')
    expect(bodyText(wrapper)[0]).toContain('Item 10') // 60000, the lowest

    await salaryHeader.find('button.vt-sort').trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBe('desc')
    expect(bodyText(wrapper)[0]).toContain('Barbara Liskov') // 150000, the highest

    // Third click clears the sort.
    await salaryHeader.find('button.vt-sort').trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBeUndefined()
    wrapper.unmount()
  })

  it('sorts when the cell around the trigger is clicked, and only once', async () => {
    const wrapper = mountTable()
    const salaryHeader = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'salary')!

    // The padding around the label, which the pointer cursor already claimed.
    await salaryHeader.trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBe('asc')

    // The trigger's own click bubbles up to the cell. Acting on both would
    // land on 'desc' in one click.
    await salaryHeader.find('button.vt-sort').trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBe('desc')

    // Shift is additive from the cell too, the same as from the trigger.
    const nameHeader = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'name')!
    await nameHeader.trigger('click', { shiftKey: true })
    expect(salaryHeader.attributes('data-sorted')).toBe('desc')
    expect(nameHeader.attributes('data-sorted')).toBe('asc')
    wrapper.unmount()
  })

  it('leaves the cell click to the controls inside it', async () => {
    const wrapper = mountTable()
    const salaryHeader = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'salary')!

    // The resize handle is a `<span role="separator">`, not a button, and a
    // drag of it must not also sort the column it resizes.
    await salaryHeader.find('.vt-resize').trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBeUndefined()

    await salaryHeader.find('.vt-filter-trigger').trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBeUndefined()
    wrapper.unmount()
  })

  it('does not sort a header that cannot, however much of it is clicked', async () => {
    const wrapper = mountTable({
      columns: [
        { id: 'name', header: 'Name' },
        { id: 'salary', header: 'Salary', sortable: false },
      ],
    })
    const salaryHeader = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'salary')!
    await salaryHeader.trigger('click')
    expect(salaryHeader.attributes('data-sorted')).toBeUndefined()
    wrapper.unmount()
  })

  it('marks what a header cell can do, not only what it is doing', () => {
    // Capability, which is what the stylesheet points the cursor at. jsdom
    // applies no CSS, so the attribute is the whole testable half.
    const wrapper = mountTable({
      columns: [
        { id: 'name', header: 'Name' },
        { id: 'salary', header: 'Salary', sortable: false, filterable: false },
      ],
    })
    const header = (id: string) =>
      wrapper.findAll('thead th').find((th) => th.attributes('data-column') === id)!

    expect(header('name').attributes('data-sortable')).toBe('true')
    expect(header('name').attributes('data-filterable')).toBe('true')
    expect(header('salary').attributes('data-sortable')).toBeUndefined()
    expect(header('salary').attributes('data-filterable')).toBeUndefined()
    wrapper.unmount()
  })

  it('shows the direction on the trigger itself, not only on the cell', async () => {
    const wrapper = mountTable()
    const trigger = () =>
      wrapper
        .findAll('thead th')
        .find((th) => th.attributes('data-column') === 'salary')!
        .find('button.vt-sort')

    // `direction` is a stand-in prop whose type includes `false`, so Vue counts
    // it as a boolean prop; an absent one cast to `false` would read as "not
    // sorted" and pin the arrow to its unsorted glyph forever, while the `<th>`
    // — which reads the resolved column instead — kept updating.
    expect(trigger().attributes('data-direction')).toBe('none')
    expect(trigger().find('.vt-sort-icon').text()).toBe('\u21c5')

    await trigger().trigger('click')
    expect(trigger().attributes('data-direction')).toBe('asc')
    expect(trigger().find('.vt-sort-icon').text()).toBe('\u25b2')

    await trigger().trigger('click')
    expect(trigger().attributes('data-direction')).toBe('desc')
    expect(trigger().find('.vt-sort-icon').text()).toBe('\u25bc')
    wrapper.unmount()
  })

  it('builds a multi-sort on shift-click and shows the rank badge', async () => {
    const wrapper = mountTable()
    const header = (id: string) =>
      wrapper.findAll('thead th').find((th) => th.attributes('data-column') === id)!

    await header('department').find('button.vt-sort').trigger('click', { shiftKey: true })
    await header('salary').find('button.vt-sort').trigger('click', { shiftKey: true })

    expect(header('department').attributes('data-sorted')).toBe('asc')
    expect(header('salary').attributes('data-sorted')).toBe('asc')
    expect(header('salary').find('.vt-sort-index').text()).toBe('2')
    wrapper.unmount()
  })

  it('filters through the global search box', async () => {
    const wrapper = mountTable()
    const search = wrapper.find('input.vt-search')
    await search.setValue('research')
    await nextTick()
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    wrapper.unmount()
  })

  it('coalesces typing in the search box', async () => {
    vi.useFakeTimers()
    const wrapper = mountTable({ debounceMs: 150 })
    const search = wrapper.find('input.vt-search')

    for (const term of ['r', 're', 'res', 'research']) await search.setValue(term)
    await nextTick()
    // Mid-burst the table has not moved — which is the entire point.
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)

    vi.advanceTimersByTime(150)
    await nextTick()
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    wrapper.unmount()
    vi.useRealTimers()
  })

  it('shows the empty state when nothing matches', async () => {
    const wrapper = mountTable()
    await wrapper.find('input.vt-search').setValue('zzzz-nothing')
    await nextTick()
    expect(wrapper.text()).toContain('No Data')
    wrapper.unmount()
  })

  it('paginates and reports the row range', async () => {
    const wrapper = mountTable()
    expect(wrapper.find('.vt-pagination-summary').text()).toContain('1–3 of 7')

    const nextButton = wrapper.find('button[aria-label="Next page"]')
    await nextButton.trigger('click')
    await nextTick()

    expect(wrapper.find('.vt-pagination-summary').text()).toContain('4–6 of 7')
    expect(bodyText(wrapper)[0]).toContain('Katherine Johnson')
    wrapper.unmount()
  })
})

describe('DataTable selection', () => {
  it('selects rows and marks them in the DOM', async () => {
    const wrapper = mountTable({ selectable: true })
    const firstRowCheckbox = wrapper.findAll('tbody tr')[0]!.find('input[type="checkbox"]')

    await firstRowCheckbox.trigger('click')
    await nextTick()

    expect(wrapper.findAll('tbody tr')[0]!.attributes('data-selected')).toBe('true')
    expect(wrapper.text()).toContain('1 selected')
    wrapper.unmount()
  })

  it('select-all only covers the visible page, then offers all matching', async () => {
    const wrapper = mountTable({ selectable: true })
    const headerCheckbox = wrapper.find('thead input[type="checkbox"]')

    await headerCheckbox.trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('3 selected')
    // 7 total vs 3 on this page, so the escalation banner appears.
    expect(wrapper.text()).toContain('Select all 7 matching rows')

    await wrapper.find('.vt-selectall-banner button').trigger('click')
    await nextTick()
    expect(wrapper.text()).toContain('7 selected')
    wrapper.unmount()
  })

  it('keeps selection across a page change', async () => {
    const wrapper = mountTable({ selectable: true })
    await wrapper.findAll('tbody tr')[0]!.find('input[type="checkbox"]').trigger('click')
    await wrapper.find('button[aria-label="Next page"]').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('1 selected')
    expect(wrapper.findAll('tbody tr')[0]!.attributes('data-selected')).toBeUndefined()
    wrapper.unmount()
  })

  it('hides the header checkbox in single-select mode', () => {
    const wrapper = mountTable({ selectable: 'single' })
    expect(wrapper.find('thead input[type="checkbox"]').exists()).toBe(false)
    expect(wrapper.find('tbody input[type="checkbox"]').exists()).toBe(true)
    wrapper.unmount()
  })

  // The mode string has to survive the trip through DataTable into
  // `useRowSelection`; collapsing it to a boolean anywhere in between turns
  // single-select into multi-select while still looking single (no header
  // checkbox), which is the worst possible failure mode.
  it('replaces the previous row in single-select mode', async () => {
    const wrapper = mountTable({ selectable: 'single' })
    const rows = () => wrapper.findAll('tbody tr')

    await rows()[0]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()
    await rows()[1]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()

    expect(rows()[0]!.attributes('data-selected')).toBeUndefined()
    expect(rows()[1]!.attributes('data-selected')).toBe('true')
    expect(wrapper.text()).toContain('1 selected')
    wrapper.unmount()
  })

  // The selection composable used to be created only when `selectable` was
  // truthy at setup, so turning it on later rendered a checkbox column with
  // nothing behind it.
  it('starts working when selectable is switched on at runtime', async () => {
    const selectable = ref<boolean | 'single'>(false)
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query)
        return () => h(DataTable as never, { columns, source, state, selectable: selectable.value })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    expect(wrapper.find('tbody input[type="checkbox"]').exists()).toBe(false)

    selectable.value = true
    await nextTick()

    const checkbox = wrapper.find('tbody input[type="checkbox"]')
    expect(checkbox.exists()).toBe(true)
    await checkbox.trigger('click')
    await nextTick()

    expect(wrapper.findAll('tbody tr')[0]!.attributes('data-selected')).toBe('true')
    expect(wrapper.text()).toContain('1 selected')
    wrapper.unmount()
  })

  it('switches selection mode without remounting', async () => {
    const selectable = ref<boolean | 'single'>(true)
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query)
        return () => h(DataTable as never, { columns, source, state, selectable: selectable.value })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    const rows = () => wrapper.findAll('tbody tr')

    await rows()[0]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()
    expect(wrapper.text()).toContain('1 selected')

    selectable.value = 'single'
    await nextTick()
    await rows()[1]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()

    // Single mode now applies to a selection that already existed.
    expect(rows()[0]!.attributes('data-selected')).toBeUndefined()
    expect(wrapper.text()).toContain('1 selected')
    wrapper.unmount()
  })
})

describe('DataTable filter indicators', () => {
  /**
   * B6: the header funnel tested `filters[id] !== undefined` while the chip row
   * tested `pruneFilters`. A no-op filter arriving from `initialFilters` or a
   * URL therefore lit up the header with no chip to explain or clear it.
   */
  it('does not flag a column whose filter matches everything', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({
          pageSize: 3,
          initialFilters: { department: valuesFilter(null) },
        })
        const source = useLocalDataSource<Person>(people, columns, state.query)
        return () => h(DataTable as never, { columns, source, state })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    const header = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'department')!

    expect(header.attributes('data-filtered')).toBeUndefined()
    expect(wrapper.find('.vt-chip').exists()).toBe(false)
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
    wrapper.unmount()
  })

  it('flags a column whose filter actually narrows the rows', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({
          pageSize: 3,
          initialFilters: { department: valuesFilter(['Engineering']) },
        })
        const source = useLocalDataSource<Person>(people, columns, state.query)
        return () => h(DataTable as never, { columns, source, state })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    const header = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'department')!

    expect(header.attributes('data-filtered')).toBe('true')
    expect(wrapper.find('.vt-chip').text()).toContain('Department')
    wrapper.unmount()
  })
})

describe('DataTable checkbox state', () => {
  /**
   * B5: the input used to toggle itself before the handler ran. When the model
   * then declined to change, the vnode prop was unchanged, Vue patched nothing,
   * and the DOM kept a checked box the selection never contained.
   */
  it('never shows a checked box the model did not accept', async () => {
    const wrapper = mountTable({ selectable: true, isRowSelectable: () => false })
    const header = wrapper.find('thead input[type="checkbox"]')

    await header.trigger('click')
    await nextTick()

    expect((header.element as HTMLInputElement).checked).toBe(false)
    expect(wrapper.text()).not.toContain('selected')
    wrapper.unmount()
  })

  it('keeps the DOM in step with the model on a normal toggle', async () => {
    const wrapper = mountTable({ selectable: true })
    const box = () =>
      wrapper.findAll('tbody tr')[0]!.find('input[type="checkbox"]').element as HTMLInputElement

    await wrapper.findAll('tbody tr')[0]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()
    expect(box().checked).toBe(true)

    await wrapper.findAll('tbody tr')[0]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()
    expect(box().checked).toBe(false)
    wrapper.unmount()
  })
})

describe('DataTable row identity', () => {
  interface Ticket extends Record<string, unknown> {
    ref: string
    title: string
  }

  const ticketColumns = [
    { id: 'ref', header: 'Ref' },
    { id: 'title', header: 'Title' },
  ]

  function mountTickets(rows: Ticket[], props: Record<string, unknown> = {}) {
    const data = ref(rows)
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 10 })
        const source = useLocalDataSource<Ticket>(data, ticketColumns, state.query)
        return () => h(DataTable as never, { columns: ticketColumns, source, state, ...props })
      },
    })
    return { wrapper: mount(Host, { attachTo: document.body }), data }
  }

  /**
   * Keys used to come from `row.id ?? JSON.stringify(row)`, ignoring the
   * documented `getRowId` prop. Serialising the row makes the key depend on the
   * row's *contents*, so editing any field looks like a different row and Vue
   * throws the DOM node away instead of patching it.
   */
  it('keys rows through getRowId, so editing a field patches in place', async () => {
    const { wrapper, data } = mountTickets([{ ref: 'T-1', title: 'first' }], {
      getRowId: (row: Ticket) => row.ref,
    })

    const before = wrapper.find('tbody tr').element
    data.value = [{ ref: 'T-1', title: 'edited' }]
    await nextTick()

    expect(wrapper.find('tbody tr').text()).toContain('edited')
    expect(wrapper.find('tbody tr').element).toBe(before)
    wrapper.unmount()
  })

  it('still renders rows that have neither id nor getRowId', () => {
    const { wrapper } = mountTickets([
      { ref: 'T-1', title: 'first' },
      { ref: 'T-2', title: 'second' },
    ])
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    wrapper.unmount()
  })
})

describe('DataTable filter popover', () => {
  /**
   * The panel is teleported to `<body>`, so it is not a descendant of the
   * header cell that owns it — look it up in the document instead.
   */
  function panel(): HTMLElement {
    const element = document.querySelector('.vt-filter-panel')
    if (!element) throw new Error('filter panel is not open')
    return element as HTMLElement
  }

  function panelRows(): HTMLElement[] {
    return [...panel().querySelectorAll('.vt-valuelist-row')] as HTMLElement[]
  }

  function click(element: Element | null | undefined): Promise<void> {
    if (!element) throw new Error('element not found')
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    return nextTick()
  }

  async function openDepartmentFilter(wrapper: ReturnType<typeof mountTable>) {
    const header = () =>
      wrapper.findAll('thead th').find((th) => th.attributes('data-column') === 'department')!
    await header().find('.vt-filter-trigger').trigger('click')
    await nextTick()
    await nextTick()
    return header
  }

  /** Uncheck "(Select All)", tick Engineering, Apply. */
  async function filterToEngineering() {
    const rows = panelRows()
    await click(rows[0]?.querySelector('input'))
    await click(rows.find((row) => row.textContent?.includes('Engineering'))?.querySelector('input'))
    await click(panel().querySelector('.vt-btn-primary'))
    await nextTick()
  }

  it('opens a facet list built from the data', async () => {
    const wrapper = mountTable()
    await openDepartmentFilter(wrapper)

    expect(panel().textContent).toContain('Engineering')
    expect(panel().textContent).toContain('(Blanks)')
    wrapper.unmount()
  })

  // A3: `.vt-th` and `.vt-scroll` both clip their overflow, so a panel rendered
  // in place is cropped to the header cell. It has to escape both.
  it('renders the panel outside the scroll container', async () => {
    const wrapper = mountTable()
    await openDepartmentFilter(wrapper)

    expect(panel().parentElement).toBe(document.body)
    expect(wrapper.find('.vt-scroll').element.contains(panel())).toBe(false)
    // And it carries the theme class, since the variables no longer inherit.
    expect(panel().classList.contains('vt-portal')).toBe(true)
    wrapper.unmount()
  })

  it('removes the teleported panel when the table unmounts', async () => {
    const wrapper = mountTable()
    await openDepartmentFilter(wrapper)
    expect(document.querySelectorAll('.vt-filter-panel')).toHaveLength(1)

    wrapper.unmount()
    expect(document.querySelectorAll('.vt-filter-panel')).toHaveLength(0)
  })

  it('applies a value filter and flags the column as filtered', async () => {
    const wrapper = mountTable()
    const header = await openDepartmentFilter(wrapper)
    await filterToEngineering()

    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    expect(header().attributes('data-filtered')).toBe('true')
    expect(wrapper.find('.vt-chip').text()).toContain('Department')
    wrapper.unmount()
  })

  it('clears a filter from its chip', async () => {
    const wrapper = mountTable()
    await openDepartmentFilter(wrapper)
    await filterToEngineering()
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)

    await wrapper.find('.vt-chip-remove').trigger('click')
    await nextTick()
    expect(wrapper.findAll('tbody tr')).toHaveLength(3) // back to a full page
    wrapper.unmount()
  })

  // B4: a rejecting facet source used to escape as an unhandled rejection and
  // leave an unexplained empty checklist.
  it('surfaces a facet fetch failure instead of rejecting unhandled', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (event: PromiseRejectionEvent) => {
      unhandled.push(event.reason)
      event.preventDefault()
    }
    window.addEventListener('unhandledrejection', onUnhandled)

    let attempt = 0
    const failing = {
      ...useLocalDataSource<Person>(people, columns, useTableState().query),
      facets: async () => {
        attempt += 1
        if (attempt === 1) throw new Error('facet endpoint down')
        return [{ value: 'Engineering', count: 2 }]
      },
    }
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        return () => h(DataTable as never, { columns, source: failing, state })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    await openDepartmentFilter(wrapper)

    expect(panel().querySelector('.vt-filter-error')).not.toBeNull()
    expect(panel().textContent).toContain('Could not load filter values')

    // And the panel offers a way back rather than staying broken.
    await click(panel().querySelector('.vt-filter-error button'))
    await nextTick()
    expect(panel().querySelector('.vt-filter-error')).toBeNull()
    expect(panel().textContent).toContain('Engineering')

    await nextTick()
    expect(unhandled).toEqual([])
    window.removeEventListener('unhandledrejection', onUnhandled)
    wrapper.unmount()
  })
})

describe('primitives used standalone', () => {
  it('TablePagination works with no TableRoot ancestor', async () => {
    const page = ref(2)
    const wrapper = mount(TablePagination, {
      props: {
        page: page.value,
        pageSize: 10,
        total: 95,
        'onUpdate:page': (next: number) => (page.value = next),
      },
    })

    expect(wrapper.find('.vt-pagination-summary').text()).toContain('11–20 of 95')
    await wrapper.find('button[aria-label="Next page"]').trigger('click')
    expect(page.value).toBe(3)
    wrapper.unmount()
  })

  it('TableRoot renders nothing of its own — the slot decides the markup', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 2 })
        const source = useLocalDataSource<Person>(people, columns, state.query)
        return () =>
          h(
            TableRoot as never,
            { columns, source, state },
            {
              default: ({ rows, total }: { rows: Person[]; total: number }) =>
                h('ul', rows.map((row) => h('li', `${row.name} of ${total}`))),
            },
          )
      },
    })

    const wrapper = mount(Host)
    expect(wrapper.find('table').exists()).toBe(false)
    expect(wrapper.findAll('li')).toHaveLength(2)
    expect(wrapper.find('li').text()).toBe('Ada Lovelace of 7')
    wrapper.unmount()
  })
})

describe('pager configuration', () => {
  const rows200 = Array.from({ length: 200 }, (_, i) => ({
    ...people[i % people.length]!,
    id: i + 1,
  }))

  function mountOwnedPager(pagerProps: Record<string, unknown> = {}) {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 10 })
        const source = useInfiniteDataSource<Person>(
          async () => ({ rows: people, total: 250 }),
          state.query,
        )
        return () =>
          h(
            TableRoot as never,
            { columns, source, state },
            { default: () => h(TablePagination, pagerProps) },
          )
      },
    })
    return mount(Host)
  }

  function mountRootPager(siblingCount?: number) {
    const state = useTableState({ pageSize: 10 })
    state.setPage(10)
    const Host = defineComponent({
      setup() {
        const source = useLocalDataSource<Person>(rows200, columns, state.query, { debounceMs: 0 })
        return () =>
          h(
            TableRoot as never,
            { columns, source, state, ...(siblingCount === undefined ? {} : { siblingCount }) },
            { default: () => h(TablePagination) },
          )
      },
    })
    return { wrapper: mount(Host), state }
  }

  const numbered = (wrapper: VueWrapper) =>
    wrapper
      .findAll('.vt-page-btn')
      .filter((button) => !button.attributes('aria-label'))
      .map((button) => button.text())

  it("a prop-less TablePagination under a TableRoot shows the root's sibling-count", async () => {
    const { wrapper, state } = mountRootPager(2)
    expect(numbered(wrapper)).toEqual(['1', '8', '9', '10', '11', '12', '20'])
    const twelve = wrapper.findAll('.vt-page-btn').find((b) => b.text() === '12')!
    await twelve.trigger('click')
    expect(state.page.value).toBe(12)
    expect(wrapper.findComponent(TablePagination).emitted('update:page')).toEqual([[12]])
    wrapper.unmount()
  })

  it('a prop-less pager under a source that owns its paging shows one page', async () => {
    const wrapper = mountOwnedPager()
    await vi.waitFor(() => expect(wrapper.text()).toContain('250'))
    expect(numbered(wrapper)).toEqual(['1'])
    wrapper.unmount()
  })

  it('a pager given only sibling-count under a source that owns its paging shows one page', async () => {
    const wrapper = mountOwnedPager({ siblingCount: 2 })
    await vi.waitFor(() => expect(wrapper.text()).toContain('250'))
    expect(numbered(wrapper)).toEqual(['1'])
    wrapper.unmount()
  })

  it('keeps one sibling each side when the root sets none', () => {
    const { wrapper } = mountRootPager()
    expect(numbered(wrapper)).toEqual(['1', '9', '10', '11', '20'])
    wrapper.unmount()
  })

  it('DataTable page-size 20 shows 20 selected in the size select', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 20 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () => h(DataTable as never, { columns, source, state, pageSize: 20 })
      },
    })
    const wrapper = mount(Host)
    const select = wrapper.find('.vt-pagination-size select')
    expect((select.element as HTMLSelectElement).value).toBe('20')
    const selected = (select.element as HTMLSelectElement).selectedOptions[0]!
    expect(selected.textContent).toContain('20')
    expect(select.findAll('option').map((o) => o.element.value)).toEqual([
      '10',
      '20',
      '25',
      '50',
      '100',
    ])
    wrapper.unmount()
  })

  it('DataTable sibling-count and page-sizes reach its pager', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 20 })
        state.setPage(5)
        const source = useLocalDataSource<Person>(rows200, columns, state.query, { debounceMs: 0 })
        return () =>
          h(DataTable as never, { columns, source, state, siblingCount: 2, pageSizes: [20, 40] })
      },
    })
    const wrapper = mount(Host)
    // 10 pages, page 5, two siblings: 1 .. 3 4 5 6 7 .. 10 -> five around page 5.
    const around = wrapper
      .findAll('.vt-pagination .vt-page-btn')
      .filter((b) => !b.attributes('aria-label'))
      .map((b) => b.text())
    expect(around).toEqual(expect.arrayContaining(['3', '4', '5', '6', '7']))
    expect(
      wrapper.findAll('.vt-pagination-size option').map((o) => (o.element as HTMLOptionElement).value),
    ).toEqual(['20', '40'])
    wrapper.unmount()
  })
})

describe('column layout', () => {
  it('applies resolved widths and sticky offsets to pinned columns', () => {
    const pinned = columns.map((column) =>
      column.id === 'name' ? { ...column, pinned: 'left' as const, width: 200 } : column,
    )
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, pinned, state.query)
        return () => h(DataTable as never, { columns: pinned, source, state })
      },
    })

    const wrapper = mount(Host)
    const nameHeader = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'name')!

    expect(nameHeader.attributes('data-pinned')).toBe('left')
    expect(nameHeader.attributes('style')).toContain('left: 0px')
    expect(wrapper.find('colgroup col').attributes('style')).toContain('width: 200px')
    wrapper.unmount()
  })

  it('hides a column through the columns menu', async () => {
    const wrapper = mountTable()
    await wrapper.find('.vt-columns-menu > button').trigger('click')
    await nextTick()

    const before = wrapper.findAll('thead th').length
    // The panel is teleported to `<body>`, out of the wrapper's reach.
    const emailRow = [...document.body.querySelectorAll<HTMLElement>('.vt-columns-row')].find(
      (row) => row.textContent!.includes('Department'),
    )!
    emailRow
      .querySelector('input[type="checkbox"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    expect(wrapper.findAll('thead th').length).toBe(before - 1)
    wrapper.unmount()
  })

  // Double-click is the way back from a drag. It used to write a flat 160,
  // which is a number the column never declared and left a column that *had*
  // declared one unable to return to it.
  it('double-clicking a resize handle restores the declared width', async () => {
    const sized = columns.map((column) =>
      column.id === 'name' ? { ...column, width: 200 } : column,
    )
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, sized, state.query)
        return () => h(DataTable as never, { columns: sized, source, state })
      },
    })

    const wrapper = mount(Host)
    const firstCol = () => wrapper.find('colgroup col')
    const handle = wrapper
      .findAll('thead th')
      .find((th) => th.attributes('data-column') === 'name')!
      .find('.vt-resize')

    // Shift+ArrowRight is the keyboard resize: 200 + 40.
    await handle.trigger('keydown', { key: 'ArrowRight', shiftKey: true })
    expect(firstCol().attributes('style')).toContain('width: 240px')

    await handle.trigger('dblclick')
    expect(firstCol().attributes('style')).toContain('width: 200px')
    wrapper.unmount()
  })
})

/*
 * The two slots nothing else reaches for. Both are part of the preset's slot
 * API and neither appeared in the demo, the playground or a spec — so when the
 * header and the footer moved into components of their own, the forwarding
 * that keeps those slots working had nothing watching it.
 */
describe('header and footer slots', () => {
  it('headerGroup replaces a band label', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, groupedPersonColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(
            DataTable as never,
            { columns: groupedPersonColumns, columnGroups: personColumnGroups, source, state },
            {
              headerGroup: ({ label }: { label: string }) =>
                h('span', { class: 'band-slot' }, `band:${label}`),
            },
          )
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    const bands = wrapper.findAll('.band-slot').map((node) => node.text())
    expect(bands.length).toBeGreaterThan(0)
    expect(bands.some((text) => text.startsWith('band:'))).toBe(true)
    // The default it replaced is gone, not merely covered.
    expect(wrapper.find('.vt-th-group .vt-th-label').exists()).toBe(false)
    wrapper.unmount()
  })

  it('footer replaces an aggregate cell, and receives its text', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, aggregatedPersonColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(
            DataTable as never,
            { columns: aggregatedPersonColumns, source, state, showFooter: true },
            {
              footer: ({ column, text }: { column: ResolvedColumn<Person>; text: string }) =>
                h('span', { class: 'foot-slot' }, `${column.id}=${text}`),
            },
          )
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    const cells = wrapper.findAll('tfoot .foot-slot').map((node) => node.text())
    expect(cells.length).toBe(aggregatedPersonColumns.length)
    // `salary` aggregates `sum`, so the slot must be handed a real number.
    expect(cells.find((text) => text.startsWith('salary='))).not.toBe('salary=')
    wrapper.unmount()
  })

  it('renders the default footer label when no slot is given', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, aggregatedPersonColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(DataTable as never, {
            columns: aggregatedPersonColumns,
            source,
            state,
            showFooter: true,
            footerLabel: 'Sum',
          })
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    expect(wrapper.find('tfoot').text()).toContain('Sum')
    wrapper.unmount()
  })
})

/*
 * The preset's body slots, all of which now reach `<tbody>` through
 * `DataTableBody` rather than being written inline. Removing that forwarding
 * entirely used to fail exactly one test — an `editor:<id>` case — so
 * `cell:<id>`, `rowActions`, `empty`, `error`, `group` and `groupAggregate`
 * were being forwarded on trust.
 */
describe('body slots survive the forwarding', () => {
  it('cell:<id> replaces one column and leaves the others alone', () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(
            DataTable as never,
            { columns, source, state },
            {
              'cell:name': ({ text }: { text: string }) =>
                h('b', { class: 'mine' }, `${text}!`),
            },
          )
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    const mine = wrapper.findAll('tbody .mine').map((node) => node.text())
    expect(mine[0]).toBe('Ada Lovelace!')
    expect(mine).toHaveLength(3)
    // The column next to it still renders its default text.
    expect(wrapper.find('tbody tr').text()).toContain('120000')
    wrapper.unmount()
  })

  it('empty replaces the no-rows message', async () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        state.setSearch('nothing matches this')
        return () =>
          h(
            DataTable as never,
            { columns, source, state },
            { empty: () => h('span', { class: 'mine' }, 'none at all') },
          )
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    expect(wrapper.find('.mine').text()).toBe('none at all')
    expect(wrapper.text()).not.toContain('No Data')
    wrapper.unmount()
  })

  it('falls back to emptyMessage when no slot is given', async () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        state.setSearch('nothing matches this')
        return () => h(DataTable as never, { columns, source, state, emptyMessage: 'Nada' })
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    // The body owns this fallback now; forwarding only the slots a caller
    // actually passed is what keeps it reachable.
    expect(wrapper.find('.vt-row-message').text()).toBe('Nada')
    wrapper.unmount()
  })

  it('group and groupAggregate replace the band header', async () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 20 })
        const source = useLocalDataSource<Person>(people, aggregatedPersonColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(
            DataTable as never,
            {
              columns: aggregatedPersonColumns,
              source,
              state,
              initialGroupBy: ['department'],
            },
            {
              group: ({ group }: { group: { label: string } }) =>
                h('span', { class: 'mine' }, `G:${group.label}`),
              groupAggregate: ({ text }: { text: string }) =>
                h('span', { class: 'agg' }, `A:${text}`),
            },
          )
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    const bands = wrapper.findAll('.mine').map((node) => node.text())
    expect(bands.length).toBeGreaterThan(0)
    expect(bands[0]!.startsWith('G:')).toBe(true)
    expect(wrapper.findAll('.agg').length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('error replaces the failure row and keeps refresh reachable', async () => {
    const refresh = vi.fn()
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = {
          rows: ref([]),
          total: ref(0),
          loading: ref(false),
          error: ref(new Error('boom')),
          refresh,
          facets: async () => [],
          remote: true,
        }
        return () =>
          h(
            DataTable as never,
            { columns, source, state },
            {
              error: ({ error: err }: { error: Error }) =>
                h('span', { class: 'mine' }, `E:${err.message}`),
            },
          )
      },
    })

    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    expect(wrapper.find('.mine').text()).toBe('E:boom')
    // The default retry button is gone, replaced rather than added to.
    expect(wrapper.find('.vt-error').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('TableRow as a primitive', () => {
  // A plain record rather than a `Person`: `TableRow` is generic over
  // `Record<string, unknown>`, and these two tests are about a row rendering
  // with no table above it, not about any particular row shape.
  const row: Record<string, unknown> = { id: 1, name: 'Ada Lovelace', salary: 120000 }

  it('renders standalone, with no table context above it', () => {
    // The property every primitive here is meant to have: usable on its own.
    // A row that needed a `<TableRoot>` could not be assembled into a custom
    // `<tbody>`, which is the whole reason the layer exists.
    const wrapper = mount(TableRow, {
      props: {
        row,
        columns: [
          resolved('name', { resolvedWidth: undefined, header: 'Name' }),
          resolved('salary', { resolvedWidth: undefined, header: 'Salary', format: (value) => `$${value}` }),
        ],
      },
    })

    const cells = wrapper.findAll('td')
    expect(cells).toHaveLength(2)
    expect(cells[0]!.text()).toBe('Ada Lovelace')
    // Formatting comes from the column even with no context to route it.
    expect(cells[1]!.text()).toBe('$120000')
    wrapper.unmount()
  })

  it('reads each cell once rather than once per use', () => {
    let reads = 0
    const wrapper = mount(TableRow, {
      props: {
        row,
        columns: [
          resolved('name', {
            resolvedWidth: undefined,
            header: 'Name',
            accessor: (source) => {
              reads += 1
              return source.name
            },
          }),
        ],
      },
    })

    // Inlined in the preset's template this was three reads: twice to build the
    // slot props, once more for the fallback content.
    expect(reads).toBe(1)
    wrapper.unmount()
  })
})

describe('rowClick', () => {
  it('emits the row that was clicked', async () => {
    // Worth pinning: the click reaches the `<tr>` through `TableRow`'s declared
    // `click` emit rather than through attribute fallthrough, and nothing else
    // in the suite would notice if that wiring came undone.
    const clicked: string[] = []
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(DataTable as never, {
            columns,
            source,
            state,
            onRowClick: (row: Person) => clicked.push(row.name),
          })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    await wrapper.findAll('tbody tr')[1]!.trigger('click')
    expect(clicked).toEqual(['Grace Hopper'])
    wrapper.unmount()
  })
})

describe('rowDblclick', () => {
  it('emits the row that was double-clicked', async () => {
    const seen: string[] = []
    const isMouseEvent: boolean[] = []
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(DataTable as never, {
            columns,
            source,
            state,
            onRowDblclick: (row: Person, event: MouseEvent) => {
              seen.push(row.name)
              isMouseEvent.push(event instanceof MouseEvent)
            },
          })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    await wrapper.findAll('tbody tr')[1]!.trigger('dblclick')
    expect(seen).toEqual(['Grace Hopper'])
    expect(isMouseEvent).toEqual([true])
    wrapper.unmount()
  })

  it('selects nothing', async () => {
    const wrapper = mountTable({ selectable: true, rowClickSelect: true })

    await wrapper.findAll('tbody tr')[0]!.trigger('dblclick')
    expect(wrapper.findAll('tbody tr[data-selected]')).toHaveLength(0)
    wrapper.unmount()
  })

  it('reports nothing from the selection checkbox, and still reports a plain cell', async () => {
    const onRowDblclick = vi.fn()
    const wrapper = mountTable({ selectable: true, onRowDblclick })
    const row = wrapper.findAll('tbody tr')[0]!

    await row.find('.vt-td-selection input').trigger('dblclick')
    expect(onRowDblclick).toHaveBeenCalledTimes(0)

    await row.findAll('td').at(-1)!.trigger('dblclick')
    expect(onRowDblclick).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})

describe('rowClass', () => {
  it('adds a static string to every data row', () => {
    const wrapper = mountTable({ rowClass: 'is-hot' })
    const rows = wrapper.findAll('tbody tr')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row.classes()).toEqual(['vt-tr', 'is-hot'])
    wrapper.unmount()
  })

  it('takes a function of the row', () => {
    const target = people[1]!.name
    const wrapper = mountTable({
      rowClass: (row: Person) => (row.name === target ? ['a', 'b'] : undefined),
    })
    const rows = wrapper.findAll('tbody tr')
    const hit = rows.filter((row) => row.text().includes(target))
    expect(hit).toHaveLength(1)
    expect(hit[0]!.classes()).toEqual(expect.arrayContaining(['vt-tr', 'a', 'b']))
    for (const row of rows.filter((r) => !r.text().includes(target))) {
      expect(row.attributes('class')).toBe('vt-tr')
    }
    wrapper.unmount()
  })

  it('takes an object', () => {
    const wrapper = mountTable({ rowClass: { 'is-on': true, 'is-off': false } })
    for (const row of wrapper.findAll('tbody tr')) {
      expect(row.classes()).toContain('is-on')
      expect(row.classes()).not.toContain('is-off')
    }
    wrapper.unmount()
  })

  it('hands the row a string even when the function returns an array', () => {
    const wrapper = mountTable({ rowClass: () => ['a', 'b'] })
    const first = wrapper.findAllComponents(TableRow)[0]! as unknown as VueWrapper
    expect(first.find('tr').attributes('class')).toBe('vt-tr a b')
    expect(typeof first.vm.$attrs.class).toBe('string')
    wrapper.unmount()
  })

  it('leaves the markup unchanged when there is nothing to add', () => {
    const plain = mountTable()
    const undef = mountTable({ rowClass: () => undefined })
    const empty = mountTable({ rowClass: () => ({}) })
    // The body only: the scroll box's measured style differs between mounts.
    const body = (w: typeof plain) => w.find('tbody').html()
    expect(body(undef)).toBe(body(plain))
    expect(body(empty)).toBe(body(plain))
    plain.unmount()
    undef.unmount()
    empty.unmount()
  })

  it('adds nothing to the message row', async () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        state.setSearch('nothing matches this')
        return () => h(DataTable as never, { columns, source, state, rowClass: 'is-hot' })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()
    expect(wrapper.findAll('tbody tr').length).toBeGreaterThan(0)
    expect(wrapper.find('tbody').text()).toContain('No Data')
    expect(wrapper.find('tbody .is-hot').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('DataTable loading state', () => {
  /*
   * `useLocalDataSource` hard-wires `loading` to `false`, so `mountTable` can
   * never reach this branch. A minimal hand-rolled `DataSource` is the only way
   * to render the overlay at all.
   */
  function mountLoading(
    props: Record<string, unknown> = {},
    slots: Record<string, unknown> = {},
    pageRows: Person[] = people.slice(0, 3),
  ) {
    const loading = ref(true)
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = {
          rows: ref(pageRows),
          total: ref(pageRows.length),
          loading,
          error: ref(null),
          refresh: () => {},
          facets: async () => [],
          remote: true,
        }
        return () => h(DataTable as never, { columns, source, state, ...props }, slots)
      },
    })
    return { wrapper: mount(Host, { attachTo: document.body }), loading }
  }

  it('shows a labelled pill, not a bare spinner', () => {
    const { wrapper } = mountLoading()
    const pill = wrapper.find('.vt-loading-pill')
    expect(pill.exists()).toBe(true)
    expect(pill.text()).toContain('Loading…')
    // The spinner is decoration once the word is real text; labelling it too
    // would have a screen reader announce the state twice.
    expect(pill.find('.vt-spinner').attributes('aria-hidden')).toBe('true')
    wrapper.unmount()
  })

  it('takes its wording from loadingMessage', () => {
    const { wrapper } = mountLoading({ loadingMessage: 'Fetching…' })
    expect(wrapper.find('.vt-loading-pill').text()).toContain('Fetching…')
    wrapper.unmount()
  })

  it('lets the loading slot replace the pill outright', () => {
    const { wrapper } = mountLoading({}, { loading: () => h('span', { class: 'mine' }, 'wait') })
    expect(wrapper.find('.vt-loading-pill').exists()).toBe(false)
    expect(wrapper.find('.mine').text()).toBe('wait')
    wrapper.unmount()
  })

  it('anchors the overlay outside the scroll box', () => {
    /*
     * The whole point of `.vt-scroll-frame`: an absolutely positioned child of
     * an `overflow: auto` element scrolls away with the content, so an overlay
     * inside `.vt-scroll` vanished on a table taller than its max-height. Only
     * the DOM position encodes that — no assertion on CSS could catch it.
     */
    const { wrapper } = mountLoading()
    expect(wrapper.find('.vt-scroll .vt-loading-overlay').exists()).toBe(false)
    expect(wrapper.find('.vt-scroll-frame > .vt-loading-overlay').exists()).toBe(true)
    wrapper.unmount()
  })

  it('keeps the live region mounted so the change is what gets announced', async () => {
    const { wrapper, loading } = mountLoading()
    const region = wrapper.find('[role="status"]')
    expect(region.exists()).toBe(true)
    expect(region.text()).toBe('Loading…')
    expect(wrapper.find('.vt-datatable').attributes('aria-busy')).toBe('true')

    loading.value = false
    await nextTick()
    // Still there, just empty: a region created alongside its content is not
    // reliably announced.
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    expect(wrapper.find('[role="status"]').text()).toBe('')
    expect(wrapper.find('.vt-datatable').attributes('aria-busy')).toBeUndefined()
    wrapper.unmount()
  })

  it('does not claim there are no rows while it is still fetching', async () => {
    // An empty page mid-fetch is not an empty result — with keepPreviousData
    // off, that is exactly the state between two requests.
    const { wrapper, loading } = mountLoading({}, {}, [])
    expect(wrapper.find('.vt-row-message').exists()).toBe(false)

    loading.value = false
    await nextTick()
    expect(wrapper.find('.vt-row-message').text()).toContain('No Data')
    wrapper.unmount()
  })

  it('puts the message in a sticky inner box, so a wide table cannot hide it', async () => {
    // The cell spans every column, so the message centred on the cell is
    // centred on the *table* — off screen on anything wider than its box.
    // jsdom applies no stylesheet, so what is assertable here is the element
    // `.vt-row-message-inner` in grid.css needs to exist to stick at all.
    const { wrapper, loading } = mountLoading({}, {}, [])
    loading.value = false
    await nextTick()
    expect(wrapper.find('.vt-row-message td > .vt-row-message-inner').text()).toContain('No Data')
    wrapper.unmount()
  })
})

describe('row-click selection', () => {
  /*
   * The gestures live on the row rather than on the checkbox, so every test
   * here clicks a `<tr>`. `row-click-select` is opt-in, which is what the last
   * test in this block pins.
   */
  function selectedRowIndexes(wrapper: ReturnType<typeof mountTable>): number[] {
    return wrapper
      .findAll('tbody tr')
      .flatMap((row, index) => (row.attributes('data-selected') ? [index] : []))
  }

  it('selects on a modified cell click even inside an interactive ancestor', async () => {
    // The row's own controls are left alone, but an ancestor's `closest` match
    // is not a control of this row: a table in a <summary> must still select.
    const ancestor = document.createElement('summary')
    document.body.appendChild(ancestor)
    const wrapper = mountTable({ selectable: true, rowClickSelect: true }, ancestor)

    await wrapper.findAll('tbody tr')[1]!.find('td.vt-td:not(.vt-td-selection)').trigger('click', { ctrlKey: true })
    await nextTick()

    expect(selectedRowIndexes(wrapper)).toEqual([1])
    wrapper.unmount()
    ancestor.remove()
  })

  it('extends a range on shift-click', async () => {
    const wrapper = mountTable({ selectable: true, rowClickSelect: true })
    const rows = wrapper.findAll('tbody tr')

    await rows[0]!.trigger('click', { ctrlKey: true })
    await rows[2]!.trigger('click', { shiftKey: true })
    await nextTick()

    expect(selectedRowIndexes(wrapper)).toEqual([0, 1, 2])
    wrapper.unmount()
  })

  it('toggles one row on ctrl-click without clearing the others', async () => {
    const wrapper = mountTable({ selectable: true, rowClickSelect: true })
    const rows = wrapper.findAll('tbody tr')

    await rows[0]!.trigger('click', { ctrlKey: true })
    await rows[2]!.trigger('click', { metaKey: true })
    await nextTick()
    expect(selectedRowIndexes(wrapper)).toEqual([0, 2])

    await rows[0]!.trigger('click', { ctrlKey: true })
    await nextTick()
    expect(selectedRowIndexes(wrapper)).toEqual([2])
    wrapper.unmount()
  })

  it('leaves the selection alone on an unmodified click', async () => {
    const wrapper = mountTable({ selectable: true, rowClickSelect: true })
    const rows = wrapper.findAll('tbody tr')

    await rows[0]!.trigger('click', { ctrlKey: true })
    await rows[2]!.trigger('click')
    await nextTick()

    expect(selectedRowIndexes(wrapper)).toEqual([0])
    wrapper.unmount()
  })

  it('does nothing without the prop', async () => {
    const wrapper = mountTable({ selectable: true })
    await wrapper.findAll('tbody tr')[0]!.trigger('click', { ctrlKey: true })
    await nextTick()

    expect(selectedRowIndexes(wrapper)).toEqual([])
    wrapper.unmount()
  })

  it('still reports every click through rowClick', async () => {
    const clicked: string[] = []
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(DataTable as never, {
            columns,
            source,
            state,
            selectable: true,
            rowClickSelect: true,
            onRowClick: (row: Person) => clicked.push(row.name),
          })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    await wrapper.findAll('tbody tr')[0]!.trigger('click')
    await wrapper.findAll('tbody tr')[1]!.trigger('click', { ctrlKey: true })
    expect(clicked).toEqual(['Ada Lovelace', 'Grace Hopper'])
    wrapper.unmount()
  })

  /*
   * The checkbox's own click bubbles to the `<tr>`. Unguarded, the row handler
   * would toggle a second time and land back where it started — a checkbox that
   * visibly does nothing.
   */
  it('lets the checkbox toggle once, not twice', async () => {
    const wrapper = mountTable({ selectable: true, rowClickSelect: true })
    await wrapper.findAll('tbody tr')[0]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()

    expect(selectedRowIndexes(wrapper)).toEqual([0])
    wrapper.unmount()
  })

  it('leaves a control inside a cell to itself', async () => {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(
            DataTable as never,
            { columns, source, state, selectable: true, rowClickSelect: true },
            { 'cell:name': () => h('button', { type: 'button' }, 'Open') },
          )
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    await wrapper.findAll('tbody tr')[0]!.find('button').trigger('click', { ctrlKey: true })
    await nextTick()

    expect(wrapper.findAll('tbody tr')[0]!.attributes('data-selected')).toBeUndefined()
    wrapper.unmount()
  })

  /*
   * Without this the browser extends a *text* range from the last caret
   * position, smearing a selection across the table on every range gesture.
   * A real event, because `defaultPrevented` is the only observable effect.
   */
  it('cancels the text selection a shift-click would start', () => {
    const wrapper = mountTable({ selectable: true, rowClickSelect: true })
    const row = wrapper.findAll('tbody tr')[0]!.element

    const shift = new MouseEvent('mousedown', { shiftKey: true, bubbles: true, cancelable: true })
    row.dispatchEvent(shift)
    expect(shift.defaultPrevented).toBe(true)

    // And only that case: a plain mousedown still focuses the cell it landed in.
    const plain = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    row.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(false)
    wrapper.unmount()
  })
})

describe('reading the selection from code', () => {
  it('emits the selected rows, resolved beyond the page', async () => {
    const emitted: Person[][] = []
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(DataTable as never, {
            columns,
            source,
            state,
            selectable: true,
            onSelectedRowsChange: (rows: Person[]) => emitted.push(rows),
          })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    await wrapper.find('thead input[type="checkbox"]').trigger('click')
    await nextTick()
    expect(emitted.at(-1)!.map((row) => row.name)).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
      'Alan Turing',
    ])

    // "All matching" names rows the page never held — that is what allRows buys.
    await wrapper.find('.vt-selectall-banner button').trigger('click')
    await nextTick()
    expect(emitted.at(-1)!).toHaveLength(7)
    wrapper.unmount()
  })

  it('round-trips a selection through v-model:selection-state', async () => {
    const selectionState = ref<SelectionState>({ mode: 'ids', ids: [2] })
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(DataTable as never, {
            columns,
            source,
            state,
            selectable: true,
            selectionState: selectionState.value,
            'onUpdate:selectionState': (next: SelectionState) => (selectionState.value = next),
          })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    // Seeded before the first render, so the row arrives already ticked.
    expect(wrapper.findAll('tbody tr')[1]!.attributes('data-selected')).toBe('true')

    await wrapper.findAll('tbody tr')[0]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()
    expect(selectionState.value).toEqual({ mode: 'ids', ids: [2, 1] })

    // And inbound: a write from outside reaches the table.
    selectionState.value = { mode: 'ids', ids: [3] }
    await nextTick()
    expect(wrapper.findAll('tbody tr')[2]!.attributes('data-selected')).toBe('true')
    expect(wrapper.findAll('tbody tr')[1]!.attributes('data-selected')).toBeUndefined()
    wrapper.unmount()
  })

  it('exposes the selection on a template ref', async () => {
    const table = ref<{
      selection?: { count: { value: number } }
      getSelectedRows: () => Person[]
    } | null>(null)
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(DataTable as never, { columns, source, state, selectable: true, ref: table })
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    expect(table.value!.getSelectedRows()).toEqual([])

    await wrapper.findAll('tbody tr')[1]!.find('input[type="checkbox"]').trigger('click')
    await nextTick()

    expect(table.value!.selection!.count.value).toBe(1)
    expect(table.value!.getSelectedRows().map((row) => row.name)).toEqual(['Grace Hopper'])
    wrapper.unmount()
  })
})

describe('footer alignment', () => {
  function mountFooter(props: Record<string, unknown>) {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, aggregatedPersonColumns, state.query, {
          debounceMs: 0,
        })
        return () =>
          h(
            DataTable as never,
            { columns: aggregatedPersonColumns, source, state, showFooter: true, ...props },
            { detail: ({ row }: { row: Person }) => h('p', `detail for ${row.name}`) },
          )
      },
    })
    return mount(Host, { attachTo: document.body })
  }

  // The footer must reserve exactly the leading cell the header and body do, so
  // every aggregate sits under its own column.
  function expectAligned(props: Record<string, unknown>, leading: number) {
    const wrapper = mountFooter(props)
    const headers = wrapper.findAll('thead tr:first-child th')
    const footers = wrapper.findAll('tfoot tr td')
    expect(footers.length).toBe(headers.length)
    const salary = aggregatedPersonColumns.find((column) => column.id === 'salary')!
    const headerIndex = headers.findIndex((th) => th.text().includes(String(salary.header)))
    const sum = people.slice(0, 3).reduce((total, person) => total + (person.salary ?? 0), 0)
    const footerIndex = footers.findIndex((td) => td.text().replace(/\D/g, '') === String(sum))
    expect(headerIndex).toBeGreaterThan(-1)
    expect(footerIndex).toBe(headerIndex)
    // The first column has no aggregate, so the label sits in its own cell.
    expect(footers[leading]!.text()).toBe('Total')
    wrapper.unmount()
  }

  it('reserves the leading cell for an expandable table', () => {
    expectAligned({ expandable: true }, 1)
  })

  it('reserves the leading cell for a selectable table', () => {
    expectAligned({ selectable: true }, 1)
  })

  it('reserves no leading cell when the detail toggle is hidden', () => {
    expectAligned({ expandable: true, showDetailToggle: false }, 0)
  })

  it('reserves no leading cell for a plain table', () => {
    expectAligned({}, 0)
  })
})

describe('DataTable detail rows', () => {
  function mountExpandable(props: Record<string, unknown> = {}) {
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(
            DataTable as never,
            { columns, source, state, expandable: true, ...props },
            {
              detail: ({ row }: { row: Person }) => h('p', `detail for ${row.name}`),
            },
          )
      },
    })
    return mount(Host, { attachTo: document.body })
  }

  const toggles = (wrapper: ReturnType<typeof mountExpandable>) =>
    wrapper.findAll('tbody .vt-detail-toggle')

  it('a double click on the toggle reports no rowDblclick', async () => {
    const onRowDblclick = vi.fn()
    const onRowClick = vi.fn()
    const wrapper = mountExpandable({ onRowDblclick, onRowClick })

    await toggles(wrapper)[0]!.trigger('dblclick')
    expect(onRowDblclick).not.toHaveBeenCalled()
    expect(onRowClick).not.toHaveBeenCalled()

    await wrapper.findAll('tbody tr.vt-tr')[0]!.trigger('dblclick')
    expect(onRowDblclick).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('puts rowClass on the data row and not on its panel', async () => {
    const wrapper = mountExpandable({ rowClass: 'is-hot' })

    await toggles(wrapper)[0]!.trigger('click')
    await nextTick()

    expect(wrapper.find('.vt-detail-row').exists()).toBe(true)
    expect(wrapper.find('.vt-detail-row').classes()).not.toContain('is-hot')
    expect(wrapper.findAll('tbody tr.vt-tr')[0]!.classes()).toContain('is-hot')
    wrapper.unmount()
  })

  it('opens a panel under the row and shuts it again', async () => {
    const wrapper = mountExpandable()
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)

    await toggles(wrapper)[1]!.trigger('click')
    await nextTick()

    const rows = wrapper.findAll('tbody tr')
    expect(rows).toHaveLength(4)
    // Directly under its own row, not appended at the end of the page.
    expect(rows[2]!.classes()).toContain('vt-detail-row')
    expect(rows[2]!.text()).toBe('detail for Grace Hopper')

    await toggles(wrapper)[1]!.trigger('click')
    await nextTick()
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
    expect(wrapper.find('.vt-detail-row').exists()).toBe(false)
    wrapper.unmount()
  })

  it('marks the open row and its toggle', async () => {
    const wrapper = mountExpandable()
    expect(wrapper.findAll('tbody tr')[0]!.attributes('data-expanded')).toBeUndefined()
    expect(toggles(wrapper)[0]!.attributes('aria-expanded')).toBe('false')
    expect(toggles(wrapper)[0]!.attributes('aria-label')).toBe('Show details')

    await toggles(wrapper)[0]!.trigger('click')
    await nextTick()

    expect(wrapper.findAll('tbody tr')[0]!.attributes('data-expanded')).toBe('true')
    expect(toggles(wrapper)[0]!.attributes('aria-expanded')).toBe('true')
    expect(toggles(wrapper)[0]!.attributes('aria-label')).toBe('Hide details')
    wrapper.unmount()
  })

  /*
   * A row one cell short of its `<colgroup>` drags every column after it out of
   * place, so the panel has to count the disclosure column too.
   */
  it('spans the whole row, the disclosure column included', async () => {
    const wrapper = mountExpandable()
    await toggles(wrapper)[0]!.trigger('click')
    await nextTick()

    const cells = wrapper.findAll('thead tr')[0]!.findAll('th').length
    expect(wrapper.find('.vt-detail-cell').attributes('colspan')).toBe(String(cells))
    wrapper.unmount()
  })

  it('shares the leading column with the selection checkbox', async () => {
    const wrapper = mountExpandable({ selectable: true })
    const leading = wrapper.findAll('tbody tr')[0]!.findAll('td')[0]!

    expect(leading.find('input[type="checkbox"]').exists()).toBe(true)
    expect(leading.find('.vt-detail-toggle').exists()).toBe(true)

    // Ticking the row must not also open it: the two controls share a cell, not
    // a gesture.
    await leading.find('input[type="checkbox"]').trigger('click')
    await nextTick()
    expect(wrapper.find('.vt-detail-row').exists()).toBe(false)
    wrapper.unmount()
  })

  it('renders no disclosure column when neither expandable nor handed one', () => {
    const wrapper = mountTable()
    expect(wrapper.find('.vt-detail-toggle').exists()).toBe(false)
    wrapper.unmount()
  })

  /*
   * Ids, not row objects: paging replaces the rendered rows, and a panel the
   * user opened has to still be open when the page comes back.
   */
  it('keeps a panel open across a page turn', async () => {
    const wrapper = mountExpandable()
    await toggles(wrapper)[0]!.trigger('click')
    await nextTick()
    expect(wrapper.find('.vt-detail-row').exists()).toBe(true)

    await wrapper.find('button[aria-label="Next page"]').trigger('click')
    await nextTick()
    expect(wrapper.find('.vt-detail-row').exists()).toBe(false)

    await wrapper.find('button[aria-label="Previous page"]').trigger('click')
    await nextTick()
    expect(wrapper.find('.vt-detail-row').text()).toBe('detail for Ada Lovelace')
    wrapper.unmount()
  })

  it('toggles the cursor row with Alt+Down and Alt+Up', async () => {
    const wrapper = mountExpandable({ cellCursor: true })
    const cell = wrapper.get('tbody tr[data-row-id="1"] td[data-column="name"]')
    await cell.trigger('click')
    await nextTick()

    await cell.trigger('keydown', { key: 'ArrowDown', altKey: true })
    await nextTick()
    expect(wrapper.find('.vt-detail-row').text()).toBe('detail for Ada Lovelace')

    // Idempotent by direction, so a held key does not flap the panel.
    await cell.trigger('keydown', { key: 'ArrowDown', altKey: true })
    await nextTick()
    expect(wrapper.findAll('.vt-detail-row')).toHaveLength(1)

    await cell.trigger('keydown', { key: 'ArrowUp', altKey: true })
    await nextTick()
    expect(wrapper.find('.vt-detail-row').exists()).toBe(false)
    wrapper.unmount()
  })

  it('takes an expansion composable from outside and exposes its own', async () => {
    const outside = useRowExpansion<Person>({ initial: [2] })
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(
            DataTable as never,
            { columns, source, state, expansion: outside },
            { detail: ({ row }: { row: Person }) => h('p', `detail for ${row.name}`) },
          )
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    // Seeded before the first render, so the panel arrives already open.
    expect(wrapper.find('.vt-detail-row').text()).toBe('detail for Grace Hopper')

    outside.collapseAll()
    await nextTick()
    expect(wrapper.find('.vt-detail-row').exists()).toBe(false)
    wrapper.unmount()
  })

  it('showDetailToggle off renders open panels with no toggle and no leading column', async () => {
    const outside = useRowExpansion<Person>({ initial: [1] })
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(
            DataTable as never,
            { columns, source, state, expansion: outside, showDetailToggle: false },
            { detail: ({ row }: { row: Person }) => h('p', `detail for ${row.name}`) },
          )
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    expect(wrapper.find('.vt-detail-toggle').exists()).toBe(false)
    expect(wrapper.find('td.vt-td-selection').exists()).toBe(false)
    expect(wrapper.find('th.vt-th-selection').exists()).toBe(false)
    expect(wrapper.get('tbody tr.vt-tr').attributes('data-expanded')).toBe('true')
    expect(wrapper.get('.vt-detail-row').text()).toBe('detail for Ada Lovelace')
    expect(wrapper.get('td.vt-detail-cell').attributes('colspan')).toBe(String(columns.length))

    outside.toggle(people[1]!)
    await nextTick()
    expect(wrapper.findAll('.vt-detail-row')).toHaveLength(2)
    wrapper.unmount()
  })

  it('showDetailToggle off keeps the checkbox column when selectable', () => {
    const wrapper = mountExpandable({ selectable: true, showDetailToggle: false })
    expect(wrapper.find('.vt-detail-toggle').exists()).toBe(false)
    expect(wrapper.get('tbody tr td').classes()).toContain('vt-td-selection')
    expect(wrapper.find('tbody tr td input[type="checkbox"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('showDetailToggle off ignores Alt+arrows', async () => {
    const wrapper = mountExpandable({ cellCursor: true, showDetailToggle: false })
    const cell = wrapper.get('tbody tr[data-row-id="1"] td[data-column="name"]')
    await cell.trigger('click')
    await nextTick()
    await cell.trigger('keydown', { key: 'ArrowDown', altKey: true })
    await nextTick()
    expect(wrapper.find('.vt-detail-row').exists()).toBe(false)
    wrapper.unmount()
  })

  it('showDetailToggle off is a no-op without an expansion', () => {
    const wrapper = mountExpandable({ expandable: false, showDetailToggle: false })
    expect(wrapper.find('.vt-detail-toggle').exists()).toBe(false)
    expect(wrapper.find('td.vt-td-selection').exists()).toBe(false)
    wrapper.unmount()
  })

  it('hands the detail slot its load state and a way to retry', async () => {
    let fail = true
    let settle!: () => void
    const expansion = useRowExpansion<Person, string>({
      loadDetail: () =>
        new Promise<string>((resolve, reject) => {
          settle = () => (fail ? reject(new Error('nope')) : resolve('two projects'))
        }),
    })
    const Host = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
        return () =>
          h(
            DataTable as never,
            { columns, source, state, expansion },
            {
              detail: ({
                detail,
                reload,
              }: {
                detail: { status: string }
                reload: () => void
              }) =>
                detail.status === 'error'
                  ? h('button', { class: 'retry', onClick: reload }, 'Retry')
                  : h('p', detail.status === 'ready' ? 'two projects' : 'loading…'),
            },
          )
      },
    })
    const wrapper = mount(Host, { attachTo: document.body })

    await wrapper.findAll('tbody .vt-detail-toggle')[0]!.trigger('click')
    await nextTick()
    expect(wrapper.find('.vt-detail-row').text()).toBe('loading…')

    settle()
    await nextTick()
    await nextTick()
    expect(wrapper.find('.retry').exists()).toBe(true)

    // The panel offers a way back rather than staying broken.
    fail = false
    await wrapper.find('.retry').trigger('click')
    settle()
    await nextTick()
    await nextTick()
    expect(wrapper.find('.vt-detail-row').text()).toBe('two projects')
    wrapper.unmount()
  })

  it('exposes the expansion on a template ref', async () => {
    const table = ref<{ expansion?: UseRowExpansion<Person> } | null>(null)
    const wrapper = mountExpandable({ ref: table })

    table.value!.expansion!.expandAll(people.slice(0, 2))
    await nextTick()
    expect(wrapper.findAll('.vt-detail-row')).toHaveLength(2)
    wrapper.unmount()
  })
})

/**
 * Props that change after mount. `setProps` only reaches the root, which here is the host, so the
 * host holds a `reactive` bag and spreads it into the table on every render.
 */
function mountLive(
  initial: Record<string, unknown>,
  slots: Record<string, (props: never) => unknown> = {},
  options: { state?: boolean } = {},
) {
  const live = reactive<Record<string, unknown>>({ ...initial })
  const table = ref<{
    columns: { setOrder: (order: string[]) => void; resetLayout: () => void }
    state: { setFilter: (id: string, filter: ReturnType<typeof valuesFilter>) => void }
  } | null>(null)
  const Host = defineComponent({
    setup() {
      const state = useTableState({ pageSize: 3 })
      const source = useLocalDataSource<Person>(people, columns, state.query, { debounceMs: 0 })
      return () =>
        h(DataTable as never, { columns, source, ...(options.state === false ? {} : { state }), ref: table, ...live }, slots)
    },
  })
  const wrapper = mount(Host, { attachTo: document.body })
  return { wrapper, live, table }
}

const queryOf = (extra: Record<string, unknown>) => ({
  sort: [],
  filters: {},
  groupBy: [],
  page: 1,
  pageSize: 3,
  globalSearch: '',
  ...extra,
})

describe('v-model pairs and live props', () => {
  it('rows follow a query set from outside, and a v-model round trip emits once per change', async () => {
    const updates: unknown[] = []
    const holder: { live?: Record<string, unknown> } = {}
    const { wrapper, live } = mountLive({
      query: queryOf({}),
      'onUpdate:query': (next: unknown) => {
        updates.push(next)
        if (holder.live) holder.live.query = next
      },
    })
    holder.live = live
    await nextTick()
    updates.length = 0

    live.query = queryOf({ filters: { department: valuesFilter(['Research']) } })
    await nextTick()
    await nextTick()
    expect(bodyText(wrapper)).toHaveLength(2)
    expect(bodyText(wrapper)[0]).toContain('Alan Turing')
    expect(updates).toHaveLength(1)

    live.query = queryOf({ filters: { department: valuesFilter(['Research']) }, page: 1, sort: [{ columnId: 'name', direction: 'desc' }] })
    await nextTick()
    await nextTick()
    expect(bodyText(wrapper)[0]).toContain('Katherine Johnson')
    expect(updates).toHaveLength(2)
    wrapper.unmount()
  })

  it('checks the rows named by selection, moves them, and yields to selectionState', async () => {
    const { wrapper, live } = mountLive({ selectable: true, selection: [2] })
    await nextTick()
    const checked = () =>
      wrapper.findAll('tbody tr').map((row) => (row.find('input[type="checkbox"]').element as HTMLInputElement).checked)
    expect(checked()).toEqual([false, true, false])

    live.selection = [3]
    await nextTick()
    expect(checked()).toEqual([false, false, true])
    wrapper.unmount()

    const bound = mountLive({
      selectable: true,
      selection: [2],
      selectionState: { mode: 'ids', ids: [1] } satisfies SelectionState,
    })
    await nextTick()
    expect(
      bound.wrapper.findAll('tbody tr').map((row) => (row.find('input[type="checkbox"]').element as HTMLInputElement).checked),
    ).toEqual([true, false, false])
    bound.live.selection = [3]
    await nextTick()
    expect(
      bound.wrapper.findAll('tbody tr').map((row) => (row.find('input[type="checkbox"]').element as HTMLInputElement).checked),
    ).toEqual([true, false, false])
    bound.wrapper.unmount()
  })

  it('reorders the columns from columnOrder, twice', async () => {
    const { wrapper, live } = mountLive({ columnOrder: ['salary', 'name', 'department', 'hiredAt', 'active'] })
    await nextTick()
    expect(headerIds(wrapper)).toEqual(['salary', 'name', 'department', 'hiredAt', 'active'])
    live.columnOrder = ['active', 'hiredAt', 'department', 'name', 'salary']
    await nextTick()
    expect(headerIds(wrapper)).toEqual(['active', 'hiredAt', 'department', 'name', 'salary'])
    wrapper.unmount()
  })

  it('keeps a virtual table over the whole dataset when a query carries a pageSize', async () => {
    const { wrapper, table } = mountLive({ virtual: true, query: queryOf({ pageSize: 2 }) })
    await nextTick()
    await nextTick()
    const state = (table.value as unknown as { state: { pageSize: { value: number } } }).state
    expect(state.pageSize.value).toBe(people.length)
    wrapper.unmount()
  })

  it('round-trips v-model:column-order without looping', async () => {
    const updates: string[][] = []
    const holder: { live?: Record<string, unknown> } = {}
    const { wrapper, live } = mountLive({
      columnOrder: ['salary', 'name', 'department', 'hiredAt', 'active'],
      'onUpdate:columnOrder': (next: string[]) => {
        updates.push(next)
        if (holder.live) holder.live.columnOrder = next
      },
    })
    holder.live = live
    await nextTick()
    updates.length = 0
    live.columnOrder = ['active', 'hiredAt', 'department', 'name', 'salary']
    await nextTick()
    await nextTick()
    expect(headerIds(wrapper)).toEqual(['active', 'hiredAt', 'department', 'name', 'salary'])
    expect(updates.length).toBeLessThanOrEqual(1)
    wrapper.unmount()
  })

  it('round-trips v-model:selection without looping', async () => {
    const updates: unknown[] = []
    const holder: { live?: Record<string, unknown> } = {}
    const { wrapper, live } = mountLive({
      selectable: true,
      selection: [2],
      'onUpdate:selection': (next: unknown) => {
        updates.push(next)
        if (holder.live) holder.live.selection = next
      },
    })
    holder.live = live
    await nextTick()
    updates.length = 0
    live.selection = [3]
    await nextTick()
    await nextTick()
    expect(updates.length).toBeLessThanOrEqual(1)
    wrapper.unmount()
  })

  it('declares a prop for every update: event, on both components', () => {
    for (const component of [DataTable, TableRoot]) {
      const options = component as unknown as { emits: string[] | Record<string, unknown>; props: Record<string, unknown> }
      const emits = Array.isArray(options.emits) ? options.emits : Object.keys(options.emits)
      const updates = emits.filter((name) => name.startsWith('update:'))
      expect(updates.length).toBeGreaterThan(0)
      for (const name of updates) {
        const prop = name.slice('update:'.length)
        expect(Object.keys(options.props), name).toContain(prop)
      }
      expect(emits).toContain('selectedRowsChange')
      expect(emits).not.toContain('update:selectedRows')
    }
  })

  it('emits selectedRowsChange only when someone listens', async () => {
    const quiet = mountLive({ selectable: true })
    await quiet.wrapper.find('thead input[type="checkbox"]').trigger('click')
    await nextTick()
    expect((quiet.wrapper.findComponent(TableRoot as never) as unknown as VueWrapper).emitted('selectedRowsChange')).toBeUndefined()
    quiet.wrapper.unmount()

    const rows: Person[][] = []
    const loud = mountLive({ selectable: true, onSelectedRowsChange: (next: Person[]) => rows.push(next) })
    await loud.wrapper.find('thead input[type="checkbox"]').trigger('click')
    await nextTick()
    expect(rows.at(-1)).toHaveLength(3)
    expect((loud.wrapper.findComponent(TableRoot as never) as unknown as VueWrapper).emitted('selectedRowsChange')).toBeDefined()
    loud.wrapper.unmount()
  })

  it('exposes the root handles on a template ref, and the docs list exactly those', async () => {
    const { wrapper, table } = mountLive({})
    await nextTick()
    const vm = table.value!
    vm.columns.setOrder(['salary', 'name', 'department', 'hiredAt', 'active'])
    await nextTick()
    expect(headerIds(wrapper)[0]).toBe('salary')
    vm.columns.resetLayout()
    await nextTick()
    expect(headerIds(wrapper)).toEqual(['name', 'department', 'salary', 'hiredAt', 'active'])

    vm.state.setFilter('department', valuesFilter(['Research']))
    await nextTick()
    await nextTick()
    expect(bodyText(wrapper)).toHaveLength(2)

    const doc = readFileSync(resolve(import.meta.dirname, '../docs/getting-started.md'), 'utf8')
    const section = doc.split('## What a template ref exposes')[1]!.split(/\n## /)[0]!
    const documented = [...section.matchAll(/^\| `(\w+)(?:\(\))?` \|/gm)].map((match) => match[1])
    const tableVm = (wrapper.findComponent(DataTable as never) as unknown as VueWrapper).vm
    expect(Object.keys(tableVm.$.exposed!)).toEqual(documented)
    wrapper.unmount()
  })

  it('renders #header:salary inside the salary header, with sort and filter intact', async () => {
    const { wrapper } = mountLive({}, {
      'header:salary': ((props: { label: string }) => h('em', { class: 'custom' }, `Pay ${props.label}`)) as never,
    })
    const th = wrapper.get('th[data-column="salary"]')
    expect(th.find('em.custom').text()).toBe('Pay Salary')
    await th.get('.vt-sort').trigger('click')
    await nextTick()
    await nextTick()
    expect(bodyText(wrapper)[0]).toContain('Item 10')
    expect(th.find('.vt-filter-trigger').exists()).toBe(true)
    expect(document.querySelector('.vt-filter-panel')).toBeNull()
    await th.get('.vt-filter-trigger').trigger('click')
    await nextTick()
    expect(document.querySelector('.vt-filter-panel')).not.toBeNull()
    // Another column keeps the stock label.
    expect(wrapper.get('th[data-column="name"] .vt-sort').text()).toContain('Name')
    wrapper.unmount()
  })

  it('applies a pageSize change on a mounted table', async () => {
    const { wrapper, live } = mountLive({ pageSize: 3 })
    expect(wrapper.findAll('tbody tr')).toHaveLength(3)
    live.pageSize = 2
    await nextTick()
    await nextTick()
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    wrapper.unmount()
  })

  it('reads isRowSelectable on every call', async () => {
    const { wrapper, live } = mountLive({ selectable: true, isRowSelectable: () => true })
    const disabled = () =>
      wrapper.findAll('tbody tr').map((row) => (row.find('input[type="checkbox"]').element as HTMLInputElement).disabled)
    expect(disabled()).toEqual([false, false, false])
    live.isRowSelectable = (row: Person) => row.active
    await nextTick()
    await nextTick()
    expect(disabled()).toEqual([false, false, true])
    wrapper.unmount()
  })

  it('hands the row index to #cell:name', () => {
    const { wrapper } = mountLive({}, {
      'cell:name': ((props: { index: number }) => h('b', { class: 'ix' }, String(props.index))) as never,
    })
    expect(wrapper.findAll('.ix').map((node) => node.text())).toEqual(['0', '1', '2'])
    wrapper.unmount()
  })
})
