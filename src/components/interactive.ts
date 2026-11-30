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
 */
export const INTERACTIVE_SELECTOR = 'button, input, select, textarea, a, label, [contenteditable]'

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
