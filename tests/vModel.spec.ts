import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import AsyncSelect from '../src/components/primitives/AsyncSelect.vue'
import CellEditor from '../src/components/primitives/CellEditor.vue'
import ConditionFilter from '../src/components/primitives/ConditionFilter.vue'
import SelectionCheckbox from '../src/components/primitives/SelectionCheckbox.vue'
import StaticSelect from '../src/components/primitives/StaticSelect.vue'
import ValueListFilter from '../src/components/primitives/ValueListFilter.vue'
import { useAsyncOptions } from '../src/core/useAsyncOptions'
import type { ConditionsFilter, ValuesFilter } from '../src/core/types'

/*
 * One convention for every primitive that holds a value: `modelValue` in,
 * `update:modelValue` out, so `v-model` works on all of them. Each case mounts
 * the way `v-model` compiles (the prop plus an update listener that writes it
 * back), makes one gesture, and checks the prop moved and the DOM shows it.
 */

enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.innerHTML = ''
})

/** What `v-model` on a component compiles to, as test-utils props. */
function bound<T extends object>(initial: unknown, rest: T = {} as T) {
  const holder: { wrapper?: VueWrapper } = {}
  const props = {
    ...rest,
    modelValue: initial,
    'onUpdate:modelValue': (next: unknown) => holder.wrapper!.setProps({ modelValue: next }),
  }
  return { holder, props }
}

const panel = () => document.querySelector('.vt-select-panel')
const pick = (label: string) =>
  ([...document.querySelectorAll('.vt-select-option')] as HTMLElement[])
    .find((node) => node.textContent?.trim() === label)!
    .click()

describe('v-model on every value primitive', () => {
  it('SelectionCheckbox', async () => {
    const { holder, props } = bound(false)
    const wrapper = (holder.wrapper = mount(SelectionCheckbox, { props: props as never, attachTo: document.body }))
    await wrapper.find('input').trigger('click')
    expect(wrapper.props('modelValue')).toBe(true)
    expect((wrapper.find('input').element as HTMLInputElement).checked).toBe(true)
  })

  it('StaticSelect', async () => {
    const { holder, props } = bound(undefined, { options: ['Design', 'Research'], teleport: false })
    const wrapper = (holder.wrapper = mount(StaticSelect, { props: props as never, attachTo: document.body }))
    await wrapper.find('.vt-select-trigger').trigger('click')
    await vi.waitFor(() => expect(panel()).not.toBeNull())
    pick('Research')
    await nextTick()
    expect(wrapper.props('modelValue')).toBe('Research')
    expect(wrapper.find('.vt-select-trigger').text()).toContain('Research')
  })

  it('AsyncSelect', async () => {
    const scope = effectScope()
    const source = scope.run(() =>
      useAsyncOptions(async () => ({ options: [{ value: 0, label: 'Anna' }], total: 1 }), { debounceMs: 5 }),
    )!
    const { holder, props } = bound(undefined, { source })
    const wrapper = (holder.wrapper = mount(AsyncSelect, { props: props as never, attachTo: document.body }))
    await wrapper.find('.vt-select-trigger').trigger('click')
    await vi.waitFor(() => expect(panel()).not.toBeNull())
    await vi.waitFor(() => expect(document.querySelectorAll('.vt-select-option').length).toBeGreaterThan(1))
    pick('Anna')
    await nextTick()
    expect(wrapper.props('modelValue')).toBe(0)
    expect(wrapper.find('.vt-select-trigger').text()).toContain('Anna')
    wrapper.unmount()
    scope.stop()
  })

  it('CellEditor', async () => {
    const column = { id: 'name', header: 'Name', type: 'text' as const }
    const { holder, props } = bound(null, { column })
    const wrapper = (holder.wrapper = mount(CellEditor, { props: props as never, attachTo: document.body }))
    await wrapper.find('input').setValue('Ada')
    expect(wrapper.props('modelValue')).toBe('Ada')
    expect((wrapper.find('input').element as HTMLInputElement).value).toBe('Ada')
  })

  it('ConditionFilter', async () => {
    const { holder, props } = bound(undefined, { type: 'number' })
    const wrapper = (holder.wrapper = mount(ConditionFilter, { props: props as never, attachTo: document.body }))
    await wrapper.find('.vt-condition-value').setValue('5')
    await wrapper.find('.vt-btn-primary').trigger('click')
    expect((wrapper.props('modelValue') as ConditionsFilter).rules[0]).toMatchObject({ value: 5 })
    expect((wrapper.find('.vt-condition-value').element as HTMLInputElement).value).toBe('5')
  })

  it('ValueListFilter', async () => {
    const facets = [
      { value: 'A', count: 1 },
      { value: 'B', count: 1 },
    ]
    const { holder, props } = bound(undefined, { facets })
    const wrapper = (holder.wrapper = mount(ValueListFilter, { props: props as never, attachTo: document.body }))
    const first = wrapper.find('.vt-valuelist-row:not(.vt-valuelist-all) input')
    await first.trigger('click')
    await wrapper.find('.vt-btn-primary').trigger('click')
    expect((wrapper.props('modelValue') as ValuesFilter).include).toEqual(['B'])
    expect((first.element as HTMLInputElement).checked).toBe(false)
  })
})
