import { describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import ConditionFilter from '../src/components/primitives/ConditionFilter.vue'
import ColumnFilterPopover from '../src/components/primitives/ColumnFilterPopover.vue'
import ActiveFilters from '../src/components/primitives/ActiveFilters.vue'
import { provideTableContext, provideTableLabels, type TableContext } from '../src/core/context'
import { ru } from '../src/locales/ru'
import { DEFAULT_LABELS } from '../src/core/labels'
import type { ColumnFilter, ConditionsFilter } from '../src/core/types'

function mountNumber() {
  return mount(ConditionFilter, { props: { type: 'number', modelValue: undefined } })
}
const apply = (w: ReturnType<typeof mountNumber>) => w.find('.vt-btn-primary').trigger('click')
function lastEmit(w: ReturnType<typeof mountNumber>): ConditionsFilter | undefined {
  const events = w.emitted('update:modelValue')
  return events?.[events.length - 1]?.[0] as ConditionsFilter | undefined
}

describe('ConditionFilter Apply', () => {
  it('drops the old second bound when the operator leaves between', async () => {
    const w = mountNumber()
    await w.find('.vt-condition-operator').setValue('between')
    const inputs = w.findAll('.vt-condition-value')
    await inputs[0]!.setValue('1')
    await inputs[1]!.setValue('5')
    await apply(w)
    expect(lastEmit(w)!.rules[0]).toMatchObject({ operator: 'between', value: 1, value2: 5 })

    await w.find('.vt-condition-operator').setValue('gt')
    await w.find('.vt-condition-value').setValue('3')
    await apply(w)
    const rule = lastEmit(w)!.rules[0]!
    expect(rule.operator).toBe('gt')
    expect('value2' in rule).toBe(false)
  })

  it('refuses a between with one bound and marks the blank input', async () => {
    const w = mountNumber()
    await w.find('.vt-condition-operator').setValue('between')
    const inputs = w.findAll('.vt-condition-value')
    await inputs[0]!.setValue('1')
    await apply(w)
    expect(w.emitted('update:modelValue')).toBeUndefined()
    const second = w.findAll('.vt-condition-value')[1]!
    expect(second.attributes('aria-invalid')).toBe('true')
    expect(w.findAll('.vt-condition-value')[0]!.attributes('aria-invalid')).toBeUndefined()

    await second.setValue('5')
    await apply(w)
    expect(lastEmit(w)!.rules[0]).toMatchObject({ value: 1, value2: 5 })
    expect(w.findAll('.vt-condition-value')[1]!.attributes('aria-invalid')).toBeUndefined()
  })
})

describe('ConditionFilter refused Apply focus', () => {
  it('moves focus to the first input it marked invalid', async () => {
    const w = mount(ConditionFilter, {
      props: { type: 'number', modelValue: undefined },
      attachTo: document.body,
    })
    await w.find('.vt-condition-operator').setValue('between')
    await w.findAll('.vt-condition-value')[0]!.setValue('1')
    await apply(w)
    await nextTick()
    expect(document.activeElement).toBe(w.findAll('.vt-condition-value')[1]!.element)
    w.unmount()
  })
})

describe('ColumnFilterPopover with a one-bound between', () => {
  it('stays open and sets no filter', async () => {
    const setFilter = vi.fn()
    const stub = {
      source: { facets: async () => [] },
      state: { filterFor: () => undefined, setFilter },
    } as unknown as TableContext<never>
    const Host = defineComponent({
      setup() {
        provideTableContext(stub)
        return () => h(ColumnFilterPopover, { columnId: 'n', type: 'number', teleport: false })
      },
    })
    const w = mount(Host)
    await w.find('.vt-filter-trigger').trigger('click')
    await w.findAll('.vt-filter-tab')[1]!.trigger('click')
    await w.find('.vt-condition-operator').setValue('between')
    await w.find('.vt-condition-value').setValue('1')
    await w.find('.vt-btn-primary').trigger('click')
    expect(w.find('.vt-filter-panel').exists()).toBe(true)
    expect(setFilter).not.toHaveBeenCalled()
  })
})

function chips(filter: ColumnFilter, options: { locale?: boolean; type?: string } = {}) {
  const stub = {
    state: {
      activeFilterIds: ref(['c']),
      filters: ref({ c: filter }),
      clearFilter: vi.fn(),
      clearAllFilters: vi.fn(),
    },
    columns: { all: ref([{ id: 'c', header: 'Col', type: options.type ?? 'number' }]) },
  } as unknown as TableContext<never>
  const Host = defineComponent({
    setup() {
      provideTableContext(stub)
      if (options.locale) provideTableLabels(computed(() => ru))
      return () => h(ActiveFilters)
    },
  })
  return mount(Host).find('.vt-chip-summary').text()
}

describe('ActiveFilters summary', () => {
  it('prints a second bound only for a binary operator', () => {
    const filter: ColumnFilter = {
      kind: 'conditions',
      op: 'and',
      rules: [{ operator: 'gt', value: 3, value2: 5 }],
    }
    expect(chips(filter)).toBe('is greater than 3')
  })

  it('joins rules with the localised conjunction', () => {
    const filter: ColumnFilter = {
      kind: 'conditions',
      op: 'or',
      rules: [
        { operator: 'contains', value: 'a' },
        { operator: 'contains', value: 'b' },
      ],
    }
    expect(chips(filter, { locale: true, type: 'text' })).toContain(` ${ru.conjunctionOr} `)
  })

  it('mentions blanks beside one or two values', () => {
    const filter: ColumnFilter = { kind: 'values', include: ['A'], includeBlanks: true }
    expect(chips(filter, { type: 'text' })).toBe(`A, ${DEFAULT_LABELS.blanksFacet}`)
  })

  it('leaves an incomplete rule out', () => {
    const filter: ColumnFilter = {
      kind: 'conditions',
      op: 'and',
      rules: [
        { operator: 'eq', value: 3 },
        { operator: 'eq', value: '' },
      ],
    }
    expect(chips(filter)).toBe('equals 3')
  })
})
