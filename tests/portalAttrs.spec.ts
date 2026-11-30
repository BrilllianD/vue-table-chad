import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, effectScope, h, nextTick, ref } from 'vue'
import AsyncSelect from '../src/components/primitives/AsyncSelect.vue'
import ColumnDragGhost from '../src/components/primitives/ColumnDragGhost.vue'
import ColumnFilterPopover from '../src/components/primitives/ColumnFilterPopover.vue'
import TableContextMenu from '../src/components/primitives/TableContextMenu.vue'
import TableRoot from '../src/components/primitives/TableRoot.vue'
import { useTableContext, type TableContext } from '../src/core/context'
import { useAsyncOptions } from '../src/core/useAsyncOptions'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useTableState } from '../src/core/useTableState'
import { people, personColumns, type Person } from './fixtures'

/**
 * What a panel wrapper stamps: `usePortalAttrs` is the one emitter of `data-inline`, which
 * `docs/styling.md` teaches as a styling hook, and of the teleported `vt-portal` class and forced
 * `data-theme`. The theme spec reads the filter panel only; this one pins all three panels both
 * ways, and the drag ghost.
 */

let wrapper: VueWrapper | undefined
let stop: (() => void) | undefined

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  stop?.()
  stop = undefined
  document.body.innerHTML = ''
})

/** Mounts `panel` under a dark `TableRoot` and returns the opened panel element. */
function mountPanel(panel: () => ReturnType<typeof h> | ReturnType<typeof h>[]): void {
  const Host = defineComponent({
    setup() {
      const state = useTableState({ pageSize: 3 })
      const source = useLocalDataSource<Person>(people, personColumns, state.query)
      return () =>
        h(
          TableRoot as never,
          { columns: personColumns, source, state, theme: 'dark' },
          { default: panel },
        )
    },
  })
  wrapper = mount(Host, { attachTo: document.body })
}

function selectSource() {
  const scope = effectScope()
  stop = () => scope.stop()
  return scope.run(() =>
    useAsyncOptions(async () => ({ options: [{ value: 1, label: 'Anna' }], total: 1 }), {
      debounceMs: 0,
    }),
  )!
}

const panels = {
  ColumnFilterPopover: {
    selector: '.vt-filter-panel',
    render: (teleport: boolean) => () =>
      h(ColumnFilterPopover as never, { columnId: 'name', type: 'string', teleport }),
    open: async () => {
      document.body.querySelector<HTMLElement>('.vt-filter-trigger')!.click()
    },
  },
  TableContextMenu: {
    selector: '.vt-context-menu',
    render: (teleport: boolean) => () =>
      h(TableContextMenu as never, {
        open: true,
        anchor: document.body,
        columnId: 'name',
        teleport,
      }),
    open: async () => {},
  },
  AsyncSelect: {
    selector: '.vt-select-panel',
    render: (teleport: boolean) => {
      const source = selectSource()
      return () => h(AsyncSelect as never, { source, teleport })
    },
    open: async () => {
      document.body.querySelector<HTMLElement>('.vt-select-trigger')!.click()
    },
  },
}

describe('portal attributes', () => {
  for (const [name, panel] of Object.entries(panels)) {
    it(`${name} inline: data-inline, no vt-portal, no data-theme`, async () => {
      mountPanel(panel.render(false))
      await panel.open()
      await nextTick()
      const el = document.body.querySelector<HTMLElement>(panel.selector)
      expect(el, `${name} panel`).not.toBeNull()
      expect(el!.getAttribute('data-inline')).toBe('true')
      expect(el!.classList.contains('vt-portal')).toBe(false)
      expect(el!.hasAttribute('data-theme')).toBe(false)
    })

    it(`${name} teleported: vt-portal and the forced theme, no data-inline`, async () => {
      mountPanel(panel.render(true))
      await panel.open()
      await nextTick()
      const el = document.body.querySelector<HTMLElement>(panel.selector)
      expect(el, `${name} panel`).not.toBeNull()
      expect(el!.hasAttribute('data-inline')).toBe(false)
      expect(el!.classList.contains('vt-portal')).toBe(true)
      expect(el!.getAttribute('data-theme')).toBe('dark')
    })
  }

  it('ColumnDragGhost wrapper is a vt-portal with the forced theme during a drag', async () => {
    let context: TableContext<Person> | undefined
    const Probe = defineComponent({
      setup() {
        context = useTableContext() as TableContext<Person>
        return () => null
      },
    })
    mountPanel(() => [h(Probe), h(ColumnDragGhost as never)])

    const press = new Event('pointerdown', { bubbles: true, cancelable: true })
    Object.assign(press, { pointerId: 1, pointerType: 'mouse', button: 0, view: window })
    context!.dnd!.start('name', press as PointerEvent)
    const move = new Event('pointermove', { bubbles: true, cancelable: true })
    Object.assign(move, { pointerId: 1, clientX: 200, clientY: 0 })
    window.dispatchEvent(move)
    await nextTick()

    const ghost = document.body.querySelector<HTMLElement>('.vt-drag-ghost')
    expect(ghost, 'the drag ghost, teleported to <body>').not.toBeNull()
    const wrap = ghost!.parentElement!
    expect(wrap.classList.contains('vt-portal')).toBe(true)
    expect(wrap.getAttribute('data-theme')).toBe('dark')
    expect(wrap.hasAttribute('data-inline')).toBe(false)
  })
})

describe('consumer attributes', () => {
  /** Runs `body` with `console.warn` watched, and fails on Vue's dropped-attribute warning. */
  async function withoutAttrsWarning(body: () => Promise<void>): Promise<void> {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await body()
      const dropped = warn.mock.calls.filter((call) =>
        String(call[0]).includes('Extraneous non-props attributes'),
      )
      expect(dropped).toEqual([])
    } finally {
      warn.mockRestore()
    }
  }

  it('TableContextMenu puts class and data attributes on the panel', async () => {
    await withoutAttrsWarning(async () => {
      mountPanel(() =>
        h(TableContextMenu as never, {
          open: true,
          anchor: document.body,
          columnId: 'name',
          class: 'x',
          'data-testid': 'menu',
        }),
      )
      await nextTick()
      const el = document.body.querySelector<HTMLElement>('.vt-context-menu')!
      expect(el.classList.contains('x')).toBe(true)
      expect(el.getAttribute('data-testid')).toBe('menu')
      expect(el.classList.contains('vt-portal')).toBe(true)
    })
  })

  it('ColumnDragGhost puts class on the ghost', async () => {
    await withoutAttrsWarning(async () => {
      let context: TableContext<Person> | undefined
      const Probe = defineComponent({
        setup() {
          context = useTableContext() as TableContext<Person>
          return () => null
        },
      })
      mountPanel(() => [h(Probe), h(ColumnDragGhost as never, { class: 'x' })])
      const press = new Event('pointerdown', { bubbles: true, cancelable: true })
      Object.assign(press, { pointerId: 1, pointerType: 'mouse', button: 0, view: window })
      context!.dnd!.start('name', press as PointerEvent)
      const move = new Event('pointermove', { bubbles: true, cancelable: true })
      Object.assign(move, { pointerId: 1, clientX: 200, clientY: 0 })
      window.dispatchEvent(move)
      await nextTick()
      const ghost = document.body.querySelector<HTMLElement>('.vt-drag-ghost')!
      expect(ghost.classList.contains('x')).toBe(true)
      expect(ghost.parentElement!.classList.contains('vt-portal')).toBe(true)
    })
  })

  it('TableRoot hands its attributes to the slot as attrs, live', async () => {
    await withoutAttrsWarning(async () => {
      const cls = ref('x')
      const Host = defineComponent({
        setup() {
          const state = useTableState({ pageSize: 3 })
          const source = useLocalDataSource<Person>(people, personColumns, state.query)
          return () =>
            h(
              TableRoot as never,
              { columns: personColumns, source, state, class: cls.value },
              { default: ({ attrs }: { attrs: Record<string, unknown> }) => h('table', attrs) },
            )
        },
      })
      wrapper = mount(Host, { attachTo: document.body })
      expect(document.body.querySelector('table.x')).not.toBeNull()
      cls.value = 'y'
      await nextTick()
      expect(document.body.querySelector('table.y')).not.toBeNull()
      expect(document.body.querySelector('table.x')).toBeNull()
    })
  })
})
