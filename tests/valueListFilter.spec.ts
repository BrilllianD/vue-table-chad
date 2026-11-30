import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import ValueListFilter from '../src/components/primitives/ValueListFilter.vue'
import ColumnFilterPopover from '../src/components/primitives/ColumnFilterPopover.vue'
import { provideTableContext, type TableContext } from '../src/core/context'
import type { FacetValue, FilterValue, ValuesFilter } from '../src/core/types'

function mountList(props: {
  facets: FacetValue[]
  modelValue?: ValuesFilter
  loading?: boolean
  format?: (value: FilterValue) => string
}) {
  return mount(ValueListFilter, { props: { modelValue: undefined, ...props } })
}

function emitted(wrapper: ReturnType<typeof mountList>): ValuesFilter | undefined {
  const events = wrapper.emitted('update:modelValue')
  expect(events).toBeTruthy()
  return events![events!.length - 1]![0] as ValuesFilter | undefined
}

const apply = (w: ReturnType<typeof mountList>) => w.find('.vt-btn-primary').trigger('click')

describe('ValueListFilter Apply', () => {
  const incoming: ValuesFilter = { kind: 'values', include: ['A', 'B'], includeBlanks: false }

  it('keeps values the list does not show', async () => {
    const w = mountList({ facets: [{ value: 'A', count: 1 }], modelValue: incoming })
    await apply(w)
    expect(emitted(w)).toEqual({ kind: 'values', include: ['A', 'B'], includeBlanks: false })
  })

  it('unticking a listed value keeps the unseen ones', async () => {
    const w = mountList({ facets: [{ value: 'A', count: 1 }], modelValue: incoming })
    await w.find('.vt-valuelist-row:not(.vt-valuelist-all) input').trigger('click')
    await apply(w)
    expect(emitted(w)?.include).toEqual(['B'])
  })

  it('keeps the incoming include when the facet list is empty', async () => {
    const w = mountList({ facets: [], modelValue: incoming })
    await apply(w)
    expect(emitted(w)?.include).toEqual(['A', 'B'])
  })

  it('is disabled while loading', () => {
    const w = mountList({ facets: [], loading: true })
    expect(w.find('.vt-btn-primary').attributes('disabled')).toBeDefined()
  })

  it('under a search applies only the checked matches', async () => {
    const w = mountList({
      facets: [
        { value: 'Alpha', count: 1 },
        { value: 'Alpine', count: 1 },
        { value: 'Beta', count: 1 },
      ],
    })
    await w.find('input[type="search"]').setValue('alp')
    await w.find('.vt-valuelist-all input').trigger('click')
    const rows = w.findAll('.vt-valuelist-row:not(.vt-valuelist-all)')
    expect(rows).toHaveLength(2)
    await rows[0]!.find('input').trigger('click')
    await apply(w)
    expect(emitted(w)).toEqual({ kind: 'values', include: ['Alpha'], includeBlanks: false })
  })

  it('finds an accented value by its plain spelling', async () => {
    const w = mountList({
      facets: [
        { value: 'Zoë', count: 1 },
        { value: 'Zara', count: 1 },
      ],
    })
    await w.find('input[type="search"]').setValue('zoe')
    const rows = w.findAll('.vt-valuelist-row:not(.vt-valuelist-all)')
    expect(rows.map((row) => row.text())).toEqual([expect.stringContaining('Zoë')])
  })

  it('under a search drops hidden included values and keeps only the checked matches', async () => {
    const w = mountList({
      facets: [
        { value: 'Alpha', count: 1 },
        { value: 'Alpine', count: 1 },
        { value: 'Beta', count: 1 },
      ],
      modelValue: { kind: 'values', include: ['Beta'], includeBlanks: false },
    })
    await w.find('.vt-valuelist-search').setValue('alp')
    const rows = w.findAll('.vt-valuelist-row:not(.vt-valuelist-all)')
    expect(rows).toHaveLength(2)
    await rows[1]!.find('input').trigger('click')
    await apply(w)
    expect(emitted(w)).toEqual({ kind: 'values', include: ['Alpine'], includeBlanks: false })
  })

  it('disables Apply and emits nothing when a search matches nothing', async () => {
    const w = mountList({ facets: [{ value: 'A', count: 1 }] })
    await w.find('input[type="search"]').setValue('zzz')
    expect(w.find('.vt-btn-primary').attributes('disabled')).toBeDefined()
    await apply(w)
    ;(w.vm as unknown as { apply(): void }).apply()
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('disables Apply and emits nothing for a search over an empty facet list', async () => {
    const w = mountList({ facets: [], modelValue: incoming })
    await w.find('input[type="search"]').setValue('a')
    expect(w.find('.vt-btn-primary').attributes('disabled')).toBeDefined()
    ;(w.vm as unknown as { apply(): void }).apply()
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('enables Apply under a search once a match is checked', async () => {
    const w = mountList({ facets: [{ value: 'Alpha', count: 1 }] })
    await w.find('input[type="search"]').setValue('alp')
    await w.find('.vt-valuelist-all input').trigger('click')
    expect(w.find('.vt-btn-primary').attributes('disabled')).toBeDefined()
    await w.find('.vt-valuelist-all input').trigger('click')
    expect(w.find('.vt-btn-primary').attributes('disabled')).toBeUndefined()
  })

  it('exposed apply() is a no-op while loading', () => {
    const w = mountList({ facets: [], loading: true, modelValue: incoming })
    ;(w.vm as unknown as { apply(): void }).apply()
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('shows the blanks row, not the empty message, when searching the blanks label', async () => {
    const w = mountList({
      facets: [
        { value: 'A', count: 1 },
        { value: null, count: 2 },
      ],
    })
    await w.find('input[type="search"]').setValue('blank')
    expect(w.find('.vt-valuelist-blank').exists()).toBe(true)
    expect(w.text()).not.toContain('No matching')
  })
})

describe('ColumnFilterPopover facet ordering', () => {
  it('ends on the newest answer when responses arrive in reverse', async () => {
    const resolvers: Array<(v: FacetValue[]) => void> = []
    const stub = {
      source: {
        facets: () => new Promise<FacetValue[]>((r) => resolvers.push(r)),
      },
      columns: { all: ref([]) },
      state: { filterFor: () => undefined, setFilter: vi.fn() },
    } as unknown as TableContext<never>
    const Host = defineComponent({
      setup() {
        provideTableContext(stub)
        return () => h(ColumnFilterPopover, { columnId: 'name', teleport: false })
      },
    })
    const w = mount(Host)
    const trigger = w.find('.vt-filter-trigger')
    await trigger.trigger('click')
    await trigger.trigger('click')
    await trigger.trigger('click')
    expect(resolvers).toHaveLength(2)

    resolvers[1]!([{ value: 'Second', count: 1 }])
    await flushPromises()
    resolvers[0]!([{ value: 'First', count: 1 }])
    await flushPromises()
    expect(w.text()).toContain('Second')
    expect(w.text()).not.toContain('First')
    expect(w.text()).not.toContain('Loading')
  })

  it('keeps loading text until the newest request resolves', async () => {
    const resolvers: Array<(v: FacetValue[]) => void> = []
    const stub = {
      source: { facets: () => new Promise<FacetValue[]>((r) => resolvers.push(r)) },
      columns: { all: ref([]) },
      state: { filterFor: () => undefined, setFilter: vi.fn() },
    } as unknown as TableContext<never>
    const Host = defineComponent({
      setup() {
        provideTableContext(stub)
        return () => h(ColumnFilterPopover, { columnId: 'name', teleport: false })
      },
    })
    const w = mount(Host)
    const trigger = w.find('.vt-filter-trigger')
    await trigger.trigger('click')
    await trigger.trigger('click')
    await trigger.trigger('click')
    resolvers[0]!([{ value: 'First', count: 1 }])
    await flushPromises()
    expect(w.text()).toContain('Loading')
    resolvers[1]!([])
    await flushPromises()
    expect(w.text()).not.toContain('Loading')
  })
})

describe('ValueListFilter window', () => {
  // Well above ceil(210 / 28) + 2 * OVERSCAN_ROWS (about 16): the bound is "a window", not a count.
  const WINDOW_BOUND = 30
  const FACETS = 10_000
  const many: FacetValue[] = Array.from({ length: FACETS }, (_, i) => ({ value: `v${i}`, count: 1 }))
  const rowsOf = (w: ReturnType<typeof mountList>) =>
    w.findAll('.vt-valuelist-items .vt-valuelist-row')

  it('renders a fixed window of 10 000 facets and formats each at most once', () => {
    const format = vi.fn((v: FilterValue) => String(v))
    const w = mountList({ facets: many, format })
    expect(rowsOf(w).length).toBeLessThanOrEqual(WINDOW_BOUND)
    expect(rowsOf(w).length).toBeGreaterThan(0)
    expect(format.mock.calls.length).toBeLessThanOrEqual(FACETS)
  })

  it('scrolling moves the window', async () => {
    const format = vi.fn((v: FilterValue) => String(v))
    const w = mountList({ facets: many, format })
    const box = w.find('.vt-valuelist-items')
    const formatted = format.mock.calls.length
    expect(rowsOf(w)[0]!.find('.vt-valuelist-label').text()).toBe('v0')
    ;(box.element as HTMLElement).scrollTop = 28 * 5000
    await box.trigger('scroll')
    expect(rowsOf(w).length).toBeLessThanOrEqual(WINDOW_BOUND)
    expect(rowsOf(w)[0]!.find('.vt-valuelist-label').text()).not.toBe('v0')
    // Each facet's text is derived once per facet list: moving the window formats nothing again.
    expect(format.mock.calls.length).toBe(formatted)
  })

  it('a search matching 11 of 10 000 facets renders those 11', async () => {
    const w = mountList({ facets: many })
    await w.find('.vt-valuelist-search').setValue('v999')
    // v999 and v9990..v9999
    expect(rowsOf(w).length).toBe(11)
  })

  it('folds each facet once per facet list, not once per keystroke', async () => {
    const w = mountList({ facets: many })
    const input = w.find('.vt-valuelist-search')
    const normalize = vi.spyOn(String.prototype, 'normalize')
    try {
      await input.setValue('v99')
      const first = normalize.mock.calls.length
      normalize.mockClear()
      await input.setValue('v999')
      // Only the needle: the facets were folded on the first term.
      expect(first).toBeGreaterThanOrEqual(FACETS)
      expect(normalize.mock.calls.length).toBeLessThan(10)
      expect(rowsOf(w).length).toBe(11)
    } finally {
      normalize.mockRestore()
    }
  })

  it('a search matching three facets renders those three', async () => {
    const few = mountList({ facets: [{ value: 'a1', count: 1 }, { value: 'a2', count: 1 }, { value: 'a3', count: 1 }, { value: 'b', count: 1 }] })
    await few.find('.vt-valuelist-search').setValue('a')
    expect(rowsOf(few).length).toBe(3)
  })
})

describe('ValueListFilter standalone and draft', () => {
  const facets: FacetValue[] = [
    { value: 'Alpha', count: 1 },
    { value: 'Alpine', count: 1 },
    { value: 'Beta', count: 1 },
    { value: null, count: 2 },
  ]
  const valueRows = (w: ReturnType<typeof mountList>) =>
    w.findAll('.vt-valuelist-items .vt-valuelist-row:not(.vt-valuelist-blank)')

  it('renders standalone, with no table context above it', async () => {
    const w = mountList({ facets })
    expect(w.findAll('.vt-valuelist-row:not(.vt-valuelist-all)')).toHaveLength(4)
    await valueRows(w)[2]!.find('input').trigger('click')
    await apply(w)
    expect(emitted(w)).toEqual({ kind: 'values', include: ['Alpha', 'Alpine'], includeBlanks: true })
  })

  it('Select All under a search toggles only the matching rows', async () => {
    const w = mountList({ facets })
    await w.find('.vt-valuelist-search').setValue('alp')
    await w.find('.vt-valuelist-all input').trigger('click')
    await w.find('.vt-valuelist-search').setValue('')
    const boxes = valueRows(w).map((row) => (row.find('input').element as HTMLInputElement).checked)
    // Alpha and Alpine were unchecked; Beta, which the search hid, was left alone.
    expect(boxes).toEqual([false, false, true])
  })

  it('unticking the blanks row applies includeBlanks: false', async () => {
    const w = mountList({ facets })
    await w.find('.vt-valuelist-blank input').trigger('click')
    await apply(w)
    expect(emitted(w)).toEqual({
      kind: 'values',
      include: ['Alpha', 'Alpine', 'Beta'],
      includeBlanks: false,
    })
  })

  it('Apply with nothing changed and no incoming filter emits no filter', async () => {
    const w = mountList({ facets })
    await apply(w)
    expect(w.emitted('update:modelValue')).toEqual([[undefined]])
  })
})
