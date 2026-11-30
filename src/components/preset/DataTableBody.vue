<script setup lang="ts" generic="TRow extends Record<string, unknown>">
/**
 * The preset's `<tbody>`: the message rows, the group bands, the data rows, and
 * everything about editing a cell inside one.
 *
 * The editing helpers live here rather than in `DataTable` because this is the
 * only place that calls them — they are all "this row, this cell", and a shell
 * that also owns them is a shell you have to read to understand a cell.
 * `DataTable` keeps what the shell is actually about: the scroll geometry, the
 * toolbar, the header and footer, the pager.
 *
 * Internal to the preset — not exported, not a primitive. It renders a
 * `<tbody>` as its root, so it must stay a direct child of `TableGrid`'s
 * `<table>`.
 *
 * Every slot it renders belongs to `DataTable`'s public API, so `DataTable`
 * forwards them down wholesale. Two of them — `cell:<id>` and `editor:<id>` —
 * carry a column id in the name, which is why that forwarding is a generic
 * `v-for` over the slots rather than a list of names. `cell:<id>` gets the row's
 * `index` as `TableRow`'s own cell slot does.
 */
import { computed, nextTick, normalizeClass, ref, watch } from 'vue'
import CellEditor from '../primitives/CellEditor.vue'
import VirtualBody from '../primitives/VirtualBody.vue'
import TableRow from '../primitives/TableRow.vue'
import TableGroupRow from '../primitives/TableGroupRow.vue'
import TableDetailRow from '../primitives/TableDetailRow.vue'
import SelectionCheckbox from '../primitives/SelectionCheckbox.vue'
import { INTERACTIVE_SELECTOR, hitsInteractiveWithin, isPlainLeftClick } from '../interactive'
import { useTableLabels } from '../../core/context'
import type {
  DataSource,
  DisplayRow,
  FilterValue,
  ResolvedColumn,
  RowId,
} from '../../core/types'
import type { UseRowSelection } from '../../core/useRowSelection'
import type { UseRowEditing } from '../../core/useRowEditing'
import type { UseCellCursor } from '../../core/useCellCursor'
import type { UseRowExpansion } from '../../core/useRowExpansion'
import { withDetailRows } from '../../core/expansion'
import type { CellPosition, CursorMove } from '../../core/cellCursor'

const props = defineProps<{
  columns: ResolvedColumn<TRow>[]
  /** The source's page, for the "nothing matched" test. */
  rows: TRow[]
  /**
   * The same rows with group headers folded in. The detail panels are folded in
   * here rather than upstream, so the grouping composable stays ignorant of
   * which rows are open.
   */
  displayRows: DisplayRow<TRow>[]
  /** Which rows have a detail panel open, or `undefined` when none can. */
  expansion: UseRowExpansion<TRow> | undefined
  source: DataSource<TRow>
  loading: boolean
  error: unknown
  selection: UseRowSelection<TRow> | undefined
  cursor: UseCellCursor<TRow> | undefined
  /**
   * The column the pointer is in. Passed straight through to every rendered
   * row: `DataTable` owns the state and the listeners that write it.
   */
  hoverColumnId: string | undefined
  editing: UseRowEditing<TRow> | undefined
  rowKey: (row: TRow, index: number) => RowId
  /**
   * Whether the table answers a right-click, which is what makes every row
   * carry `data-row-id`.
   *
   * Without a `cursor` a row emits no id at all — the grid is the only thing
   * that reads one, and it only reads one when it is driving a cursor. The
   * context menu is the second reader, and it works with no cursor at all: a
   * pointer always knows which cell it is over. So the id is written when
   * either asks for it, and for neither otherwise.
   */
  contextMenu: boolean
  /**
   * Whether the leading narrow column exists at all; computed once in
   * `DataTable`, which hands the same value to the header and footer.
   *
   * One column for both features rather than one each: the checkbox and the
   * disclosure toggle are both "this row, not its data", and a second narrow
   * column would cost every table that turns both on a column of whitespace.
   */
  leadingColumn: boolean
  selectable: boolean
  /** See DataTable. */
  showDetailToggle: boolean
  /** Shift- and Ctrl/Cmd-click on the row itself, not just on its checkbox. */
  rowClickSelect: boolean
  /** Normalised to a string by `rowClassFor`, see `DataTable`. */
  rowClass?:
    | string
    | string[]
    | Record<string, boolean>
    | ((row: TRow) => string | string[] | Record<string, boolean> | undefined)
  /**
   * Row mode against cell mode. Passed rather than derived: `DataTable` needs
   * it too, for the header and the footer, and one computed in two files is one
   * more thing that can drift.
   */
  rowMode: boolean
  /**
   * The cell whose editor was opened by typing or by a paste, if any. Its
   * control keeps the caret past the seeded text instead of selecting it —
   * `DataTable` says why it is passed down rather than kept in the draft.
   */
  seededCell: CellPosition | null
  /**
   * The cell whose editor a pointer opened, if any. Its dropdown opens its list
   * with itself — `DataTable` says why a click and a key part company here.
   */
  pointerCell: CellPosition | null
  actionsColumn: boolean
  /** Leading and trailing cells, for the rows that have to span them all. */
  extraColumns: number
  emptyMessage: string
  /**
   * Renders only the rows the viewport can show. Off, every display row is
   * rendered and the `<tbody>` is exactly what it always was.
   */
  virtual: boolean
  /** The height one row is laid out at, which windowing has to agree with. */
  rowHeight: number
  /** Rows kept beyond each edge of the viewport. */
  overscan?: number
  /** Measure each rendered row rather than trusting `rowHeight`. */
  measureRows?: boolean
  /** How close to the end of the list the window must come for `endReached`. */
  endThreshold?: number
  /**
   * How many header rows sit above the body, so a windowed row can number
   * itself over the whole table. `undefined` means "do not number" — which is
   * the right answer when every row is rendered.
   */
  headerRowCount?: number
  /** The element that scrolls. `null` until `DataTable`'s template ref lands. */
  scrollParent: HTMLElement | null
}>()

const emit = defineEmits<{
  rowClick: [row: TRow, event: MouseEvent]
  /**
   * A body row was double-clicked. Not fired for a double click on a control inside
   * the row or on an editable cell (see `onRowDblclick`). Not `event.detail === 2`
   * on `rowClick`: that fires after the second click's selection already ran and
   * cannot be told apart from a slow pair.
   */
  rowDblclick: [row: TRow, event: MouseEvent]
  /** A row reached the server. Carries the row as it now stands. */
  rowSaved: [row: TRow]
  rowSaveError: [row: TRow, error: unknown]
  /** The window reached the end of the list — an infinite source's cue. */
  endReached: []
  /**
   * Which rows the window actually rendered.
   *
   * Travels up because the cursor's roving tabindex has to land on a cell that
   * exists, and only the body knows which rows those are. Ungrouped or not,
   * windowed or not, it is always "what a Tab can reach".
   */
  'update:renderedRowIds': [ids: RowId[]]
}>()

const labels = useTableLabels()

/**
 * What `VirtualBody` exposes, spelled out.
 *
 * `InstanceType<typeof VirtualBody>` does not work on a generic SFC — the
 * component is a function with a type parameter rather than a constructor —
 * and the two members below are all this component asks of it.
 */
interface VirtualBodyView {
  start: number
  end: number
  scrollToIndex: (index: number) => boolean
}

const body = ref<VirtualBodyView | null>(null)

/**
 * The display list with a `detail` line after every open row.
 *
 * Everything downstream counts *this* list: the window, the spacers, the
 * row-index map and the `v-for`. Handing `VirtualBody` a list that did not
 * include the panels while the `v-for` rendered them anyway is exactly what
 * makes `measureRows` give up — it compares the rows it finds against the items
 * it handed out.
 *
 * `withDetailRows` returns its input by reference when nothing is open, so a
 * table with every panel shut re-renders nothing through this.
 */
const items = computed<DisplayRow<TRow>[]>(() => {
  const expansion = props.expansion
  if (!expansion) return props.displayRows
  return withDetailRows(props.displayRows, expansion.isExpanded)
})

/**
 * A display row's identity — the same string the `v-for` below keys on.
 *
 * `VirtualBody` uses it to keep the scroll offset pointing at the row it
 * pointed at before the list changed, which is what makes collapsing a band
 * while scrolled deep land somewhere the user recognises: the band's own header
 * row, since every row it was holding has just left the list.
 *
 * A panel is keyed apart from the row it belongs to. Sharing a key would make
 * the scroll anchor unable to tell the pair apart, and would let Vue patch one
 * into the other.
 */
function displayRowKey(item: DisplayRow<TRow>, _index: number): unknown {
  if (item.kind === 'group') return `group:${item.group.key}`
  const key = props.rowKey(item.row, item.index)
  return item.kind === 'detail' ? `detail:${key}` : key
}

/**
 * The window, as row identities, reported upwards whenever it moves.
 *
 * Only under a cursor: nothing else reads it, and asking every row in the
 * window for an id would make a read-only table pay for a feature it did not
 * turn on — `getRowId` throws for a row with no `id`, so it would be worse
 * than a waste.
 *
 * Read off `VirtualBody`'s exposed range rather than out of its slot, because
 * a slot is a render and this is a side effect: emitting from inside one would
 * write during the parent's own render pass.
 */
watch(
  () => {
    const view = body.value
    if (!props.cursor || !view) return undefined
    return [view.start, view.end, items.value] as const
  },
  (window) => {
    const cursor = props.cursor
    if (!window || !cursor) return
    const [start, end, rows] = window
    const ids: RowId[] = []
    for (let index = start; index < end; index += 1) {
      const item = rows[index]
      if (item?.kind === 'row') ids.push(cursor.getRowId(item.row))
    }
    emit('update:renderedRowIds', ids)
  },
  { flush: 'post', immediate: true },
)

/**
 * Where each row sits in the display list, for finding the cursor's row when
 * the window has evicted it.
 *
 * `cursor.rowOffset` is the wrong number here: it counts data rows, and the
 * window counts display rows, so a table with group headers in it would scroll
 * to the wrong place by however many bands are above.
 *
 * Built only when there is something to look up with — a virtual table with a
 * cursor. At 100k rows this is a map the size of the dataset, and no table
 * without both needs it at all.
 */
const rowIndexById = computed(() => {
  const map = new Map<RowId, number>()
  const cursor = props.cursor
  if (!props.virtual || !cursor) return map
  const rows = items.value
  for (let index = 0; index < rows.length; index += 1) {
    const item = rows[index]!
    if (item.kind === 'row') map.set(cursor.getRowId(item.row), index)
  }
  return map
})

/*
 * The cursor bridge.
 *
 * A cursor position is an identity, so moving it onto a row the window has
 * evicted is legal and does exactly the right thing to the model — but
 * `TableGrid` focuses by querying the DOM for `[data-row-id]`, and an evicted
 * row is not there to find, so the ring would walk off screen invisibly.
 *
 * So: scroll the window to it, then ask for focus again. Asking again rather
 * than reaching for `focusCursorCell` keeps this ignorant of how focus is
 * done; `requestFocus` is the same call every other mover here makes.
 *
 * `scrollToIndex` returning `false` — already rendered, or nothing to scroll —
 * is what stops this asking forever.
 */
watch(
  () => (props.cursor ? props.cursor.focusRequests.value : 0),
  () => {
    const cursor = props.cursor
    if (!props.virtual || !cursor) return
    const rowId = cursor.position.value?.rowId
    if (rowId === undefined) return
    const index = rowIndexById.value.get(rowId)
    if (index === undefined) return
    if (!body.value?.scrollToIndex(index)) return
    void nextTick(() => cursor.requestFocus())
  },
  { flush: 'post' },
)

function canEdit(row: TRow, column: ResolvedColumn<TRow>): boolean {
  return props.editing?.isEditable(row, column) ?? false
}

/** Whether *this* cell is the one showing an editor right now. */
function editorOpen(row: TRow, column: ResolvedColumn<TRow>): boolean {
  const session = props.editing
  if (!session) return false
  return session.isEditing(session.getRowId(row), column.id) && canEdit(row, column)
}

/**
 * The message this cell should carry: its own, or the row's when this is the
 * cell the user was last in.
 *
 * A row-level failure has nowhere of its own to go in cell mode — there is no
 * actions column to hold it — so it lands on the cell that caused it rather
 * than disappearing.
 */
function cellError(row: TRow, column: ResolvedColumn<TRow>): string | null {
  const session = props.editing
  if (!session) return null
  const id = session.getRowId(row)
  const field = session.errorFor(id, column.id)
  if (field) return field
  return session.stateFor(id)?.activeColumnId === column.id ? session.errorFor(id) : null
}

/**
 * Whether this cell's draft was seeded — by typing over a closed cell, or by a
 * paste — rather than opened on the value that was already there.
 *
 * Two editor props are built on it and neither is the other's inverse, which is
 * why it is its own function.
 */
function isSeeded(row: TRow, column: ResolvedColumn<TRow>): boolean {
  return isAt(props.seededCell, row, column)
}

/** Whether this cell's editor was opened by a pointer rather than by a key. */
function openedByPointer(row: TRow, column: ResolvedColumn<TRow>): boolean {
  return isAt(props.pointerCell, row, column)
}

function isAt(position: CellPosition | null, row: TRow, column: ResolvedColumn<TRow>): boolean {
  if (!position || !props.editing) return false
  return position.rowId === props.editing.getRowId(row) && position.columnId === column.id
}

/**
 * Whether this cell's dropdown should open its list as it renders.
 *
 * Only to protect the cursor's arrows, so only where there are arrows to
 * protect: with no cursor over the table nothing is competing for them and the
 * control behaves as it does on a page. A cell opened by typing opens its list
 * too — the character has already picked an option and the list is what shows
 * which — and so does one opened by a click, which is not a gesture the cursor
 * has any claim on.
 */
function openOnFocus(row: TRow, column: ResolvedColumn<TRow>): boolean {
  if (!props.cursor) return true
  return isSeeded(row, column) || openedByPointer(row, column)
}

/**
 * Whether this cell's editor should open with its value selected.
 *
 * Not when the draft was seeded, since the text in the box is then what the
 * user just produced. Not in row mode either: with a whole row open at once,
 * Tab between its fields is navigation, and selecting each value on the way
 * past would put every one of them a keystroke from being replaced.
 */
function selectOnFocus(row: TRow, column: ResolvedColumn<TRow>): boolean {
  if (props.rowMode) return false
  return !isSeeded(row, column)
}

/**
 * The class for one data row, as a string.
 *
 * A string and not the raw array or object: a function returning a fresh array
 * each call would otherwise make every row's props look changed and re-render
 * it. Nothing to say gives `undefined`, so the `<tr>` stays `class="vt-tr"`.
 */
function rowClassFor(row: TRow): string | undefined {
  const value = typeof props.rowClass === 'function' ? props.rowClass(row) : props.rowClass
  return normalizeClass(value) || undefined
}

function rowState(row: TRow): 'dirty' | 'saving' | 'error' | undefined {
  const session = props.editing
  if (!session) return undefined
  const id = session.getRowId(row)
  const state = session.stateFor(id)
  if (!state) return undefined
  if (state.status === 'saving') return 'saving'
  if (state.status === 'error') return 'error'
  return session.isDirty(id) ? 'dirty' : undefined
}

/**
 * Controls a click has to be left alone by, and the selection cell above all.
 *
 * The checkbox's own click bubbles to the `<tr>`, so without this a click on it
 * would toggle the row twice and land back where it started. The rest are the
 * things rows genuinely contain: an open cell editor, row-mode Save and Cancel,
 * a link in a formatted cell. A click on one of those is a click on *it*.
 *
 * `closest` rather than a check on the target itself, because the click lands
 * on whatever is innermost — the `<span>` inside a button, the text node's
 * parent inside the label wrapping the checkbox.
 *
 */
function ownsItsClick(event: MouseEvent): boolean {
  const target = event.target
  const row = event.currentTarget
  if (!(target instanceof Element) || !(row instanceof Element)) return false
  // Bounded by the row: an ancestor the table is rendered in is not its control.
  return hitsInteractiveWithin(target, row, `${INTERACTIVE_SELECTOR}, .vt-td-selection`)
}

/**
 * A click that is about to open an editor, so it cannot also select the row.
 *
 * `TableGrid` turns a plain left click on a body cell into an `activate`, and
 * that listener is on the `<table>` — an *ancestor* of the `<tr>` this one is
 * bound to, so it runs after and cannot tell us anything in time. What it can
 * be is asked the same question of the same event, which is `isPlainLeftClick`
 * plus the wrapper the preset renders only around a cell that can be edited:
 * `.vt-cell-editable` under a cursor, and without one a `.vt-cell-trigger`
 * button that `ownsItsClick` already catches. Both are `canEdit`-gated where
 * they are rendered, so no editability test is repeated here — a read-only cell
 * has neither and selects exactly as it always did.
 *
 * The modifier test is the load-bearing half. A `Shift`-click over an editable
 * column opens nothing, so it must still extend the range; without this it
 * would be a range gesture that dies on half the table's columns.
 */
function opensEditor(event: MouseEvent): boolean {
  if (!props.editing || !isPlainLeftClick(event)) return false
  const target = event.target
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('.vt-cell-editable'))
}

/**
 * Shift-click, before the browser gets to it.
 *
 * A shift-click extends the *text* selection from wherever the caret last was,
 * which drags a blue smear across half the table on every range gesture. Only
 * that case is cancelled: an unmodified click still focuses the cell it landed
 * in, so the cell cursor behaves exactly as it did before this prop existed.
 */
function onRowMouseDown(event: MouseEvent): void {
  if (!props.rowClickSelect || !event.shiftKey) return
  if (ownsItsClick(event)) return
  event.preventDefault()
}

/**
 * `rowClick` fires first and unconditionally — it is a report of what the user
 * did, and a table that also selects on it has not stopped reporting.
 */
function onRowClick(row: TRow, event: MouseEvent): void {
  emit('rowClick', row, event)
  if (!props.rowClickSelect || !props.selection) return
  if (ownsItsClick(event) || opensEditor(event)) return
  props.selection.selectFromClick(row, event)
}

/**
 * Selects nothing. Skips the targets selection skips: a double click on a
 * control (the checkbox, a button, an open editor) or on a cell that opens an
 * editor is a double click on *it*, not on the row. Reported anyway, the
 * detail-rows recipe (`@row-dblclick` toggles the panel) would flap a panel
 * from an editor.
 */
function onRowDblclick(row: TRow, event: MouseEvent): void {
  if (ownsItsClick(event) || opensEditor(event)) return
  emit('rowDblclick', row, event)
}

/**
 * Commits one row, and says whether it was persisted — so a caller can decide
 * whether to move on.
 *
 * The guard is the load-bearing line. A row with nothing open is not a save:
 * `useRowEditing.commit` resolves `true` for it, having nothing to reject, and
 * emitting `rowSaved` off that turns a stray blur into a second "saved" for a
 * row already saved. The stray blur is not hypothetical — Enter commits, the
 * draft closes, the editor unmounts and focus moves to the next cell, so the
 * blur arrives with the draft already gone. Whether it arrives at all is
 * browser-dependent, which is the second reason the test lives here rather
 * than as a flag on the blur path: this one does not care.
 *
 * Guarding here also covers Tab, and covers clicking away from a cell some
 * other route already committed. One test instead of one per caller.
 */
async function commitRow(row: TRow): Promise<boolean> {
  const session = props.editing
  if (!session) return false
  const id = session.getRowId(row)
  if (!session.isEditing(id)) return false
  const saved = await session.commit(row)
  if (saved) emit('rowSaved', row)
  else if (session.stateFor(id)?.status === 'error') {
    emit('rowSaveError', row, session.errorFor(id))
  }
  restoreFocus(id)
  return saved
}

/**
 * Puts the caret back on the cursor cell once a save has settled.
 *
 * The editor unmounts while its row saves (`isEditable` is false during
 * `saving`), so a focused input is removed from the document and focus falls
 * to `<body>`. Only that case is repaired: focus that moved to something real
 * — the search box, say — is the user's, and a cursor that has already moved
 * off the saved row (Enter, Tab) is left where it went.
 */
function restoreFocus(id: RowId): void {
  // After the render, not before it: a failed save remounts the editor, which
  // takes the focus itself, and pulling the caret to the cell first would blur
  // that editor into a second commit.
  void nextTick(() => {
    const cursor = props.cursor
    if (!cursor || cursor.position.value?.rowId !== id) return
    const active = document.activeElement
    // Limit: a click on unfocusable page space during the save also leaves
    // `activeElement` on <body>, and the caret is pulled back all the same;
    // that click is indistinguishable here from the editor's own unmount.
    if (active && active !== document.body) return
    cursor.requestFocus()
  })
}

// `DataTable`'s paste saves through the same guard and emits as every other
// commit, rather than through a second copy of them.
defineExpose({ commitRow })

/**
 * What a closed cell shows.
 *
 * A column whose options arrive a portion at a time stores an id and knows a
 * label for it only once some portion has carried one, so the label is looked
 * up here — in the render — rather than through `format`. That is not a
 * preference: `format` is what `getCellText` calls, and `getCellText` is what
 * the global search reads, so a label landing in that cache would invalidate
 * the filter pass and re-run it over the whole dataset. Reading it here keeps
 * the whole mechanism out of the pipeline's sight.
 */
function cellText(column: ResolvedColumn<TRow>, value: unknown, text: string): string {
  return column.asyncOptions?.labelFor(value as FilterValue) ?? text
}

/**
 * Leaving a cell finishes the edit — but only in cell mode. With a whole row
 * open, moving between its fields is navigation, not a decision to save.
 *
 * The column test is what makes the blur safe now that finishing a cell can
 * open another one *in the same row*: Enter and Tab both close this draft and
 * begin the next, and the blur then arrives with a draft open again, on a
 * different column. `commitRow`'s "nothing open is not a save" guard cannot
 * see the difference — the row is editing either way — so it would commit the
 * editor that just opened, closing it a frame after it appeared. Asking
 * whether *this* cell is still the active one answers exactly that: it is not,
 * so this blur refers to a draft that is already gone.
 */
function onCellBlur(row: TRow, column: ResolvedColumn<TRow>): void {
  if (props.rowMode) return
  const session = props.editing
  if (!session) return
  if (session.stateFor(session.getRowId(row))?.activeColumnId !== column.id) return
  void commitRow(row)
}

/**
 * Tab: finish this cell, then open the next editable one along.
 *
 * A failed commit stays put rather than moving on, because moving would hide
 * the message explaining why it failed. In row mode this never runs — every
 * cell is already an editor, so Tab is left to reach the next one itself.
 */
async function moveEdit(
  row: TRow,
  column: ResolvedColumn<TRow>,
  delta: number,
  cols: ResolvedColumn<TRow>[],
): Promise<void> {
  const session = props.editing
  if (!session) return
  // Through `commitRow` rather than `session.commit` directly, so Tab inherits
  // the "a row with nothing open is not a save" guard and stops emitting
  // `rowSaved` from a second place.
  if (!(await commitRow(row))) return
  const editable = cols.filter((entry) => canEdit(row, entry))
  const index = editable.findIndex((entry) => entry.id === column.id)
  const next = editable[index + delta]
  if (next) session.begin(row, next.id)
}

/**
 * Enter or an arrow in an open editor: commit, then step the cursor if the save
 * took.
 *
 * A failed commit stays put, matching the rule `moveEdit` follows for Tab —
 * moving would scroll the message explaining the failure out from under the
 * user.
 *
 * **The destination opens too**, so a column of values is typed with Enter
 * alone, and a run of them is crossed with the arrows, rather than a keystroke
 * between each. The gesture is the same claim either way: it came out of an
 * open editor, which is the user saying they are editing, and closing the cell
 * they asked to move to would make them say it again. Only a move that starts
 * *inside* an editor does this — an arrow on a closed cell never reaches here,
 * so the table is still crossed read-only by anyone not already editing.
 *
 * A destination that cannot be edited — a read-only column, or a row the
 * session vetoes — is simply moved onto. No hunting for the next editable cell
 * beyond it: the cursor goes where the key said, the same as everywhere else,
 * and a cursor whose path depended on editability would be one nobody could
 * predict.
 */
async function commitCell(
  row: TRow,
  next: CursorMove | undefined,
  cursor: UseCellCursor<TRow> | undefined,
): Promise<void> {
  if (!(await commitRow(row))) return
  if (!next || !cursor) return
  // `false` for a move that landed nowhere — the edge of the table — and there
  // is then nothing new to open.
  if (!cursor.move(next)) return
  if (props.rowMode) return
  const session = props.editing
  const landed = cursor.position.value
  if (!session || !landed) return
  const destination = rowById(landed.rowId)
  const column = props.columns.find((entry) => entry.id === landed.columnId)
  if (!destination || !column || !canEdit(destination, column)) return
  session.begin(destination, column.id)
}

/** The rendered row a cursor position names, or `undefined` once it has scrolled out. */
function rowById(rowId: RowId): TRow | undefined {
  const getRowId = props.cursor?.getRowId
  if (!getRowId) return undefined
  for (const item of props.displayRows) {
    if (item.kind === 'row' && getRowId(item.row) === rowId) return item.row
  }
  return undefined
}

/** Escape: put the cell back, and give the cell itself the focus the editor had. */
function cancelCell(row: TRow, cursor: UseCellCursor<TRow> | undefined): void {
  props.editing?.cancel(row)
  cursor?.requestFocus()
}

</script>

<template>
  <!--
    `VirtualBody` renders the `<tbody>` itself, so this component's root is the
    same element it always was — and with `enabled: false` it renders every
    item it is handed and no spacers, which is why there is one loop below
    rather than a virtual branch and an ordinary one.

    The slot's `items` is the whole display list when windowing is off, so the
    only difference between the two modes is how long that list is.
  -->
  <VirtualBody
    ref="body"
    :items="items"
    :row-height="rowHeight"
    :overscan="overscan"
    :scroll-parent="scrollParent"
    :enabled="virtual"
    :item-key="displayRowKey"
    :measure-rows="measureRows"
    :end-threshold="endThreshold"
    @end-reached="$emit('endReached')"
    :colspan="columns.length + extraColumns"
  >
    <template #default="{ items, start }">
      <!--
        The inner `<div>` in both message rows is what keeps the message on
        screen: the cell spans every column, so on a table wider than its box
        the centre of the cell is off to one side. The div is `position: sticky`
        and as wide as the scrollport, so it centres on what is visible instead.
        A cell cannot do that job itself — it is the wide box.
      -->
      <tr v-if="error" class="vt-row-message">
        <td :colspan="columns.length + extraColumns">
          <div class="vt-row-message-inner">
            <slot name="error" :error="error" :refresh="source.refresh">
              <span class="vt-error">
                {{ labels.loadFailed }}
                <button type="button" class="vt-btn vt-btn-link" @click="source.refresh()">
                  {{ labels.retry }}
                </button>
              </span>
            </slot>
          </div>
        </td>
      </tr>

      <tr v-else-if="rows.length === 0 && !loading" class="vt-row-message">
        <td :colspan="columns.length + extraColumns">
          <div class="vt-row-message-inner"><slot name="empty">{{ emptyMessage }}</slot></div>
        </td>
      </tr>

      <!--
        Iterates the display list, not `rows`: with nothing grouped the
        two hold the same rows in the same order, so there is only one
        code path to keep correct.
      -->
      <!--
        `offset` is the item's place in the *window*; `start` is where the
        window begins, and `headerRowCount` is what sits above the body. Their
        sum plus one is `aria-rowindex`, which is 1-based over the whole table.
      -->
      <template v-for="(item, offset) in items" v-else>
        <TableGroupRow
          v-if="item.kind === 'group'"
          :key="`group:${item.group.key}`"
          :row-index="headerRowCount === undefined ? undefined : headerRowCount + start + offset + 1"
          :group="item.group"
          :columns="columns"
          :leading-cells="leadingColumn ? 1 : 0"
          :trailing-cells="actionsColumn ? 1 : 0"
        >
          <template #default="slotProps">
            <slot name="group" v-bind="slotProps">
              <span class="vt-group-column">{{ slotProps.columnLabel }}</span>
              <span class="vt-group-label">{{ slotProps.group.label }}</span>
              <span class="vt-group-count">{{ slotProps.group.totalCount }}</span>
            </slot>
          </template>
          <template #aggregate="slotProps">
            <slot name="groupAggregate" v-bind="slotProps">{{ slotProps.text }}</slot>
          </template>
        </TableGroupRow>

        <!--
          The panel for the row above, when one is open. A branch of the same
          loop rather than a sibling rendered inside the row's own branch: the
          window handed out one item for it, so exactly one `<tr>` has to come
          back, or `measureRows` stops trusting what it measures.
        -->
        <TableDetailRow
          v-else-if="item.kind === 'detail'"
          :key="`detail:${rowKey(item.row, item.index)}`"
          :row-index="headerRowCount === undefined ? undefined : headerRowCount + start + offset + 1"
          :row="item.row"
          :columns="columns"
          :index="item.index"
          :depth="item.depth"
          :leading-cells="leadingColumn ? 1 : 0"
          :trailing-cells="actionsColumn ? 1 : 0"
        >
          <template #default="slotProps">
            <!--
              `detail` is what `loadDetail` fetched for this row, so a panel can
              render its pending and failed states from the slot props alone.
              Always present: with no `loadDetail` it reads `ready` with no
              data, which is the same branch a synchronous panel takes.
            -->
            <slot
              name="detail"
              v-bind="slotProps"
              :detail="expansion ? expansion.detailFor(item.row) : undefined"
              :reload="() => expansion?.reload(item.row)"
            />
          </template>
        </TableDetailRow>

        <TableRow
          v-else
          :key="rowKey(item.row, item.index)"
          :row-index="headerRowCount === undefined ? undefined : headerRowCount + start + offset + 1"
          :row-id="contextMenu ? rowKey(item.row, item.index) : undefined"
          :row="item.row"
          :columns="columns"
          :index="item.index"
          :depth="item.depth"
          :selected="selection ? selection.isSelected(item.row) : false"
          :expanded="expansion ? expansion.isExpanded(item.row) : false"
          :row-state="rowState(item.row)"
          :class="rowClassFor(item.row)"
          :cursor="cursor"
          :hover-column-id="hoverColumnId"
          @click="onRowClick(item.row, $event)"
          @dblclick="onRowDblclick(item.row, $event)"
          @mousedown="onRowMouseDown"
        >
          <template v-if="leadingColumn" #leading>
            <SelectionCheckbox
              v-if="selectable && selection"
              :model-value="selection.isSelected(item.row)"
              :disabled="!selection.isSelectable(item.row)"
              :label="labels.selectRow"
              @update:model-value="
                (_checked, event) =>
                  event.shiftKey
                    ? selection?.toggleRange(item.row)
                    : selection?.toggle(item.row)
              "
            />
            <!--
              A real button, so the panel is reachable by Tab and announces its
              state, the way the group row's toggle is. `aria-expanded` on the
              button rather than on the row: the panel is a sibling `<tr>`, and
              `aria-controls` cannot name an element that does not exist while
              the panel is shut.
            -->
            <button
              v-if="expansion && showDetailToggle"
              type="button"
              class="vt-detail-toggle"
              :aria-expanded="expansion.isExpanded(item.row)"
              :aria-label="expansion.isExpanded(item.row) ? labels.collapseRow : labels.expandRow"
              @click.stop="expansion.toggle(item.row)"
              @dblclick.stop
            >
              <span class="vt-detail-caret" aria-hidden="true">▸</span>
            </button>
          </template>

          <!--
            Forwards each cell to this component's own `cell:<id>` slot,
            so the preset's slot API is exactly what it always was while
            the row markup lives in the primitive.

            Three branches rather than one wrapper around the slot: a
            table with no editing session must not pay an extra DOM node
            per cell for a feature it is not using, and the read-only
            branch at the bottom is exactly what it always rendered.
          -->
          <template #cell="{ row, column, value, text }">
            <CellEditor
              v-if="props.editing && editorOpen(row, column)"
              :column="column"
              :row="row"
              :model-value="props.editing.inputFor(row, column)"
              :error="cellError(row, column)"
              :label="column.header ?? column.id"
              :trap-tab="!rowMode"
              :arrow-move="Boolean(cursor) && !rowMode"
              :autofocus="props.editing.stateFor(props.editing.getRowId(row))?.activeColumnId === column.id"
              :select-on-focus="selectOnFocus(row, column)"
              :open-on-focus="openOnFocus(row, column)"
              @update:model-value="props.editing.setValue(row, column, $event)"
              @commit="(next) => commitCell(row, next, cursor)"
              @cancel="cancelCell(row, cursor)"
              @blur="onCellBlur(row, column)"
              @move="moveEdit(row, column, $event, columns)"
            >
              <template v-if="$slots[`editor:${column.id}`]" #default="editorProps">
                <slot
                  :name="`editor:${column.id}`"
                  v-bind="editorProps"
                  :row="row"
                  :column="column"
                />
              </template>
            </CellEditor>

            <!--
              A real button, not a click handler on the cell: a cell you
              can only reach with a pointer is a cell half the users
              cannot edit at all.

              Only without a cursor, though. With one the `<td>` is
              itself the focus target and Enter opens the editor, so
              this button would add a second tab stop per editable cell
              — which is exactly what a roving tabindex exists to avoid,
              and it would nest a focusable inside a gridcell besides.
            -->
            <button
              v-else-if="canEdit(row, column) && !cursor"
              type="button"
              class="vt-cell-trigger"
              :aria-label="labels.editCell(column.header ?? column.id)"
              @click="props.editing?.begin(row, column.id)"
            >
              <slot
                :name="`cell:${column.id}`"
                :row="row"
                :column="column"
                :value="value"
                :text="cellText(column, value, text)"
              :index="item.index"
              >
                {{ cellText(column, value, text) }}
              </slot>
            </button>

            <!--
              The same cell under a cursor. No button, but not bare
              either: the pointer is the one thing the button carried
              that is still worth having, because it is what says "you
              can type here" before you try.
            -->
            <span v-else-if="canEdit(row, column)" class="vt-cell-editable">
              <slot
                :name="`cell:${column.id}`"
                :row="row"
                :column="column"
                :value="value"
                :text="cellText(column, value, text)"
              :index="item.index"
              >
                {{ cellText(column, value, text) }}
              </slot>
            </span>

            <slot
              v-else
              :name="`cell:${column.id}`"
              :row="row"
              :column="column"
              :value="value"
              :text="cellText(column, value, text)"
              :index="item.index"
            >
              {{ cellText(column, value, text) }}
            </slot>
          </template>

          <template v-if="actionsColumn" #trailing="{ row }">
            <slot name="rowActions" :row="row" :row-state="rowState(row)" :editing="props.editing">
              <span
                v-if="props.editing && props.editing.isEditing(props.editing.getRowId(row))"
                class="vt-row-actions"
              >
                <button
                  type="button"
                  class="vt-btn vt-btn-primary"
                  :disabled="rowState(row) === 'saving'"
                  @click="commitRow(row)"
                >
                  {{ labels.save }}
                </button>
                <button
                  type="button"
                  class="vt-btn"
                  :disabled="rowState(row) === 'saving'"
                  @click="props.editing.cancel(row)"
                >
                  {{ labels.cancel }}
                </button>
                <span
                  v-if="props.editing.errorFor(props.editing.getRowId(row))"
                  class="vt-row-error"
                  role="alert"
                  :title="props.editing.errorFor(props.editing.getRowId(row)) ?? undefined"
                >
                  {{ props.editing.errorFor(props.editing.getRowId(row)) }}
                </span>
              </span>
            </slot>
          </template>
        </TableRow>
      </template>
    </template>
  </VirtualBody>
</template>
