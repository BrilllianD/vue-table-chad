import type { ComponentInternalInstance } from 'vue'

/**
 * Elements that own the click that lands on them.
 *
 * Shared by the two components that have to decide whether a click in the body
 * was aimed at a cell or at something inside it: `TableGrid` (which turns a
 * click into an `activate`) and `DataTableBody` (which turns one into a row
 * selection). Both answers must agree about the checkbox, the row-action
 * buttons and an open editor's control, and two copies of the selector would
 * be two answers waiting to drift.
 *
 * It lives here rather than in `core/` because it is only meaningful against a
 * DOM, and here rather than in either component because a primitive may not
 * import from the preset.
 *
 * The `closest` rather than an equality test is the point: a click reports on
 * whatever is innermost — the `<span>` inside a button, the text node's parent
 * inside the label wrapping the checkbox.
 *
 * A cell template's `<div role="button" tabindex="0">` and a `<details>`
 * `<summary>` own their click as a `<button>` does. Other ARIA widget roles are
 * not listed because none of them is a click target a cell template plausibly
 * renders; each is one entry to add when one turns up.
 */
export const INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, label, summary, [contenteditable], [role="button"]'

/**
 * Whether `target` sits in an interactive element that lies inside `boundary`.
 *
 * A bare `target.closest(selector)` walks past the cell or row and finds an
 * ancestor the grid is merely rendered in — a `<summary>`, a `<label>`, a
 * `[role="button"]` card — and would then swallow every click as though a
 * control of the table's own had owned it. The match only counts when
 * `boundary` contains it.
 */
export function hitsInteractiveWithin(
  target: Element,
  boundary: Element,
  selector: string = INTERACTIVE_SELECTOR,
): boolean {
  const hit = target.closest(selector)
  return hit !== null && boundary.contains(hit)
}

/**
 * An unmodified click of the primary button — the only click that opens an
 * editor.
 *
 * Shared for the same reason the selector above is: `TableGrid` decides whether
 * a click activates a cell and `DataTableBody` decides whether that same click
 * still selects the row, and the two must agree about which clicks are in play.
 * A modified click belongs to selection — `Shift` extends a range, `Ctrl`/`Cmd`
 * toggles a row — so it opens nothing and is left to do its job.
 */
export function isPlainLeftClick(event: MouseEvent): boolean {
  if (event.button !== 0) return false
  return !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
}

/**
 * The body cell an event landed in, as this grid's own — or `undefined`.
 *
 * `root` is the grid's `<table>`. A second table in a detail row bubbles every
 * event through the outer `<table>`, and a row id that collides between the two
 * would be acted on by the wrong grid, so the cell's nearest table must be
 * `root`. The row must lie inside `root` as well: without that, a row-less cell
 * of a nested table's footer could borrow an ancestor row of the outer table.
 *
 * `rowKey` is the raw `data-row-id` attribute; the empty string stays a key.
 * A pure DOM read, no state.
 */
export function resolveCellTarget(
  target: EventTarget | null,
  root: HTMLElement,
): { rowKey: string; columnId: string; cell: HTMLElement } | undefined {
  if (!(target instanceof Element)) return undefined
  const cell = target.closest<HTMLElement>('.vt-td[data-column]')
  if (!cell || cell.closest('table') !== root) return undefined
  const columnId = cell.getAttribute('data-column')
  if (!columnId) return undefined
  const row = cell.closest('.vt-tr')
  if (!row || !root.contains(row)) return undefined
  const rowKey = row.getAttribute('data-row-id')
  if (rowKey === null) return undefined
  return { rowKey, columnId, cell }
}

/**
 * Elements inside a header cell that own the click that lands on them.
 *
 * Not `INTERACTIVE_SELECTOR`: a header also holds the resize separator, a
 * `[role="button"]` a caller's slot may render, and the `.vt-filter` popover
 * root. `.vt-filter` is a root rather than a control, but its panel is full of
 * inputs and labels and sits inside the cell. `TableHeaderCell` and
 * `TableHeaderGroupCell` both read this, so a control type added here stops
 * both from sorting or folding on its click.
 */
export const HEADER_CONTROL_SELECTOR =
  'button, a, input, select, textarea, label, [role="separator"], [role="button"], .vt-filter'

/**
 * Elements a keystroke inside belongs to the text being typed, not to the cell
 * around it. On macOS Option+Arrow is word navigation in an input, so a header
 * shortcut on Alt+Arrow must leave it alone.
 */
export const TEXT_ENTRY_SELECTOR = 'input, textarea, select, [contenteditable]'

/**
 * Where a press began, so a drag that ends over a header cell does not also
 * read as a click on it. `dnd.dragging` is already false by the time `click`
 * fires, and selecting a label by dragging is a gesture too, so the position
 * has to be remembered rather than asked for. Past `slop` pixels on either axis
 * the gesture was a drag, whatever it ended up doing.
 *
 * `moved` answers once and forgets, so a click with no press of its own (a
 * keyboard activation) is never judged by a stale one.
 */
export function createPressTracker(slop = 4): {
  press(event: PointerEvent): void
  moved(event: MouseEvent): boolean
} {
  let pressedAt: { x: number; y: number } | undefined
  return {
    press(event) {
      pressedAt = { x: event.clientX, y: event.clientY }
    },
    moved(event) {
      const from = pressedAt
      pressedAt = undefined
      if (!from) return false
      return Math.abs(event.clientX - from.x) > slop || Math.abs(event.clientY - from.y) > slop
    },
  }
}

/** Whether a click inside a header cell came from a control that owns it. */
export function isHeaderControl(target: EventTarget | null): boolean {
  return !!(target as Element | null)?.closest?.(HEADER_CONTROL_SELECTOR)
}

/**
 * Whether the component's caller bound an `update:selectedRows` listener, in either spelling.
 *
 * Read from the vnode rather than from `attrs`, which a declared emit never
 * reaches; both spellings, because a render function may write either. The one
 * place to change when the event is renamed. Not cached by the callers: the
 * vnode is replaced on re-render rather than mutated reactively.
 */
export function listensForSelectedRows(instance: ComponentInternalInstance | null): boolean {
  const props = instance?.vnode.props
  return Boolean(props?.['onUpdate:selectedRows'] ?? props?.['onUpdate:selected-rows'])
}
