import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, effectScope, h, nextTick, ref, type Plugin } from 'vue'
import DataTable from '../src/components/preset/DataTable.vue'
import ColumnFilterPopover from '../src/components/primitives/ColumnFilterPopover.vue'
import TableRoot from '../src/components/primitives/TableRoot.vue'
import AsyncSelect from '../src/components/primitives/AsyncSelect.vue'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useTableState } from '../src/core/useTableState'
import { useAsyncOptions } from '../src/core/useAsyncOptions'
import { createTable, createTableLabels } from '../src/core/plugin'
import { ru } from '../src/locales'
import { defineTheme, themeProperties } from '../src/core/theme'
import { people, personColumns, type Person } from './fixtures'

/**
 * The `theme` prop, and the selectors it exists to reach.
 *
 * Two halves, because neither alone is worth much. happy-dom applies no
 * stylesheet, so the mounted half can only assert the attribute; and the
 * attribute means nothing unless the CSS keys off it, so the second half reads
 * `tokens.css` and pins the selectors that make the switch work in both
 * directions.
 */
const Host = defineComponent({
  props: { theme: { type: String, default: undefined } },
  setup(props) {
    const state = useTableState({ pageSize: 3 })
    const source = useLocalDataSource<Person>(people, personColumns, state.query)
    return () =>
      h(DataTable as never, {
        columns: personColumns,
        source,
        state,
        ...(props.theme === undefined ? {} : { theme: props.theme }),
      })
  },
})

function mountTable(theme?: string, plugins: Plugin[] = []) {
  return mount(Host, { props: { theme }, attachTo: document.body, global: { plugins } })
}

const themeOf = (wrapper: ReturnType<typeof mountTable>) =>
  wrapper.find('.vt-datatable').attributes('data-theme')

const TOKENS = readFileSync(
  resolve(import.meta.dirname, '../src/components/preset/styles/tokens.css'),
  'utf8',
)

describe('theme', () => {
  it('emits no attribute by default, leaving prefers-color-scheme in charge', () => {
    expect(themeOf(mountTable())).toBeUndefined()
  })

  it('emits no attribute for theme="system" either', () => {
    expect(themeOf(mountTable('system'))).toBeUndefined()
  })

  it('writes data-theme for an explicit palette', () => {
    expect(themeOf(mountTable('dark'))).toBe('dark')
    expect(themeOf(mountTable('light'))).toBe('light')
  })

  it('drops the attribute again when the table goes back to system', async () => {
    const wrapper = mountTable('dark')
    expect(themeOf(wrapper)).toBe('dark')

    await wrapper.setProps({ theme: 'system' })
    expect(themeOf(wrapper)).toBeUndefined()
  })

  /**
   * The reason the theme is published through an injection key at all. A filter
   * panel is teleported to `<body>`, where it is no longer a descendant of the
   * table — custom properties stop inheriting, which is why `.vt-portal`
   * re-declares the palette, and why a forced theme has to be stamped on it
   * too or the panel opens in the OS's colours beside a table that is not.
   */
  it('carries the theme onto a teleported filter panel', async () => {
    const wrapper = mountTable('dark')
    await wrapper.find('.vt-filter-trigger').trigger('click')

    const panel = document.body.querySelector('.vt-filter-panel.vt-portal')
    expect(panel, 'the filter panel, teleported to <body>').not.toBeNull()
    expect(panel!.getAttribute('data-theme')).toBe('dark')

    wrapper.unmount()
  })

  /**
   * A teleported panel is no longer under the table, so the family the table
   * inherited from the page does not reach it. The table publishes a reader and
   * the panel stamps the token when it opens; the second half pins "on open".
   */
  it("stamps the table's font family on a teleported filter panel, read on each open", async () => {
    const real = getComputedStyle
    let family = 'Georgia, serif'
    const spy = vi.spyOn(globalThis, 'getComputedStyle').mockImplementation(((
      element: Element,
      pseudo?: string | null,
    ) =>
      element.classList.contains('vt-datatable')
        ? ({ fontFamily: family } as CSSStyleDeclaration)
        : real(element, pseudo)) as typeof getComputedStyle)
    const wrapper = mountTable()
    try {
      const trigger = wrapper.find('.vt-filter-trigger')
      const stamped = () =>
        document.body
          .querySelector<HTMLElement>('.vt-filter-panel.vt-portal')
          ?.style.getPropertyValue('--vtc-font-family')
          .trim()

      await trigger.trigger('click')
      expect(stamped()).toBe('Georgia, serif')

      await trigger.trigger('click')
      expect(document.body.querySelector('.vt-filter-panel')).toBeNull()
      family = 'monospace'
      await trigger.trigger('click')
      expect(stamped()).toBe('monospace')
    } finally {
      spy.mockRestore()
      wrapper.unmount()
    }
  })

  it("forwards the table's inline theme to a teleported filter panel", async () => {
    const Styled = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, personColumns, state.query)
        return () =>
          h(DataTable as never, {
            columns: personColumns,
            source,
            state,
            style: defineTheme({ accent: '#7c3aed' }),
          })
      },
    })
    const wrapper = mount(Styled, { attachTo: document.body })
    try {
      await wrapper.find('.vt-filter-trigger').trigger('click')
      const panel = document.body.querySelector<HTMLElement>('.vt-filter-panel.vt-portal')
      expect(panel, 'the filter panel, teleported to <body>').not.toBeNull()
      const read = (el: HTMLElement) => el.style.getPropertyValue('--vtc-accent').trim()
      expect(read(panel!)).toBe('#7c3aed')
      expect(read(panel!)).toBe(read(wrapper.find('.vt-datatable').element as HTMLElement))
    } finally {
      wrapper.unmount()
    }
  })

  it('forwards nothing when the table has no inline theme', async () => {
    const wrapper = mountTable()
    try {
      await wrapper.find('.vt-filter-trigger').trigger('click')
      const panel = document.body.querySelector<HTMLElement>('.vt-filter-panel.vt-portal')
      expect(panel, 'the filter panel, teleported to <body>').not.toBeNull()
      const names = Array.from(panel!.style).filter((n) => n.startsWith('--vtc-'))
      expect(names.filter((n) => n !== '--vtc-font-family')).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })

  // A panel left on a removed helper (usePortalFontStyle was one) rather than usePortalStyle drops the inline theme silently.
  it('binds usePortalStyle in every teleporting panel', () => {
    for (const name of [
      'ColumnFilterPopover',
      'AsyncSelect',
      'TableContextMenu',
      'ColumnVisibilityMenu',
      'RowGroupMenu',
      'ColumnDragGhost',
    ]) {
      const source = readFileSync(
        resolve(import.meta.dirname, `../src/components/primitives/${name}.vue`),
        'utf8',
      )
      expect(source, name).toContain("from './portalTheme'")
      expect(source, name).toContain('usePortalStyle(')
      expect(source, name).not.toContain('usePortalFontStyle')
      expect(source, name).toContain('usePortalAttrs(')
      expect(source, name).not.toContain('themeAttribute')
    }
  })

  // A theme property name in core would make the layer know what the preset owns.
  it('keeps theme property names out of core code', () => {
    const dir = resolve(import.meta.dirname, '../src/core')
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
      (f) => f.endsWith('.ts') && f !== 'theme.ts',
    )
    expect(files.length, 'core files found').toBeGreaterThan(10)
    for (const file of files) {
      const code = readFileSync(resolve(dir, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
      expect(code, file).not.toContain('--vtc-')
    }
  })

  it('leaves a standalone teleported select unstamped', async () => {
    const scope = effectScope()
    const source = scope.run(() =>
      useAsyncOptions(async () => ({ options: [{ value: 1, label: 'Anna' }], total: 1 }), {
        debounceMs: 0,
      }),
    )!
    const wrapper = mount(AsyncSelect, { props: { source }, attachTo: document.body })
    await wrapper.find('.vt-select-trigger').trigger('click')

    const panel = document.body.querySelector<HTMLElement>('.vt-select-panel')
    expect(panel, 'the select panel, teleported to <body>').not.toBeNull()
    expect(panel!.parentElement!.style.getPropertyValue('--vtc-font-family')).toBe('')
    expect(panel!.style.getPropertyValue('--vtc-font-family')).toBe('')

    wrapper.unmount()
    scope.stop()
  })

  it('leaves the teleported panel alone when the table follows the OS', async () => {
    const wrapper = mountTable()
    await wrapper.find('.vt-filter-trigger').trigger('click')

    const panel = document.body.querySelector('.vt-filter-panel.vt-portal')
    expect(panel, 'the filter panel, teleported to <body>').not.toBeNull()
    expect(panel!.hasAttribute('data-theme')).toBe(false)

    wrapper.unmount()
  })

  describe('the app-wide default from createTable', () => {
    it('paints a table with no theme prop, and its teleported filter panel', async () => {
      const wrapper = mountTable(undefined, [createTable({ theme: 'dark' })])
      expect(themeOf(wrapper)).toBe('dark')

      await wrapper.find('.vt-filter-trigger').trigger('click')
      const panel = document.body.querySelector('.vt-filter-panel.vt-portal')
      expect(panel, 'the filter panel, teleported to <body>').not.toBeNull()
      expect(panel!.getAttribute('data-theme')).toBe('dark')

      wrapper.unmount()
    })

    it('keeps a DataTable prop ahead of the app theme on its teleported panel', async () => {
      const wrapper = mountTable('light', [createTable({ theme: 'dark' })])
      await wrapper.find('.vt-filter-trigger').trigger('click')
      const panel = document.body.querySelector('.vt-filter-panel.vt-portal')
      expect(panel, 'the filter panel, teleported to <body>').not.toBeNull()
      expect(panel!.getAttribute('data-theme')).toBe('light')

      wrapper.unmount()
    })

    it('yields to an explicit prop, and an explicit system is a choice', () => {
      const light = mountTable('light', [createTable({ theme: 'dark' })])
      expect(themeOf(light)).toBe('light')
      light.unmount()

      const system = mountTable('system', [createTable({ theme: 'dark' })])
      expect(themeOf(system)).toBeUndefined()
      system.unmount()
    })

    it('follows a ref live, and drops the attribute when it empties', async () => {
      const theme = ref<'light' | 'dark' | undefined>('dark')
      const wrapper = mountTable(undefined, [createTable({ theme })])
      expect(themeOf(wrapper)).toBe('dark')

      theme.value = 'light'
      await nextTick()
      expect(themeOf(wrapper)).toBe('light')

      theme.value = undefined
      await nextTick()
      expect(themeOf(wrapper)).toBeUndefined()
      wrapper.unmount()
    })

    it('sits beside createTableLabels without a duplicate-provide warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrapper = mountTable(undefined, [createTable({ theme: 'dark' }), createTableLabels(ru)])

      expect(themeOf(wrapper)).toBe('dark')
      expect(wrapper.get('input.vt-search').attributes('placeholder')).toBe(ru.search)
      expect(warn.mock.calls.some((c) => String(c[0]).includes('already provides'))).toBe(false)

      warn.mockRestore()
      wrapper.unmount()
    })
  })

  describe('a table built from TableRoot', () => {
    const RootHost = defineComponent({
      props: { theme: { type: String, default: undefined } },
      setup(props) {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, personColumns, state.query)
        return () =>
          h(
            TableRoot as never,
            {
              columns: personColumns,
              source,
              state,
              ...(props.theme === undefined ? {} : { theme: props.theme }),
            },
            { default: () => h(ColumnFilterPopover, { columnId: 'department', type: 'enum' }) },
          )
      },
    })

    async function openPanel(theme?: string, plugins: Plugin[] = []) {
      const wrapper = mount(RootHost, { props: { theme }, attachTo: document.body, global: { plugins } })
      await wrapper.find('.vt-filter-trigger').trigger('click')
      const panel = document.body.querySelector('.vt-filter-panel.vt-portal')
      expect(panel, 'the filter panel, teleported to <body>').not.toBeNull()
      return { wrapper, panel: panel! }
    }

    it('carries a forced theme onto a teleported filter panel', async () => {
      const { wrapper, panel } = await openPanel('dark')
      expect(panel.getAttribute('data-theme')).toBe('dark')
      wrapper.unmount()
    })

    it('takes the createTable theme when it is given none', async () => {
      const { wrapper, panel } = await openPanel(undefined, [createTable({ theme: 'dark' })])
      expect(panel.getAttribute('data-theme')).toBe('dark')
      wrapper.unmount()
    })

    it('stamps nothing for an explicit system', async () => {
      const { wrapper, panel } = await openPanel('system', [createTable({ theme: 'dark' })])
      expect(panel.hasAttribute('data-theme')).toBe(false)
      wrapper.unmount()
    })
  })

  /**
   * The half a mounted table cannot see. Both directions have to work: the OS
   * says dark and the table says light, and the OS says light and the table
   * says dark. Those are different selectors — one an exclusion inside the
   * media query, the other a rule that has to sit outside it.
   */
  it('keys the dark palette off both the media query and the attribute', () => {
    expect(TOKENS, 'the media query must exclude a table asking for light').toContain(
      ".vt-datatable:not([data-theme='light'])",
    )
    expect(TOKENS, 'the teleported portal must be excluded the same way').toContain(
      ".vt-portal:not([data-theme='light'])",
    )
    expect(TOKENS, 'an explicit dark must work with the OS set to light').toContain(
      ".vt-datatable[data-theme='dark']",
    )
    expect(TOKENS, 'and must reach the teleported portal too').toContain(
      ".vt-portal[data-theme='dark']",
    )
  })

  /**
   * The explicit rule has to come *after* the media query. Both are (0,2,0) on
   * a table that is dark by attribute under a dark OS, so source order decides
   * — and if the media query won there, the two paths could drift to different
   * palettes with nothing to say so.
   */
  it('declares the explicit dark block after the media query', () => {
    expect(TOKENS.indexOf(".vt-datatable[data-theme='dark']")).toBeGreaterThan(
      TOKENS.indexOf('@media (prefers-color-scheme: dark)'),
    )
  })

  /**
   * Native controls (checkbox, `<select>` and its popup, date and number
   * inputs) read `color-scheme`, not the tokens, so every palette block has to
   * name its scheme: custom properties swap per block, the scheme does not
   * unless it is stated in each. `accent-color` is what makes the checkbox take
   * the palette's accent instead of the UA blue.
   */
  it('names the colour scheme on every palette block', () => {
    const css = TOKENS.replace(/\/\*[\s\S]*?\*\//g, '')
    const body = (head: string): string => {
      const at = css.indexOf(head)
      expect(at, `${head} is absent from tokens.css`).toBeGreaterThanOrEqual(0)
      const open = css.indexOf('{', at)
      return css.slice(open + 1, css.indexOf('}', open))
    }

    const light = body('.vt-portal {')
    expect(light, 'the light block must be the palette').toContain('--vtc-bg')
    expect(light, 'the light block must name its scheme').toMatch(/color-scheme:\s*light;/)
    expect(body(".vt-portal:not([data-theme='light'])"), 'the OS-dark block').toMatch(/color-scheme:\s*dark;/)
    expect(body(".vt-portal[data-theme='dark']"), 'the attribute-dark block').toMatch(/color-scheme:\s*dark;/)

    const painting = css.match(/\.vt-portal\s*\{([^}]*color:\s*var\(--vtc-text\)[^}]*)\}/)
    expect(painting, 'the painting rule is absent').not.toBeNull()
    expect(painting![1], 'the painting rule must apply the accent').toMatch(/accent-color:\s*var\(--vtc-accent\);/)
  })
})

const SCALES = readFileSync(
  resolve(import.meta.dirname, '../src/components/preset/styles/scales.css'),
  'utf8',
)

/** Every public token the two theme partitions declare. */
function declaredTokens(): Set<string> {
  const names = new Set<string>()
  for (const css of [SCALES, TOKENS]) {
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--vtc-[\w-]+)\s*:/g)) {
      names.add(m[1]!)
    }
  }
  return names
}

/**
 * The `--vtc-` names the stylesheet reads and nothing declares: components
 * write each one inline, per element (a column's background, a row's group
 * depth, the pinned offsets), and the partitions read them with `var()`. They
 * are channels, not tokens, so they are not `Theme` fields and a value set on
 * `.vt-datatable` never reaches them. `docs/styling.md` lists them under
 * "Per-element channels"; a new one is added there and here together.
 */
const ELEMENT_CHANNELS = [
  '--vtc-column-bg',
  '--vtc-group-depth',
  '--vtc-header-row',
  '--vtc-header-rows',
  '--vtc-pin-left',
  '--vtc-pin-right',
  '--vtc-scrollport-width',
] as const

describe('defineTheme', () => {
  it('emits the custom property for each field it is given', () => {
    expect(defineTheme({ accent: '#7c3aed', rowHeight: '44px' })).toEqual({
      '--vtc-accent': '#7c3aed',
      '--vtc-row-height': '44px',
    })
  })

  it('skips absent fields rather than emitting an empty declaration', () => {
    // A property declared with no value is invalid, not "unset" — and for the
    // tokens that feed `color-mix` and the composed layer lists, invalid takes
    // the whole declaration down with it.
    expect(defineTheme({ accent: undefined, bg: '#fff' })).toEqual({ '--vtc-bg': '#fff' })
  })

  it('passes numbers through for the unitless tokens', () => {
    expect(defineTheme({ zPopover: 30, weightBold: 700, opacityBusy: 0.5 })).toEqual({
      '--vtc-z-popover': '30',
      '--vtc-weight-bold': '700',
      '--vtc-opacity-busy': '0.5',
    })
  })

  /**
   * The binding `docs/styling.md` tells consumers to write, end to end.
   *
   * It needs `DataTable` to forward attributes by hand: `<TableRoot>` renders
   * a slot and nothing else, so the component's root is a fragment and Vue
   * drops fallthrough attributes instead of applying them. Nothing warned —
   * a `:style` on `<DataTable>` simply had no effect, which is the whole
   * feature this file documents.
   */
  it('reaches .vt-datatable when bound as a style on the component', () => {
    const Styled = defineComponent({
      setup() {
        const state = useTableState({ pageSize: 3 })
        const source = useLocalDataSource<Person>(people, personColumns, state.query)
        return () =>
          h(DataTable as never, {
            columns: personColumns,
            source,
            state,
            style: defineTheme({ accent: '#7c3aed', rowHeight: '44px' }),
          })
      },
    })

    const style = mount(Styled, { attachTo: document.body }).find('.vt-datatable').attributes('style')
    expect(style).toContain('--vtc-accent: #7c3aed')
    expect(style).toContain('--vtc-row-height: 44px')
  })

  it('starts a segment at a digit, so the numbered scales come out right', () => {
    expect(themeProperties.space1).toBe('--vtc-space-1')
    expect(themeProperties.fontSize3xs).toBe('--vtc-font-size-3xs')
    expect(themeProperties.stroke2).toBe('--vtc-stroke-2')
  })

  /**
   * The reason `THEME_TOKENS` is a runtime list rather than an interface's
   * keys. A token added to the stylesheet and not to the list is unreachable
   * from TypeScript; one added to the list and not to the stylesheet is a
   * field that autocompletes and then does nothing. Both are silent.
   */
  it('names exactly the tokens the stylesheet declares', () => {
    const declared = declaredTokens()
    const mapped = new Set(Object.values(themeProperties))

    expect(
      [...mapped].filter((name) => !declared.has(name)).sort(),
      'Theme fields with no token behind them',
    ).toEqual([])
    expect(
      [...declared].filter((name) => !mapped.has(name)).sort(),
      'tokens the stylesheet declares that no Theme field can set',
    ).toEqual([])
  })
})

describe('stylesheet reads', () => {
  it('reads no --vtc- name it neither declares nor lists as a channel', () => {
    const styles = resolve(import.meta.dirname, '../src/components/preset/styles')
    const reads = new Set<string>()
    for (const file of readdirSync(styles).filter((n) => n.endsWith('.css'))) {
      const css = readFileSync(resolve(styles, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      for (const m of css.matchAll(/var\(\s*(--vtc-[\w-]+)/g)) reads.add(m[1]!)
    }
    const declared = declaredTokens()
    const channels: readonly string[] = ELEMENT_CHANNELS

    expect(
      [...reads].filter((n) => !declared.has(n) && !channels.includes(n)).sort(),
      'read but neither declared in scales.css/tokens.css nor a listed element channel',
    ).toEqual([])
    expect(
      channels.filter((n) => declared.has(n) || Object.values(themeProperties).includes(n)),
      'a channel that is also a declared token or a Theme field',
    ).toEqual([])

    const docs = readFileSync(resolve(import.meta.dirname, '../docs/styling.md'), 'utf8')
    expect(
      channels.filter((n) => !docs.includes('`' + n + '`')),
      'channels docs/styling.md does not name',
    ).toEqual([])
  })
})

/**
 * A delta is a percentage, and a bare `0` is a `<number>`. It reaches
 * `clamp(0%, 0, 100%)`, which mixes a length-percentage with a number and is
 * invalid, and an invalid value takes every other background layer of the cell
 * with it. So prose that says "off at 0" teaches the one value that breaks the
 * table; it has to say `0%`. The patterns read paragraphs that mention a delta,
 * and are not to be loosened to let a sentence through: reword the sentence.
 */
describe('delta units', () => {
  it('never pairs a delta with a bare 0', () => {
    const root = resolve(import.meta.dirname, '..')
    const docs = resolve(root, 'docs')
    const styles = resolve(root, 'src/components/preset/styles')
    const files = [
      ...readdirSync(docs).filter((n) => n.endsWith('.md')).map((n) => resolve(docs, n)),
      ...readdirSync(styles).filter((n) => n.endsWith('.css')).map((n) => resolve(styles, n)),
      resolve(root, 'src/core/theme.ts'),
    ]
    const bare = [
      /-delta\s*:\s*0(?![\d%–-]|\.\d)/,
      /Delta\s*:\s*['"]?0(?![\d%–-]|\.\d)/,
      /\b(?:off at|to)\s+`?0`?(?![\d%–-]|\.\d)/i,
    ]

    const flagged = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split(/\n\s*\n/)
        .filter((p) => /delta/i.test(p) && bare.some((re) => re.test(p)))
        .map((p) => `${file.slice(root.length + 1)}: ${p.trim().slice(0, 60)}`),
    )

    expect(flagged, 'a delta set or switched off with a bare 0 instead of 0%').toEqual([])
  })
})

describe('type scale', () => {
  /** A consumer setting the ramp by its names must not get a smaller size from a larger name. */
  it('never runs backwards by name', () => {
    const css = SCALES.replace(/\/\*[\s\S]*?\*\//g, '')
    const names = ['3xs', '2xs', 'xs', 'sm', 'md']
    const sizes = names.map((n) => {
      const m = css.match(new RegExp(`--vtc-font-size-${n}:\\s*(\\d+(?:\\.\\d+)?)px`))
      return m ? Number(m[1]) : undefined
    })
    expect(sizes.filter((s) => s === undefined), 'every numbered font size is declared in px').toEqual([])
    for (let i = 1; i < names.length; i++) {
      expect(
        sizes[i]!,
        `--vtc-font-size-${names[i]} (${sizes[i]}px) is smaller than --vtc-font-size-${names[i - 1]} (${sizes[i - 1]}px)`,
      ).toBeGreaterThanOrEqual(sizes[i - 1]!)
    }
  })
})
