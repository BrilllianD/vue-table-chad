import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { usePopoverPosition } from '../src/components/primitives/usePopoverPosition'

enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

/*
  GAP is 4 and MARGIN 8 in `usePopoverPosition.ts`; the viewport here is 1000x800 and the panel
  268x200 unless a case says otherwise. happy-dom lays nothing out, so the trigger's box, the
  panel's size and the window are stubbed and `update()` is called by hand.
*/
interface Box {
  top: number
  bottom: number
  left: number
  right: number
}

function mountPosition(options: { align?: 'start' | 'end'; box: Box; panelHeight?: number }) {
  const open = ref(true)
  let api!: ReturnType<typeof usePopoverPosition>
  const Host = defineComponent({
    setup() {
      const root = ref<HTMLElement | null>(null)
      const panel = ref<HTMLElement | null>(null)
      api = usePopoverPosition({
        root,
        panel,
        open,
        enabled: true,
        width: 268,
        align: options.align,
      })
      return () =>
        h('div', [
          h('span', { ref: root }),
          h('div', { ref: panel }),
        ])
    },
  })
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000)
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800)
  const wrapper = mount(Host, { attachTo: document.body })
  const [rootEl, panelEl] = [wrapper.element.children[0]!, wrapper.element.children[1]!]
  vi.spyOn(rootEl, 'getBoundingClientRect').mockReturnValue({
    ...options.box,
    x: options.box.left,
    y: options.box.top,
    width: options.box.right - options.box.left,
    height: options.box.bottom - options.box.top,
    toJSON: () => ({}),
  })
  Object.defineProperty(panelEl, 'offsetWidth', { value: 268, configurable: true })
  Object.defineProperty(panelEl, 'offsetHeight', {
    value: options.panelHeight ?? 200,
    configurable: true,
  })
  return { wrapper, open, api }
}

describe('usePopoverPosition arithmetic', () => {
  it('opens below the trigger, right-aligned, when it fits', async () => {
    const { api } = mountPosition({ box: { top: 100, bottom: 120, left: 500, right: 600 } })
    api.update()
    await nextTick()
    expect(api.style.value).toEqual({ top: '124px', left: '332px' })
  })

  it('flips above the trigger when there is no room below', async () => {
    const { api } = mountPosition({ box: { top: 700, bottom: 720, left: 500, right: 600 } })
    api.update()
    await nextTick()
    expect(api.style.value).toEqual({ top: '496px', left: '332px' })
  })

  it('clamps to the left margin', async () => {
    const { api } = mountPosition({ box: { top: 100, bottom: 120, left: 0, right: 100 } })
    api.update()
    await nextTick()
    expect(api.style.value?.left).toBe('8px')
  })

  it('clamps start-aligned to the right margin', async () => {
    const { api } = mountPosition({
      align: 'start',
      box: { top: 100, bottom: 120, left: 900, right: 990 },
    })
    api.update()
    await nextTick()
    expect(api.style.value?.left).toBe('724px')
  })

  it('clamps to the top margin when the panel fits neither above nor below', async () => {
    const { api } = mountPosition({
      box: { top: 300, bottom: 320, left: 500, right: 600 },
      panelHeight: 790,
    })
    api.update()
    await nextTick()
    expect(api.style.value?.top).toBe('8px')
  })
})

describe('usePopoverPosition listeners', () => {
  it('removes its scroll and resize listeners on close and again on unmount', async () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const { wrapper, open } = mountPosition({ box: { top: 0, bottom: 10, left: 0, right: 10 } })
    remove.mockClear()

    open.value = false
    await nextTick()
    const scroll = remove.mock.calls.find(([type]) => type === 'scroll')
    const resize = remove.mock.calls.find(([type]) => type === 'resize')
    expect(scroll?.[2]).toBe(true)
    expect(resize).toBeDefined()

    open.value = true
    await nextTick()
    remove.mockClear()
    wrapper.unmount()
    expect(remove.mock.calls.map(([type]) => type).sort()).toEqual(['resize', 'scroll'])
  })
})
