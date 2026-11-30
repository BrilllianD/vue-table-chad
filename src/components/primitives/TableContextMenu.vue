<script setup lang="ts" generic="TRow extends Record<string, unknown>">
/**
 * The right-click menu over a cell or a header cell.
 *
 * Five actions, each one call into state the table already owns: filter by the
 * cell's value, sort either way, group by the column, hide it, copy the cell.
 * This component decides only *which* of them to show and what to call them —
 * every mutation is `TableState` or `useColumns`, so there is no second way to
 * filter a column and nothing here to keep in step with the filter panel.
 *
 * **Requires a `<TableRoot>` above it**, the fourth primitive that does. It
 * reads the whole column, filter and grouping model rather than taking it as
 * props, exactly like `ColumnVisibilityMenu`, `RowGroupMenu` and
 * `ActiveFilters`: the alternative is a prop per mutator, which is the model
 * again, spelled out by hand at every call site.
 */
import { computed, mergeProps, nextTick, ref, watch } from 'vue'
import { requireTableContext, useTableLabels } from '../../core/context'
import { usePortalAttrs, usePortalStyle } from './portalTheme'
import { valuesFilter } from '../../core/filters/model'
import { isBlank, toFilterValue } from '../../core/utils/values'
import type { ColumnDataType, ResolvedColumn, RowId } from '../../core/types'
import { closeOnEscape, returnFocus, useMenuDismiss } from './useMenuDismiss'
import { usePopoverPosition } from './usePopoverPosition'

/*
  The root is a `<Teleport>`, which has no element for a fallthrough attribute to land on, so
  they go to the panel by hand; `mergeProps` keeps `vt-portal` beside a caller's `class`.
*/
defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    /** Whether the panel is up. Owned by the caller, so one menu serves every cell. */
    open?: boolean
    /**
     * The `<td>` or `<th>` the gesture landed on. The panel hangs off its
     * bottom-left corner, which is where a menu opened by either route — the
     * pointer or `Shift`+`F10` — belongs: the keyboard has no pointer to open
     * under, and a menu that moved depending on which one was used would be
     * two behaviours wearing one name.
     */
    anchor?: HTMLElement | null
    /** The column the gesture was on. */
    columnId: string
    /**
     * The row, or nothing for a header cell.
     *
     * Absent, the two value-dependent items — filter by this value, and copy —
     * are not rendered at all. A header has no cell to read, and an item that
     * could not say what it would do is worse than one that is not there.
     */
    rowId?: RowId
    /**
     * Teleport the panel to `<body>`. On by default, so no ancestor's
     * `overflow` — the scroll box, a `<td>` — can clip it.
     */
    teleport?: boolean
  }>(),
  { open: false, anchor: null, teleport: true },
)

const emit = defineEmits<{ 'update:open': [open: boolean] }>()

const context = requireTableContext<TRow>('TableContextMenu')
const labels = useTableLabels()


/** Named apart from the `teleport` prop so the template cannot confuse them. */
const teleported = computed(() => props.teleport)

const panel = ref<HTMLElement | null>(null)

/**
 * The open state as a `Ref`, because `useMenuDismiss` writes to it.
 *
 * Writes travel back out as `update:open` rather than being kept here: the
 * caller decides which cell the menu is on, so it has to hear about a dismissal
 * to stop pointing at one.
 */
const open = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
})
const portalStyle = usePortalStyle(() => open.value && teleported.value)
const portalAttrs = usePortalAttrs(() => teleported.value)

const anchorRef = computed(() => props.anchor)

const MENU_WIDTH = 220

/*
  Bottom-left of the clicked cell. `align: 'start'` is the whole difference from
  the filter panel, which right-aligns to its trigger the way Excel does: a menu
  reads left to right from the corner it was opened at, and a right-aligned one
  would drift away from the cell on a wide column.
*/
const { style: panelStyle, update: updatePosition } = usePopoverPosition({
  root: anchorRef,
  panel,
  open,
  enabled: teleported,
  width: MENU_WIDTH,
  align: 'start',
  onAnchorLost: () => close(false),
})

const column = computed<ResolvedColumn<TRow> | undefined>(() =>
  context.columns.all.value.find((candidate) => candidate.id === props.columnId),
)

/**
 * The row the menu was opened on, by id.
 *
 * Compared as strings because the preset now hands a real id, but a hand-built
 * table with no cell cursor still hands `TableGrid`'s DOM string, where a
 * numeric key comes back as `'7'`; the textual comparison takes both forms. A
 * strict `getRowId` may throw for an id-less row, which `DataTable` never sends
 * but a mixed or hand-built table might, so one such candidate reads as "no id"
 * instead of breaking the lookup.
 */
function idOf(candidate: TRow): string | undefined {
  try {
    return String(context.getRowId(candidate))
  } catch {
    return undefined
  }
}

const row = computed<TRow | undefined>(() => {
  if (props.rowId === undefined) return undefined
  const key = String(props.rowId)
  return context.rows.value.find((candidate) => idOf(candidate) === key)
})

const state = context.state

/**
 * One stroke or fill of an icon, as path data on a 16x16 grid.
 *
 * Paths rather than a glyph, and inline rather than an icon dependency: the
 * sort arrows a font could supply have no funnel, no eye and no clipboard
 * beside them, and a menu that mixed a drawn funnel with a text arrow would
 * line up at neither the baseline nor the box. `ColumnFilterPopover` already
 * draws its trigger this way, and the funnel below is that same path — the item
 * that filters a column shows the mark the header's own filter button shows.
 */
interface IconPart {
  d: string
  /** Stroked instead of filled, for the shapes an outline says better. */
  outline?: boolean
}

/** One menu item: what it says, what it draws, whether it can be pressed, and the one call it makes. */
interface MenuItem {
  id: string
  label: string
  icon: IconPart[]
  disabled?: boolean
  run: () => void
}

const ICON_FILTER: IconPart[] = [{ d: 'M1 2h14l-5.5 6.5V14L6.5 12V8.5L1 2z' }]
const ICON_SORT_ASC: IconPart[] = [{ d: 'M8 2.6l3.6 3.9H9.2V13.4H6.8V6.5H4.4L8 2.6z' }]
const ICON_SORT_DESC: IconPart[] = [{ d: 'M8 13.4l-3.6-3.9h2.4V2.6h2.4v6.9h2.4L8 13.4z' }]

/*
  The grouping pair reads as what the press would produce, not as what is on
  screen: indented rows under a band for grouping, flat rows for ungrouping.
  That is the same rule the label follows — one item, two wordings — so the mark
  and the words cannot end up describing different halves of the toggle.
*/
const ICON_GROUP: IconPart[] = [
  { d: 'M2 3h12v2.2H2z' },
  { d: 'M5 6.9h9v2.2H5z' },
  { d: 'M5 10.8h9V13H5z' },
]
const ICON_UNGROUP: IconPart[] = [
  { d: 'M2 3h12v2.2H2z' },
  { d: 'M2 6.9h12v2.2H2z' },
  { d: 'M2 10.8h12V13H2z' },
]

const ICON_HIDE: IconPart[] = [
  { d: 'M1.6 8S4 4.2 8 4.2 14.4 8 14.4 8 12 11.8 8 11.8 1.6 8 1.6 8z', outline: true },
  { d: 'M8 6.4a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2z' },
  { d: 'M3.2 12.8L12.8 3.2', outline: true },
]

const ICON_COPY: IconPart[] = [
  { d: 'M5.6 5.6h7.2v7.8H5.6z', outline: true },
  { d: 'M10.4 3.4H3.2v7.8', outline: true },
]

/**
 * Narrow the column to the value under the cursor.
 *
 * The *raw* value through `toFilterValue`, not the formatted text: a values
 * filter matches what `filterRows` compares, and a formatted date would match
 * nothing. A blank cell filters to blanks, which is the same checkbox the
 * filter panel calls "(Blanks)".
 */
function filterByValue(): void {
  const target = column.value
  const currentRow = row.value
  if (!target || !currentRow) return
  const value = context.getCellValue(currentRow, target)
  const type: ColumnDataType = target.type ?? 'text'
  state.setFilter(
    props.columnId,
    isBlank(value) ? valuesFilter([], true) : valuesFilter([toFilterValue(value, type)]),
  )
}

/**
 * The cell's **displayed** text on the clipboard, which is what the grid's own
 * `Ctrl`/`Cmd`+`C` writes.
 *
 * `navigator.clipboard` rather than `DataTable`'s copy handler: that one writes
 * through a native `ClipboardEvent`'s `clipboardData`, and a menu click has no
 * such event to write into. The text is the same either way, so the two
 * gestures cannot disagree about what copying a cell means.
 */
function copyCell(): void {
  const target = column.value
  const currentRow = row.value
  if (!target || !currentRow) return
  // The menu is already closing and has nowhere to report a refusal into (a denied permission, an
  // unfocused document); an unhandled rejection is the one outcome that is certainly wrong.
  void navigator.clipboard?.writeText(context.getCellText(currentRow, target)).catch(() => {})
}

const items = computed<MenuItem[]>(() => {
  const target = column.value
  if (!target) return []
  const result: MenuItem[] = []

  // The two that need a cell to read. A header cell has none, and says so by
  // leaving them out rather than by disabling them.
  if (row.value) {
    result.push({
      id: 'filter',
      label: labels.value.filterByValue,
      icon: ICON_FILTER,
      disabled: target.filterable === false,
      run: filterByValue,
    })
  }

  result.push(
    {
      id: 'sort-asc',
      label: labels.value.sortAscending,
      icon: ICON_SORT_ASC,
      disabled: target.sortable === false,
      run: () => state.setSort(props.columnId, 'asc'),
    },
    {
      id: 'sort-desc',
      label: labels.value.sortDescending,
      icon: ICON_SORT_DESC,
      disabled: target.sortable === false,
      run: () => state.setSort(props.columnId, 'desc'),
    },
    {
      id: 'group',
      // One item, two wordings: the gesture is a toggle, and a second item that
      // was only ever live when the first was dead would read as a menu that
      // cannot make up its mind.
      label: state.isGrouped(props.columnId)
        ? labels.value.stopGroupingByThisColumn
        : labels.value.groupByThisColumn,
      icon: state.isGrouped(props.columnId) ? ICON_UNGROUP : ICON_GROUP,
      disabled: target.groupable === false,
      run: () => state.toggleGroup(props.columnId),
    },
    {
      id: 'hide',
      label: labels.value.hideColumn,
      icon: ICON_HIDE,
      disabled: target.hideable === false,
      run: () => context.columns.toggleVisibility(props.columnId, false),
    },
  )

  if (row.value) {
    result.push({ id: 'copy', label: labels.value.copyCell, icon: ICON_COPY, run: copyCell })
  }

  return result
})

/**
 * `focusAnchor` is for the keyboard paths: the anchor is read before the write because the
 * caller's `update:open` handler (`DataTable`) clears it in the same turn. A close that has lost
 * its anchor (scrolled away, column hidden) passes `false`.
 */
function close(focusAnchor = true): void {
  const anchor = props.anchor
  open.value = false
  if (focusAnchor) returnFocus(anchor)
}

function activate(item: MenuItem): void {
  if (item.disabled) return
  item.run()
  close()
}

function contains(node: Node): boolean {
  return Boolean(panel.value?.contains(node))
}

// The root and the teleported panel both need it: a key pressed in the panel bubbles through
// <body>, not through the root.
function onEscape(event: KeyboardEvent): void {
  const anchor = props.anchor
  if (closeOnEscape(event, open)) returnFocus(anchor)
}

const onFocusOut = useMenuDismiss(open, contains)

/** The items as elements, in document order — what the arrow keys walk. */
function itemButtons(): HTMLElement[] {
  const buttons = panel.value?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
  return buttons ? [...buttons] : []
}

/**
 * `↑`/`↓` move the focus, and wrap.
 *
 * Wrapping is what a menu does and a grid does not: there is no "further down"
 * to ask for here, so the press that would fall off the end has only one useful
 * meaning left.
 */
function onKeydown(event: KeyboardEvent): void {
  const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (delta === 0) return
  const buttons = itemButtons()
  if (buttons.length === 0) return
  event.preventDefault()
  const index = buttons.indexOf(document.activeElement as HTMLElement)
  const next = index === -1 ? 0 : (index + delta + buttons.length) % buttons.length
  buttons[next]?.focus()
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    updatePosition()
    void nextTick(() => {
      // Again now that the panel has a measurable height, so the flip decision
      // is made against its real size rather than against zero.
      updatePosition()
      // The focus is what makes Esc and the arrow keys reach the panel at all —
      // opened by `Shift`+`F10`, the caret is still on the cell otherwise.
      itemButtons()[0]?.focus()
    })
  },
  // Immediate, because a caller may mount this already open — `DataTable` does
  // not, but a hand-assembled table that renders it only while a menu is up
  // would otherwise get a panel nobody positioned and nobody focused.
  { immediate: true },
)

/*
  A menu anchored to a column that was just hidden (or removed) is a menu
  pointing at nothing, and hiding the column the menu is on is one press of its
  own items, so this watcher closes it. A cell that scrolled away is the other
  case, covered by `onAnchorLost` on the position. Neither moves focus: the
  anchor is gone or about to be.
*/
watch(
  () => !column.value || !column.value.visible,
  (gone) => {
    if (gone) close(false)
  },
)
</script>

<template>
  <Teleport to="body" :disabled="!teleported">
    <div
      v-if="open"
      ref="panel"
      class="vt-context-menu"
      v-bind="mergeProps({ ...portalAttrs }, $attrs)"
      :style="[panelStyle, portalStyle]"
      role="menu"
      :aria-label="labels.contextMenu"
      @focusout="onFocusOut"
      @keydown.esc="onEscape"
      @keydown="onKeydown"
    >
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="vt-context-item"
        role="menuitem"
        :disabled="item.disabled"
        :data-action="item.id"
        @click="activate(item)"
      >
        <svg class="vt-context-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path
            v-for="(part, index) in item.icon"
            :key="index"
            :d="part.d"
            :fill="part.outline ? 'none' : 'currentColor'"
            :stroke="part.outline ? 'currentColor' : 'none'"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span class="vt-context-label">{{ item.label }}</span>
      </button>

      <!--
        A consumer's own items, after the built-ins and inside the same panel so
        they share the dismissal, the arrow keys and the theme. `close` is given
        rather than assumed: an item that opens a dialog of its own decides for
        itself when the menu is done.

        The icon gutter is reserved by `.vt-context-item` itself rather than by
        the icon, so an item of yours with no `.vt-context-icon` in it still
        lines its text up with the built-in five instead of hanging left.
      -->
      <slot v-bind="{ columnId, rowId, close: () => close() }" />
    </div>
  </Teleport>
</template>
