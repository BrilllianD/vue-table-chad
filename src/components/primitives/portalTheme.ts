import { computed, inject, provide, type ComputedRef, type InjectionKey, type Ref } from 'vue'
import { TableFontFamilyKey, useTableTheme } from '../../core/context'
import { themeProperties } from '../../core/theme'

/*
  A teleported panel leaves the table, and `.vt-portal` re-declares the whole
  palette on itself, so a token set inline on the `DataTable` (a `style`
  binding, `defineTheme`) stops at the teleport and the panel keeps the
  stylesheet value. The table publishes a reader of its frame's own `style`;
  each panel copies what it finds there onto its wrapper.

  Inline only, on purpose. A stylesheet rule on `.vt-datatable` cannot be told
  apart from the palette in computed style, and copying computed values would
  stamp the resolved palette on the panel, freezing `prefers-color-scheme` and
  `data-theme` out of it. An element's `style` is not reactive either, so the
  reader runs once per open, like the font family; a token changed while a
  panel is open shows on the next open.
*/

const NAMES = Object.values(themeProperties)

const PortalThemeKey: InjectionKey<() => Record<string, string> | undefined> = Symbol(
  'vue-table-chad:portal-theme',
)

/** Publishes a reader of the inline theme tokens on `frame`, the `.vt-datatable` element. */
export function providePortalTheme(frame: Readonly<Ref<HTMLElement | null>>): void {
  provide(PortalThemeKey, () => {
    const element = frame.value
    if (!element) return undefined
    const found: Record<string, string> = {}
    let any = false
    for (const name of NAMES) {
      const value = element.style.getPropertyValue(name).trim()
      if (value) {
        found[name] = value
        any = true
      }
    }
    return any ? found : undefined
  })
}

/**
 * The inline style for a teleported `.vt-portal` wrapper: the table's inline theme tokens and its
 * font family, or `undefined` with no table above, nothing set inline, or while `active()` is false.
 * The font comes last, so the computed family wins over a raw inline `--vtc-font-family`. It stamps
 * the custom property, not `font-family`: the wrapper's own rule and the nested `.vt-select-panel`
 * and `.vt-drag-ghost` rules all read the token, and an inline `font-family` would lose to those
 * when `:root` sets another one. The family reader runs once per open, as `active()` is the only
 * thing the computed depends on.
 */
export function usePortalStyle(
  active: () => boolean,
): ComputedRef<Record<string, string> | undefined> {
  const read = inject(PortalThemeKey, undefined)
  const readFont = inject(TableFontFamilyKey, undefined)
  return computed(() => {
    if (!active()) return undefined
    const theme = read?.()
    const family = readFont?.()
    const font = family ? { '--vtc-font-family': family } : undefined
    return theme || font ? { ...theme, ...font } : undefined
  })
}

/** The attributes that make a panel's wrapper a themed `.vt-portal`. */
export interface PortalAttrs {
  class: { 'vt-portal': boolean }
  'data-theme': 'light' | 'dark' | undefined
  'data-inline': true | undefined
}

/**
 * The class and attributes of a panel wrapper, for `v-bind`. A teleported panel is no longer under
 * the table, so a forced theme is stamped on the wrapper for the same reason `.vt-portal`
 * re-declares the palette at all. Inline (`teleported()` false) it inherits normally and the theme
 * attribute would be noise, so `data-inline` is set instead. `data-theme` is `undefined` under a
 * hand-built context that provides no theme, which leaves the media query in charge. `teleported`
 * defaults to always.
 */
export function usePortalAttrs(teleported: () => boolean = () => true): ComputedRef<PortalAttrs> {
  const theme = useTableTheme()
  return computed(() => {
    const on = teleported()
    const forced = on && theme && theme.value !== 'system' ? theme.value : undefined
    return {
      class: { 'vt-portal': on },
      'data-theme': forced,
      'data-inline': on ? undefined : true,
    }
  })
}
