/**
 * Dismissal for every overlay panel, and the focus bookkeeping around closing one.
 * `ColumnVisibilityMenu`, `RowGroupMenu`, `ColumnFilterPopover`, `AsyncSelect` and
 * `TableContextMenu` all use `useMenuDismiss`; the four table overlays (not `AsyncSelect`)
 * share `closeOnEscape`. `returnFocus` lives here too: the keyboard close paths hand focus
 * back to the trigger, which `refocusAfterMove` does for the ↑/↓ reorder buttons.
 *
 * Internal to `components/primitives/` — not part of the public API.
 */
import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue'

/**
 * Close `open` when the user leaves the panel for real.
 *
 * "For real" is the whole point. A `focusout` carrying a null `relatedTarget` is *not* evidence
 * that the user is done: the browser also sends one when the focused element is detached — which
 * Vue does to a keyed row every time the list reorders — and when a focused button becomes
 * `disabled`, which is what an ↑ button does on reaching the top. Treating those as "focus left"
 * closed the panel on the first press of ↑. So a null target is left to the outside-pointerdown
 * listener instead; every panel gets this split from here, none keeps its own copy.
 */
export function useMenuDismiss(
  open: Ref<boolean>,
  contains: (node: Node) => boolean,
): (event: FocusEvent) => void {
  function onPointerDownOutside(event: Event): void {
    const target = event.target as Node | null
    if (target && contains(target)) return
    open.value = false
  }

  function bind(active: boolean): void {
    if (typeof document === 'undefined') return
    // Capture, so a handler that stops propagation cannot strand the panel open.
    const method = active ? 'addEventListener' : 'removeEventListener'
    document[method]('pointerdown', onPointerDownOutside, true)
  }

  // Only listen while the panel is up; a closed menu has nothing to dismiss. `immediate`: a panel
  // mounted already open (`TableContextMenu`) never sees a false-to-true transition.
  watch(open, bind, { immediate: true })
  onBeforeUnmount(() => bind(false))

  return function onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null
    if (!next || contains(next)) return
    open.value = false
  }
}

/**
 * The Escape rule for a table overlay: close it, and consume the key that closed it.
 *
 * Returns without touching the event when
 * - the overlay is closed: the key belongs to whatever hosts the table;
 * - `defaultPrevented`: a control inside the panel already used it;
 * - the key ends an IME composition: that Escape cancels the composition, the same guard
 *   `CellEditor.vue` `onKeydown` uses.
 *
 * Otherwise it calls both `preventDefault` and `stopPropagation`. `preventDefault` is what a
 * bubble-phase host checks (a capture-phase one runs first and cannot see it); `stopPropagation`
 * keeps a bubble-phase ancestor (a modal, an app shortcut) from closing on the same press.
 *
 * Returns whether it closed. A caller whose `open` is prop-backed (`TableContextMenu`) cannot tell
 * from `open.value`: the write is an emit, and the prop still reads `true` after it.
 */
export function closeOnEscape(event: KeyboardEvent, open: Ref<boolean>): boolean {
  if (!open.value || event.defaultPrevented || event.isComposing || event.keyCode === 229) {
    return false
  }
  event.preventDefault()
  event.stopPropagation()
  open.value = false
  return true
}

/**
 * Focus `target` once the panel that held focus is gone, so a keyboard user keeps their place
 * instead of falling to `<body>`.
 *
 * After `nextTick`, not at once: moving focus while the panel is still mounted makes
 * `TableContextMenu`'s `focusout` see the anchor as outside and emit `update:open` a second time.
 * Only when `target` is still `isConnected`: a hidden column took its header or cell with it, and
 * there is nothing better to focus.
 */
export function returnFocus(target: HTMLElement | null | undefined): void {
  void nextTick(() => {
    if (target?.isConnected) target.focus()
  })
}

/**
 * Put focus back on the reorder button that was just pressed, so ↑ can be pressed again without
 * hunting for it — Vue moves the row by detaching and re-inserting it, and the browser drops focus
 * to `<body>` when it does.
 *
 * `delta` picks the fallback for the case where the move ran the column into an edge and disabled
 * the button under the cursor: the *other* arrow, which is the next sibling after ↑ and the
 * previous one before ↓. Direction matters because the arrows are not symmetrically surrounded —
 * ↓ is followed by the pin button in `ColumnVisibilityMenu` and by "stop grouping" in
 * `RowGroupMenu`.
 */
export async function refocusAfterMove(button: HTMLElement, delta: number): Promise<void> {
  await nextTick()

  const fallback = delta < 0 ? button.nextElementSibling : button.previousElementSibling
  const target = focusable(button) ? button : fallback

  if (target instanceof HTMLElement && focusable(target)) target.focus()
}

function focusable(element: Element): boolean {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false
  return !(element instanceof HTMLButtonElement && element.disabled)
}
