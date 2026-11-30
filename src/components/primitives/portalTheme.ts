import { computed, inject, provide, type ComputedRef, type InjectionKey, type Ref } from 'vue'
import { usePortalFontStyle } from '../../core/context'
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
 * The font comes last, so the computed family wins over a raw inline `--vtc-font-family`.
 */
export function usePortalStyle(
  active: () => boolean,
): ComputedRef<Record<string, string> | undefined> {
  const read = inject(PortalThemeKey, undefined)
  const font = usePortalFontStyle(active)
  return computed(() => {
    if (!active()) return undefined
    const theme = read?.()
    return theme || font.value ? { ...theme, ...font.value } : undefined
  })
}
