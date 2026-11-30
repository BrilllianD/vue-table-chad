<script setup lang="ts">
/**
 * Pointer and keyboard column resizing, exposed as a `separator` role so it
 * is reachable without a mouse.
 *
 * Uses pointer capture so the drag keeps tracking even when the cursor leaves
 * the handle — without it, a fast drag drops the column mid-resize.
 */
import { computed, ref } from 'vue'
import { useTableContext, useTableLabels } from '../../core/context'

const props = defineProps<{
  columnId: string
  /**
   * The column's current width, when the caller knows it. Left off — which is
   * what a column taking the leftover space has to do — the drag starts from
   * the header cell's measured width instead.
   */
  width?: number
  /**
   * The floor the handle clamps to. Inside a table it narrows the column's own
   * `minWidth`: the larger of the two applies.
   */
  minWidth?: number
  /**
   * The ceiling the handle clamps to. Inside a table it narrows the column's own
   * `maxWidth`: the smaller of the two applies.
   */
  maxWidth?: number
}>()

const emit = defineEmits<{
  /** A drag or key press set the column to this width: the one the layout stored when there is a table. */
  resize: [columnId: string, width: number]
  /**
   * A double-click asked for the column's own width back; fires with or without a context, flex
   * columns included. Standalone it is all a double-click does: there is no layout to read the
   * restored width from, so no `resize` follows it.
   */
  reset: [columnId: string]
}>()

const context = useTableContext()
const labels = useTableLabels()
const dragging = ref(false)

const column = computed(() =>
  context?.columns.all.value.find((candidate) => candidate.id === props.columnId),
)
// 60 mirrors MIN_WIDTH in core/useColumns.ts, the floor `setWidth` applies.
// A prop only ever narrows the column's own bounds, so `apply` clamps to the
// same numbers `aria-valuemin` and `aria-valuemax` announce.
const min = computed(() =>
  column.value
    ? Math.max(props.minWidth ?? 0, column.value.minWidth ?? 60)
    : (props.minWidth ?? 60),
)
const max = computed(() => {
  const bounds = [props.maxWidth, column.value?.maxWidth].filter((n) => n !== undefined)
  return bounds.length > 0 ? Math.min(...bounds) : undefined
})
// ARIA requires a value on a focusable separator. A flex column has no
// resolved width, so it has none to announce.
const valueNow = computed(() => {
  const width = props.width ?? column.value?.resolvedWidth
  return typeof width === 'number' ? Math.round(width) : undefined
})

let startX = 0
let startWidth = 0

/**
 * Where a gesture starts from: the declared width, or the width on screen.
 *
 * A flex column has no width of its own, so there is nothing to hand down and a
 * constant would make the first drag jump. The handle lives inside the `<th>`
 * it resizes, so the fallback is one rect read on one element, on a gesture
 * that is about to read the pointer anyway.
 */
function widthAt(target: EventTarget | null): number {
  if (typeof props.width === 'number') return props.width
  const cell = (target as HTMLElement | null)?.closest('th')
  return cell?.getBoundingClientRect().width ?? 0
}

function apply(width: number): void {
  // Emit what was stored, not what was asked for: `setWidth` rounds and clamps
  // to both bounds, and a caller mirroring widths must agree with the layout.
  let next = Math.min(Math.max(Math.round(width), min.value), max.value ?? Infinity)
  if (context) {
    context.columns.setWidth(props.columnId, next)
    const stored = context.columns.layout.value.widths[props.columnId]
    if (typeof stored === 'number') next = stored
  }
  emit('resize', props.columnId, next)
}

function onPointerDown(event: PointerEvent): void {
  event.preventDefault()
  event.stopPropagation()
  dragging.value = true
  startX = event.clientX
  startWidth = widthAt(event.currentTarget)
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent): void {
  if (!dragging.value) return
  // No button held means the release happened where this element never heard it.
  if ((event.buttons & 1) === 0) {
    dragging.value = false
    return
  }
  apply(startWidth + (event.clientX - startX))
}

function onPointerUp(event: PointerEvent): void {
  if (!dragging.value) return
  dragging.value = false
  ;(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
}

/**
 * Capture lost without a pointerup (window blur mid-drag, the element
 * re-parented, another element taking capture): the drag is over. Capture is
 * already gone, so there is nothing to release.
 */
function onLostCapture(): void {
  dragging.value = false
}

/**
 * Double-click puts the column back to the width it declared — or to the
 * default when it declared none.
 *
 * Clearing the stored width rather than writing one: a number written here
 * would be a number the column never asked for, and it would leave the column
 * with no way back to its own. The emit is the second half of it — a caller
 * mirroring widths into a store of its own hears about a drag and has to hear
 * about this the same way, or the two quietly disagree. Standalone and flex
 * callers have no width to hear, so `reset` is what they get, always.
 */
function onDoubleClick(): void {
  context?.columns.resetWidth(props.columnId)
  emit('reset', props.columnId)
  const restored = column.value
  if (restored?.resolvedWidth !== undefined) emit('resize', props.columnId, restored.resolvedWidth)
}

/** Keyboard resizing, so this is not mouse-only. */
function onKeydown(event: KeyboardEvent): void {
  const step = event.shiftKey ? 40 : 10
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  // The handle owns every arrow that reaches it: one key, one action. Letting
  // Alt+Arrow bubble would also reorder the `<th>` it sits in.
  event.stopPropagation()
  if (event.altKey || event.ctrlKey || event.metaKey) {
    // Alt+Left is browser history back; on the handle it does nothing.
    if (event.altKey) event.preventDefault()
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    apply(widthAt(event.currentTarget) - step)
  } else {
    event.preventDefault()
    apply(widthAt(event.currentTarget) + step)
  }
}
</script>

<template>
  <span
    class="vt-resize"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="labels.resizeColumn(column?.header ?? columnId)"
    :aria-valuenow="valueNow"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :data-dragging="dragging || undefined"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @lostpointercapture="onLostCapture"
    @keydown="onKeydown"
    @dblclick.stop="onDoubleClick"
  />
</template>
