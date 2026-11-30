import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import StaticSelect from '../src/components/primitives/StaticSelect.vue'

/**
 * The dropdown over a fixed list.
 *
 * It is `AsyncSelect` underneath, so what is pinned here is only what the two
 * do differently — no search box, a typeahead in its place, and a list that is
 * complete the moment the panel opens. The panel is teleported to `<body>`,
 * so the queries go through `document`.
 */

const DEPARTMENTS = ['Engineering', 'Research', 'Support']

function select(props: Record<string, unknown> = {}) {
  return mount(StaticSelect, {
    props: { options: DEPARTMENTS, autofocus: false, ...props },
    attachTo: document.body,
  })
}

const panel = () => document.querySelector('.vt-select-panel')
const optionsOf = () =>
  [...document.querySelectorAll('.vt-select-option')].map((node) => node.textContent?.trim())
const activeOption = () =>
  document.querySelector('.vt-select-option[data-active]')?.textContent?.trim()

async function open(wrapper: ReturnType<typeof select>): Promise<void> {
  await wrapper.find('.vt-select-trigger').trigger('click')
  await vi.waitFor(() => expect(panel()).not.toBeNull())
  await nextTick()
}

describe('StaticSelect', () => {
  it('renders standalone, with no table context above it', () => {
    const wrapper = select({ label: 'Department' })
    expect(wrapper.find('.vt-select-trigger').attributes('role')).toBe('combobox')
    expect(wrapper.find('.vt-select-trigger').attributes('aria-label')).toBe('Department')
    wrapper.unmount()
  })

  it('offers the whole list at once, plus a way back to blank', async () => {
    const wrapper = select()
    await open(wrapper)
    // Complete on the first open: nothing here arrives in portions, so there
    // is no "Load more" and no status row under the list.
    expect(optionsOf()).toEqual(['', ...DEPARTMENTS])
    expect(document.querySelector('.vt-select-more')).toBeNull()
    expect(document.querySelector('.vt-select-status')).toBeNull()
    wrapper.unmount()
  })

  it('drops the blank choice when it is required', async () => {
    const wrapper = select({ required: true })
    await open(wrapper)
    expect(optionsOf()).toEqual(DEPARTMENTS)
    wrapper.unmount()
  })

  it('offers no search box — the characters belong to the typeahead', async () => {
    const wrapper = select()
    await open(wrapper)
    expect(document.querySelector('.vt-select-search')).toBeNull()
    wrapper.unmount()
  })

  describe('typeahead', () => {
    // Only `Date` is faked, after the panel is open: `vi.waitFor` in `open`
    // polls on real timers, and the 700 ms window reads `Date.now()` alone.
    // The fake starts at the real time rather than a fixed date, and only ever
    // moves forward: Vue drops a listener's event whose `Date.now()` stamp is
    // older than the moment the listener was attached. The one-millisecond
    // step keeps every later stamp strictly after a listener attached in the
    // same millisecond, which Vue would drop as a tie.
    function fakeClock(): void {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(Date.now() + 1)
    }

    afterEach(() => {
      vi.useRealTimers()
    })

    it('walks the list by typing, accumulating while the characters keep coming', async () => {
      const wrapper = select({ options: ['Sales', 'Support', 'Research'] })
      await open(wrapper)
      fakeClock()

      await wrapper.find('.vt-select-trigger').trigger('keydown', { key: 's' })
      expect(activeOption()).toBe('Sales')
      // The second character extends the prefix rather than restarting it, which
      // is the only way to reach the second of two options sharing a letter.
      await wrapper.find('.vt-select-trigger').trigger('keydown', { key: 'u' })
      expect(activeOption()).toBe('Support')
      wrapper.unmount()
    })

    it('starts a new word after a pause', async () => {
      const wrapper = select({ options: ['Sales', 'Support', 'Research'] })
      await open(wrapper)
      fakeClock()

      await wrapper.find('.vt-select-trigger').trigger('keydown', { key: 's' })
      expect(activeOption()).toBe('Sales')
      // Past the 700 ms window, `r` is a word of its own. Accumulated it would
      // be `sr`, which matches nothing and would leave `Sales` active.
      vi.setSystemTime(Date.now() + 800)
      await wrapper.find('.vt-select-trigger').trigger('keydown', { key: 'r' })
      expect(activeOption()).toBe('Research')
      wrapper.unmount()
    })

    it('leaves a character that names nothing to whatever is above', async () => {
      const wrapper = select()
      await open(wrapper)
      const seen: KeyboardEvent[] = []
      const listener = (event: Event) => seen.push(event as KeyboardEvent)
      document.body.addEventListener('keydown', listener)
      try {
        const event = new KeyboardEvent('keydown', { key: 'z', bubbles: true, cancelable: true })
        wrapper.find('.vt-select-trigger').element.dispatchEvent(event)
        await nextTick()
        // Nothing matched, so nothing moved...
        expect(activeOption()).toBeUndefined()
        // ...and the key was not swallowed on the way, which is what lets an
        // editor above still read it.
        expect(event.defaultPrevented).toBe(false)
        expect(event.cancelBubble).toBe(false)
        expect(seen).toEqual([event])
      } finally {
        document.body.removeEventListener('keydown', listener)
      }
      wrapper.unmount()
    })
  })

  it('reports the option that was picked, by value and whole', async () => {
    const wrapper = select()
    await open(wrapper)
    const research = [...document.querySelectorAll('.vt-select-option')].find(
      (node) => node.textContent?.trim() === 'Research',
    ) as HTMLElement
    research.click()
    await nextTick()

    expect(wrapper.emitted('update:modelValue')).toEqual([['Research']])
    expect(wrapper.emitted('pick')).toEqual([[{ value: 'Research', label: 'Research' }]])
    expect(panel()).toBeNull()
    wrapper.unmount()
  })

  it('shows the value through the caller\'s own label function', async () => {
    const wrapper = select({
      options: [1, 2, 3],
      optionLabel: (value: number) => ['', 'Low', 'Medium', 'High'][value] ?? '',
      modelValue: 3,
    })
    expect(wrapper.find('.vt-select-trigger').text()).toBe('High')
    wrapper.unmount()
  })

  it('labels a value that differs in type from the option it matches', () => {
    const wrapper = select({
      options: [1, 2, 3],
      optionLabel: (value: number) => ['', 'Low', 'Medium', 'High'][value] ?? '',
      modelValue: '3',
    })
    expect(wrapper.find('.vt-select-trigger').text()).toBe('High')
    wrapper.unmount()
  })

  it('hands `openOnFocus` down, so a cell editor can open it with its list down', async () => {
    const wrapper = select({ autofocus: true, openOnFocus: false })
    await nextTick()
    await nextTick()

    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(wrapper.find('.vt-select-trigger').element)
    wrapper.unmount()
  })

  it('reports whether its panel is up, which is what an editor above reads', async () => {
    const wrapper = select()
    expect((wrapper.vm as unknown as { open: boolean }).open).toBe(false)
    await open(wrapper)
    expect((wrapper.vm as unknown as { open: boolean }).open).toBe(true)
    wrapper.unmount()
  })
})
