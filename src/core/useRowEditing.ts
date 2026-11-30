import {
  computed,
  hasInjectionContext,
  onScopeDispose,
  reactive,
  shallowRef,
  toValue,
  type ComputedRef,
  type MaybeRefOrGetter,
  type ShallowRef,
} from 'vue'
import type { ColumnDef, DataSource, RowId } from './types'
import {
  isColumnEditable,
  parseCellInput,
  validateDraft,
  type CellErrors,
} from './editing'
import { DEFAULT_LABELS, mergeLabels, type TableLabels, type TableLabelOverrides } from './labels'
import { useTableLabels } from './context'
import { readValue } from './sorting'
import { defaultRowId } from './useRowSelection'

/** `'cell'` commits each field on its own; `'row'` commits a whole draft at once. */
export type EditMode = 'cell' | 'row'

/**
 * Deprecated: read `DEFAULT_LABELS.saveFailed` instead; removed at 1.0. The
 * English message for a save rejected with nothing usable.
 *
 * It does not follow a shipped locale or `createTable`. `useRowEditing`
 * reports its own `labels.saveFailed`, which is this unless a `labels` option
 * says otherwise.
 *
 * @deprecated Use `DEFAULT_LABELS.saveFailed` instead; removed at 1.0.
 */
export const SAVE_FAILED_MESSAGE = DEFAULT_LABELS.saveFailed

/** What a `save` receives: the row, what changed, what it would become. */
export interface RowChange<TRow> {
  id: RowId
  /** The row as it is now, before the edit. */
  row: TRow
  /**
   * Only the fields that changed, keyed by **column id** and already parsed to
   * the column's own type. A field whose parsed value is `Object.is`-equal to
   * what the row holds is left out. A plain object, detached from the reactive draft, so
   * a `save` can hold it or serialise it without it shifting underneath.
   */
  patch: Record<string, unknown>
  /** The row as it would be — `patch` applied through each column's `setValue`. */
  nextRow: TRow
  /** Aborted by `cancel`, `cancelAll`, a newer save for the same row, or scope disposal; never by the save's own success. */
  signal: AbortSignal
}

/** A rejected save, unpacked: a row-level message and/or per-field messages. */
export interface RowSaveFailure {
  message?: string
  /** Keyed by column id, so a server rejection lands in the same slot a validator would. */
  fields?: CellErrors
}

/** One row's open draft: what changed, what is wrong with it, and where it is. */
export interface RowEditState {
  /** Parsed values by column id. `undefined` means the input would not coerce. */
  draft: Record<string, unknown>
  /**
   * Exactly what each editor produced, by column id. Kept beside `draft`
   * because a value that will not parse still has to stay on screen — a number
   * box that silently emptied itself when you mistyped would be unusable.
   */
  inputs: Record<string, unknown>
  errors: CellErrors
  /** A cross-field failure, or a save rejection that named no field. */
  error: string | null
  status: 'editing' | 'saving' | 'error'
  /**
   * The cell the user last asked for. In `'cell'` mode that is the one cell
   * holding an editor; in `'row'` mode every editable cell has one and this is
   * merely which of them to focus, and where a row-level failure should be
   * shown.
   */
  activeColumnId: string | null
}

/** getRowId, mode, optimistic, validate, save, apply, mapError and the two callbacks. */
export interface UseRowEditingOptions<TRow> {
  /**
   * Stable identity for a row. Defaults to the `getRowId` of the table the
   * session is handed to, else `row.id`.
   */
  getRowId?: (row: TRow) => RowId
  /** Accepts a ref or getter, so a table can switch modes without remounting. */
  mode?: MaybeRefOrGetter<EditMode>
  /**
   * Apply the edit before the server answers, and roll it back if the save
   * fails. Off by default: waiting lets the row adopt whatever the server
   * returns — a normalised value, a computed field — in one visible change
   * rather than two. A save aborted by `cancel`, `cancelAll` or scope disposal
   * rolls the row back at that moment, not when the save settles, so a later
   * edit of the same row is never overwritten by the stale save.
   */
  optimistic?: boolean
  /** Rows the user may not edit at all, whatever their columns say. */
  isEditable?: (row: TRow) => boolean
  /**
   * The cross-field rule, handed the row **as it would be** so it can read
   * fields the draft did not touch. Return per-field messages to blame
   * particular cells, a string to blame the row, or `null` to allow it.
   */
  validate?: (next: TRow, draft: Record<string, unknown>) => CellErrors | string | null
  /**
   * Persists one row's change. Reject to fail the save — reject with an object
   * carrying `fields` to put messages on particular cells.
   */
  save: (change: RowChange<TRow>) => Promise<TRow | void>
  /**
   * Writes the saved row back into the data, because the table does not own it.
   *
   * Defaults to refreshing the source — the current source of the table the
   * session is handed to, else the one it was built with. That is right for a
   * server source: it refetches and the new row arrives. A local source holds the array *you*
   * gave it and cannot see a change you have not made, so pass an `apply` that
   * replaces the row:
   *
   *   apply: (next) => { rows.value = replaceRowIn(rows.value, next, getRowId) }
   */
  apply?: (next: TRow, previous: TRow) => void
  /** Turns a rejection into messages. Defaults to reading `error.fields` and `error.message`. */
  mapError?: (error: unknown) => RowSaveFailure
  /**
   * Wording for the messages this session produces — the parse and required
   * messages and the fallback for a save that rejected with nothing to say.
   *
   * Merged over the wording of the table the session is handed to (its
   * `labels` and locale), else over the app-wide `createTable` record when the
   * session is built in a component's setup, else over English.
   */
  labels?: MaybeRefOrGetter<TableLabelOverrides | undefined>
  onSaved?: (row: TRow) => void
  onError?: (error: unknown, row: TRow) => void
}

/** Draft state, cell predicates, and the begin/cancel/commit mutators. */
export interface UseRowEditing<TRow> {
  /** Open drafts by row id. Replaced, never mutated, when a row opens or closes. */
  drafts: Readonly<ShallowRef<Map<RowId, RowEditState>>>
  mode: ComputedRef<EditMode>
  /** True while any row is being saved. */
  saving: ComputedRef<boolean>
  /** Ids of every row holding a draft — open, failed or in flight. */
  editingIds: ComputedRef<RowId[]>

  stateFor: (id: RowId) => RowEditState | undefined
  /** Whether a draft is open — for a particular cell, when given a column id. */
  isEditing: (id: RowId, columnId?: string) => boolean
  /** Whether this cell accepts an edit right now. False while the row saves. */
  isEditable: (row: TRow, column: ColumnDef<TRow>) => boolean
  /** True once a draft holds a value that differs from nothing at all. */
  isDirty: (id: RowId) => boolean
  /** What the editor should show: the raw input if touched, else the cell value. */
  inputFor: (row: TRow, column: ColumnDef<TRow>) => unknown
  /** What the cell would hold if the draft were applied: the parsed value, else the cell's. */
  valueFor: (row: TRow, column: ColumnDef<TRow>) => unknown
  /** A cell's message, or the row's when no column id is given. */
  errorFor: (id: RowId, columnId?: string) => string | null

  /**
   * Opens a draft, optionally naming the cell to focus. A row the session's
   * own `isEditable` refuses opens nothing; per-column editability is the
   * caller's to check, since this holds no column list.
   */
  begin: (row: TRow, columnId?: string) => void
  setValue: (row: TRow, column: ColumnDef<TRow>, input: unknown) => void
  cancel: (row: TRow) => void
  cancelAll: () => void
  /**
   * Validates, saves, applies. Resolves `true` when the row was persisted or
   * nothing changed; `false` on a validation failure, a rejected save or an
   * abort. Rejects only when `onSaved` throws: the row is already applied and
   * the draft closed by then.
   */
  commit: (row: TRow) => Promise<boolean>
  getRowId: (row: TRow) => RowId
}

/**
 * Reads `fields` and `message` off a rejection, which is what most APIs throw.
 *
 * Duck-typed rather than `instanceof Error`, because the common case is not an
 * Error at all: a parsed `{ message, fields }` body, thrown as it arrived.
 * `Error` satisfies the same test, its `message` being a string.
 */
function defaultMapError(error: unknown): RowSaveFailure {
  if (typeof error === 'string') return { message: error }
  if (!error || typeof error !== 'object') return {}
  const thrown = error as { fields?: unknown; message?: unknown }
  return {
    fields:
      thrown.fields && typeof thrown.fields === 'object'
        ? (thrown.fields as CellErrors)
        : undefined,
    message: typeof thrown.message === 'string' ? thrown.message : undefined,
  }
}

/**
 * Inline editing: a draft per row, validated, persisted, and written back.
 *
 * Drafts are keyed by row id rather than by position, which is what lets one
 * survive a re-sort, a re-filter or a page change while it is open — the row
 * moves and the edit goes with it.
 *
 * Nothing here touches the data pipeline. Typing, validating and failing to
 * save all leave `filterRows`, `sortRows` and the aggregates entirely alone;
 * only a *successful* save moves rows, and it does so by handing the new row to
 * `apply`, which is the one place the table's data changes.
 */
export function useRowEditing<TRow>(
  source: DataSource<TRow>,
  columns: MaybeRefOrGetter<ColumnDef<TRow>[]>,
  options: UseRowEditingOptions<TRow>,
): UseRowEditing<TRow> {
  // Set by `bindEditingSession` when a table adopts this session. Plain, so the
  // per-cell `getRowId` calls track nothing; the labels getter is a ref because
  // a session built before binding must re-merge once it is bound.
  let table: EditingTableBinding<TRow> | undefined
  const tableLabels = shallowRef<(() => TableLabels) | undefined>()
  const getRowId = (row: TRow): RowId =>
    (options.getRowId ?? table?.getRowId ?? defaultRowId<TRow>)(row)
  const mode = computed<EditMode>(() => toValue(options.mode) ?? 'cell')
  const mapError = options.mapError ?? defaultMapError
  const apply = options.apply ?? (() => (table?.source() ?? source).refresh())
  const columnsOf = () => toValue(columns) ?? []
  const inherited = hasInjectionContext() ? useTableLabels() : undefined
  const labels = computed(() =>
    mergeLabels(toValue(options.labels), tableLabels.value?.() ?? inherited?.value),
  )

  /**
   * `shallowRef` around a Map of `reactive` states, and the split is the whole
   * performance story.
   *
   * The Map's identity changes only when a row opens or closes a draft, so a
   * keystroke does not invalidate every cell in the table. The per-row object
   * *is* deeply reactive, so the one row being typed into re-renders — and only
   * it. Holding plain objects in the shallowRef instead would re-render all
   * `pageSize` rows per character; holding the whole thing in a deep `ref`
   * would proxy every draft value twice over.
   */
  const drafts = shallowRef<Map<RowId, RowEditState>>(new Map())

  /**
   * One abort controller per row in flight.
   *
   * `useServerDataSource` needs a monotonic sequence *as well as* an abort,
   * because a query change can start a second fetch while the first is still
   * running. Here it cannot: `commit` refuses outright to start a second save
   * for a row already saving, and every other route to a new save — cancel,
   * re-edit — goes through `close`, which aborts first. So the only way a stale
   * response can arrive is through a controller that is already aborted, and
   * `signal.aborted` catches every one of them.
   */
  const controllers = new Map<RowId, AbortController>()
  /** Per row, the optimistic edit not yet settled: what to put back on cancel. */
  const inflight = new Map<RowId, { row: TRow; nextRow: TRow }>()

  function stateFor(id: RowId): RowEditState | undefined {
    return drafts.value.get(id)
  }

  function open(id: RowId): RowEditState {
    const existing = drafts.value.get(id)
    if (existing) return existing
    const state = reactive<RowEditState>({
      draft: {},
      inputs: {},
      errors: {},
      error: null,
      status: 'editing',
      activeColumnId: null,
    })
    const next = new Map(drafts.value)
    next.set(id, state)
    drafts.value = next
    return state
  }

  /**
   * Puts back the row an optimistic save replaced, once. The entry is dropped
   * with it, so a save that settles afterwards has nothing left to undo and
   * cannot overwrite what a newer edit has put there since.
   */
  function rollback(id: RowId): void {
    const entry = inflight.get(id)
    if (!entry) return
    inflight.delete(id)
    apply(entry.row, entry.nextRow)
  }

  function close(id: RowId): void {
    if (!drafts.value.has(id)) return
    rollback(id)
    const next = new Map(drafts.value)
    next.delete(id)
    drafts.value = next
    controllers.get(id)?.abort()
    controllers.delete(id)
  }

  function begin(row: TRow, columnId?: string): void {
    // The row veto belongs here as well as in `isEditable`. Every route the
    // library offers checks first — the preset's edit button, its Enter
    // handler, the cell it renders — but `begin` is public, and a session that
    // refuses a row should refuse it however it is reached rather than only
    // where a component remembered to ask.
    //
    // Per-*column* editability is not checked, and cannot be: this composable
    // holds no column list, only the defs it is handed one at a time. That is
    // why the column gate lives in the preset, next to the columns it reads.
    // Opening a draft on a row whose columns are all read-only renders no
    // editor anyway — it just should not leave a draft behind either.
    if (options.isEditable && !options.isEditable(row)) return
    const state = open(getRowId(row))
    state.activeColumnId = columnId ?? null
  }

  function setValue(row: TRow, column: ColumnDef<TRow>, input: unknown): void {
    // A saving row takes no keystrokes: a successful save closes the draft, and
    // `close` would discard them silently.
    if (drafts.value.get(getRowId(row))?.status === 'saving') return
    const state = open(getRowId(row))
    state.inputs[column.id] = input
    state.draft[column.id] = parseCellInput(input, column, row)
    // A message describes a value that is no longer there. Clearing both as the
    // user retypes is what stops a corrected cell from still looking wrong.
    delete state.errors[column.id]
    state.error = null
    if (state.status === 'error') state.status = 'editing'
  }

  function isEditing(id: RowId, columnId?: string): boolean {
    const state = drafts.value.get(id)
    if (!state) return false
    if (columnId === undefined) return true
    return mode.value === 'row' || state.activeColumnId === columnId
  }

  function isEditable(row: TRow, column: ColumnDef<TRow>): boolean {
    if (!isColumnEditable(column, row)) return false
    if (options.isEditable && !options.isEditable(row)) return false
    return drafts.value.get(getRowId(row))?.status !== 'saving'
  }

  function isDirty(id: RowId): boolean {
    const state = drafts.value.get(id)
    return state ? Object.keys(state.draft).length > 0 : false
  }

  function inputFor(row: TRow, column: ColumnDef<TRow>): unknown {
    const state = drafts.value.get(getRowId(row))
    if (state && column.id in state.inputs) return state.inputs[column.id]
    return readValue(row, column)
  }

  function valueFor(row: TRow, column: ColumnDef<TRow>): unknown {
    const state = drafts.value.get(getRowId(row))
    if (state && column.id in state.draft) return state.draft[column.id]
    return readValue(row, column)
  }

  function errorFor(id: RowId, columnId?: string): string | null {
    const state = drafts.value.get(id)
    if (!state) return null
    if (columnId === undefined) return state.error
    return state.errors[columnId] ?? null
  }

  function cancel(row: TRow): void {
    close(getRowId(row))
  }

  function cancelAll(): void {
    for (const id of drafts.value.keys()) {
      rollback(id)
      controllers.get(id)?.abort()
      controllers.delete(id)
    }
    drafts.value = new Map()
  }

  async function commit(row: TRow): Promise<boolean> {
    const id = getRowId(row)
    const state = drafts.value.get(id)
    if (!state) return true
    if (state.status === 'saving') return false

    // Detached from the reactive state before it crosses into user code, for
    // the reason `useServerDataSource` clones its query: a caller must be able
    // to hold or serialise this without it shifting underneath.
    const patch = { ...state.draft }
    // Only what differs from the row. Retyping a cell to the value it holds is
    // not a change, and sending it would cost a save and a pipeline pass. A key
    // with no column stays, so validation reports it as it always has.
    for (const key of Object.keys(patch)) {
      const column = columnsOf().find((c) => c.id === key)
      // An `undefined` that came from input that did not parse is not "the
      // same as the cell": validation must still get to report it.
      if (patch[key] === undefined && key in state.inputs) continue
      if (column && Object.is(patch[key], readValue(row, column))) delete patch[key]
    }
    if (Object.keys(patch).length === 0) {
      close(id)
      return true
    }

    const result = validateDraft(row, patch, columnsOf(), options.validate, labels.value)
    state.errors = result.fields
    state.error = result.error
    if (!result.nextRow) {
      state.status = 'error'
      return false
    }
    const nextRow = result.nextRow

    controllers.get(id)?.abort()
    const controller = new AbortController()
    controllers.set(id, controller)

    state.status = 'saving'
    if (options.optimistic) {
      inflight.set(id, { row, nextRow })
      apply(nextRow, row)
    }

    let finalRow: TRow
    try {
      const saved = await options.save({ id, row, patch, nextRow, signal: controller.signal })
      // Cancelled mid-save: `cancel`, `cancelAll` and disposal have already
      // put the optimistic edit back, and a newer edit may own the row now.
      if (controller.signal.aborted) return false

      // The server's row wins when it sent one back: it may have normalised a
      // value or filled a field only it can compute.
      finalRow = (saved as TRow | undefined | void) ?? nextRow
      if (options.optimistic) {
        inflight.delete(id)
        if (finalRow !== nextRow) apply(finalRow, nextRow)
      } else {
        apply(finalRow, row)
      }
    } catch (caught) {
      if (controller.signal.aborted) return false
      // Put the row back the way it was before anyone saw the optimistic edit.
      rollback(id)

      const failure = mapError(caught)
      const fields = failure.fields ?? {}
      state.errors = fields
      state.error =
        failure.message ?? (Object.keys(fields).length > 0 ? null : labels.value.saveFailed)
      state.status = 'error'
      options.onError?.(caught, row)
      return false
    } finally {
      // Only the newest save may release the row; a straggler resolving late
      // must not clear the controller of one still in flight.
      if (controllers.get(id) === controller) controllers.delete(id)
    }

    // Outside the try on purpose. The `finally` has already released the
    // controller, so `close` aborts nothing and the signal of a save that
    // succeeded stays unaborted; and a throw from `onSaved` reaches the caller
    // instead of being taken for a failed save (the row is already persisted).
    close(id)
    options.onSaved?.(finalRow)
    return true
  }

  onScopeDispose(() => {
    for (const id of [...inflight.keys()]) rollback(id)
    for (const controller of controllers.values()) controller.abort()
    controllers.clear()
  })

  const session: UseRowEditing<TRow> = {
    drafts,
    mode,
    saving: computed(() => {
      for (const state of drafts.value.values()) if (state.status === 'saving') return true
      return false
    }),
    editingIds: computed(() => [...drafts.value.keys()]),
    stateFor,
    isEditing,
    isEditable,
    isDirty,
    inputFor,
    valueFor,
    errorFor,
    begin,
    setValue,
    cancel,
    cancelAll,
    commit,
    getRowId,
  }

  // One cast, at the registry: a binder is stored per session of any row type
  // and only ever called with the binding built for that same session.
  binders.set(session, {
    bind(adopted) {
      table = adopted as EditingTableBinding<TRow>
      tableLabels.value = table.labels
    },
    // Only the table that is still bound may release: with two tables on one
    // session the last wins, and the earlier one's cleanup must not unbind it.
    unbind(released) {
      if (table !== released) return
      table = undefined
      tableLabels.value = undefined
    },
  })
  return session
}

/**
 * What a table hands the editing session it adopts. Internal.
 *
 * `getRowId` is the table's own option (undefined when it has none), `source`
 * a getter so a swapped source is followed, `labels` the table's merged record.
 */
export interface EditingTableBinding<TRow> {
  getRowId: ((row: TRow) => RowId) | undefined
  source: () => DataSource<TRow>
  labels: () => TableLabels
}

/**
 * Hands an editing session the identity, current source and wording of the table it is shown in. Internal.
 *
 * The session is built before the table, so the table adopts it: a session
 * with no `getRowId` of its own takes the table's, its default `apply`
 * refreshes the table's current source, and its labels merge over the table's.
 * A session handed to two tables follows the last one bound; an unknown object
 * is ignored.
 */
export function bindEditingSession<TRow>(
  session: UseRowEditing<TRow>,
  table: EditingTableBinding<TRow>,
): void {
  binders.get(session)?.bind(table)
}

/**
 * Releases a session from `table`, so it returns to standalone behaviour. Internal.
 *
 * A no-op unless `table` is the one the session is still bound to.
 */
export function unbindEditingSession<TRow>(
  session: UseRowEditing<TRow>,
  table: EditingTableBinding<TRow>,
): void {
  binders.get(session)?.unbind(table)
}

const binders = new WeakMap<
  object,
  { bind: (table: unknown) => void; unbind: (table: unknown) => void }
>()
