<script setup lang="ts">
/**
 * Editing, end to end: a draft per row, validated, sent to a server that can
 * refuse it, and written back.
 *
 * Seven things here are worth watching rather than reading about.
 *
 * **`city` writes through a `setValue`.** It reads `row.location.city` via an
 * accessor, and an accessor cannot be run backwards, so the column has to say
 * where an edit lands. Edit a city, then sort by City: it moves.
 *
 * **The server's row wins.** Names are stored trimmed — `saveEmployee` in
 * `fakeApi.ts` does it, not the table. Type `  Ada  ` and the cell settles on
 * `Ada` in one paint, because the table waits for the response and adopts what
 * came back. Turn *optimistic* on and it takes two: your text, then the
 * server's. It is on the page's blurb too, because a value that changes on save
 * reads as a bug to anyone who has not read this file.
 *
 * **A rejection knows which cell it means.** Change an email to one another row
 * already has. The server throws `{ message, fields: { email } }`; the message
 * lands on the row and "Already taken" lands on that cell.
 *
 * **A failed save never loses the edit.** Turn the failure rate up. The draft
 * stays exactly where it was, and the same Save is the retry.
 *
 * **Edit Salary and watch the digits.** The number control is a text box rather
 * than `input[type=number]`: it groups as you type, in whatever separators the
 * runtime's locale uses, so a six-figure salary stays legible mid-edit instead
 * of an unbroken run of digits. The draft underneath still holds the bare
 * number — Open drafts below shows it — which is why `parse` and `validate` see
 * exactly what they saw before, and why `-1` still fails on "A salary cannot be
 * negative".
 *
 * **Department, Role and Country are one panel, and so is Manager.** A
 * `select` cell used to edit in a native `<select>`, whose option list is drawn
 * by the operating system: it ignored every `--vtc-` token, so switching the
 * theme left it behind, and it reported no open state for the cursor to read.
 * Open Department and then Manager and look for the difference — there is
 * none, because `useStaticOptions` dresses the fixed list as a source that has
 * already finished loading and `StaticSelect` renders the same panel over it.
 * Only the search box, the status line and the "load more" belong to the async
 * one alone, and they simply never render over a list that is complete. Type a
 * letter with the panel up and it typeaheads, on both. A click opens the list
 * with the editor; over a cell cursor, `Enter` opens the editor with the list
 * down, so the arrows out of it are still the cursor's. The trade is the
 * operating system's own picker on a touch device.
 *
 * **Manager is a list nobody could send whole.** Any of 10,000 people can be
 * one, so the column declares `asyncOptions` instead of `options` and the
 * dropdown asks for 25 at a time — scroll it, or type, and watch the request
 * log. The ids the rows already hold are labelled by `resolveOptions`, in one
 * request for the whole page rather than one per cell; page forward and watch
 * the log show exactly one more.
 */
import { computed, ref, shallowRef } from 'vue'
import {
  AsyncSelect,
  CellEditor,
  DataTable,
  StaticSelect,
  applyCellValue,
  editorFor,
  isColumnEditable,
  parseCellInput,
  replaceRowIn,
  useAsyncOptions,
  useStaticOptions,
  validateCell,
  validateDraft,
  useLocalDataSource,
  useRowEditing,
  useTableState,
  type ColumnDef,
  type EditMode,
  type RowChange,
} from '@brillliand/vue-table-chad'
import { employees, type Employee } from '../data/dataset'
import { employeeColumns } from '../columns'
import {
  clearRequestLog,
  fetchManagers,
  fetchManagersByIds,
  requestLog,
  saveEmployee,
  seedEmployees,
} from '../data/fakeApi'
import DemoSection from '../components/DemoSection.vue'
import ControlGroup from '../components/ControlGroup.vue'
import ToggleControl from '../components/ToggleControl.vue'
import ChoiceControl from '../components/ChoiceControl.vue'
import FakeServerControls from '../components/FakeServerControls.vue'
import { useSavedLog } from '../chrome'
import StateInspector from '../components/StateInspector.vue'

/**
 * `shallowRef`, and here it is load-bearing twice over: the pipeline reads raw
 * rows rather than proxies, and `apply` below replaces the array rather than
 * writing into it, which is the only change a `shallowRef` can see.
 */
const rows = shallowRef<Employee[]>(
  // Each row starts out reporting to somebody, so the Manager column has ids to
  // label — spread across the whole 10k so most of them are on a portion the
  // dropdown has never fetched.
  employees.slice(0, 200).map((row, index) => ({
    ...row,
    managerId: employees[(index * 37) % employees.length]!.id,
  })),
)

// The server's row wins, so the server has to hold the field the shared fixture
// lacks: otherwise a salary save returns a row without `managerId` and the
// Manager cell empties.
seedEmployees(rows.value)

/**
 * The 10,000 possible managers, 25 at a time.
 *
 * One source for the whole column rather than one per row: the portions it has
 * loaded are also the labels every cell reads, so a source per row would fetch
 * the same page 200 times and still know nothing about the other 199 rows.
 */
const managers = useAsyncOptions(
  (request) => fetchManagers(request, { latencyMs: latencyMs.value }),
  {
    // The ids already in the rows, labelled in one request rather than left
    // reading as numbers until somebody scrolls past each of them.
    resolveOptions: (values, { signal }) =>
      fetchManagersByIds(values, signal, { latencyMs: latencyMs.value }),
  },
)

const managerColumn: ColumnDef<Employee> = {
  id: 'managerId',
  header: 'Manager',
  type: 'number',
  editable: true,
  width: 190,
  asyncOptions: managers,
}

const columns: ColumnDef<Employee>[] = [...employeeColumns, managerColumn]

const state = useTableState({ pageSize: 8 })
const source = useLocalDataSource<Employee>(rows, columns, state.query)

const mode = ref<EditMode>('cell')
const optimistic = ref(false)
const latencyMs = ref(450)
const failureRate = ref(0)

/**
 * A local source, so the rows are already here and only the *write* is remote —
 * which is why `apply` has work to do. A server source would drop `apply`
 * entirely and let the default `source.refresh()` refetch the row.
 */
const editing = useRowEditing<Employee>(source, columns, {
  mode,
  // Read through a getter, so the toggle takes effect on the next save rather
  // than only after a remount.
  get optimistic() {
    return optimistic.value
  },
  isEditable: (row) => row.active || allowInactive.value,
  validate: (next) =>
    next.role === 'Manager' && next.department === ''
      ? 'A manager has to belong to a department'
      : null,
  save,
  apply: (next) => {
    rows.value = replaceRowIn(rows.value, next, (row) => row.id)
  },
})

const allowInactive = ref(true)

/**
 * Annotated rather than inferred, so the shape a save is handed is written out
 * where a reader can see it: the row id, only the fields that changed keyed by
 * column id, and a signal that aborts if the edit is taken back.
 */
function save({ id, patch, signal }: RowChange<Employee>): Promise<Employee> {
  return saveEmployee(
    Number(id),
    patch,
    signal,
    { latencyMs: latencyMs.value, failureRate: failureRate.value },
    // Including `managerId`, which the shared column list does not carry (and
    // the server knows from `seedEmployees` above).
    columns,
  )
}

const { saved, onRowSaved } = useSavedLog()

/** The drafts, flattened for display — a Map does not survive `JSON.stringify`. */
const openDrafts = computed(() =>
  [...editing.drafts.value.entries()].map(([id, draft]) => ({
    id,
    status: draft.status,
    draft: draft.draft,
    errors: draft.errors,
    error: draft.error,
  })),
)

/**
 * The editing functions, one cell at a time.
 *
 * Pick a column, type into the standalone `CellEditor` (the same control a cell
 * opens), and each function the table calls on a commit answers for that input
 * against the first row. All computed from existing state: no save, no timer.
 */
const probeColumnId = ref('salary')
const probeInput = ref<unknown>('')
const probeRow = computed(() => rows.value[0]!)
const probeColumn = computed(() => columns.find((column) => column.id === probeColumnId.value)!)
function setProbeColumn(id: string): void {
  probeColumnId.value = id
  probeInput.value = ''
}
const probeResult = computed(() => {
  const column = probeColumn.value
  const row = probeRow.value
  const parsed = parseCellInput(probeInput.value, column, row)
  let applied: unknown
  try {
    applied = applyCellValue(row, column, parsed)
  } catch (error) {
    applied = String(error)
  }
  return {
    editorFor: editorFor(column),
    isColumnEditable: isColumnEditable(column, row),
    parseCellInput: parsed,
    validateCell: validateCell(parsed, column, row),
    validateDraft: validateDraft(row, { [column.id]: parsed }, columns).fields,
    applyCellValue: applied,
  }
})

/** `AsyncSelect` on a source of its own: a fixed list dressed as one, and the paged managers. */
const levels = useStaticOptions(['Junior', 'Mid', 'Senior', 'Principal'])
const pickedLevel = ref<unknown>('Mid')
const pickedManager = ref<unknown>(undefined)

const editableColumns = computed(() =>
  columns.filter((column) => column.editable).map((column) => column.id),
)
</script>

<template>
  <DemoSection
    title="Editing"
    :try-it="[
      'Click a salary and type a negative number: the column validator refuses it before any save.',
      'Give a row an email another row already has — that is the server refusing, after the latency.',
      'Switch mode to row, change two cells, then press Escape: the whole draft is cancelled, not just the cell.',
      'Open Department, then Manager: one panel over two sources, a fixed list and a paged one.',
      'Country is a slotted editor: click away to save it, Escape to put it back.',
    ]"
    blurb="Click any cell with a value to edit it. Every column is opt-in — Tags stays read-only
           because a list needs an editor of its own. Watch the request log: a save is one request,
           and in row mode it is one request for the whole row however many fields changed.
           Name is the one column that will not keep what you type verbatim: this demo's server
           trims it, and the table shows the row the server sent back. Salary edits in a masked
           text box that groups thousands while the draft keeps the bare number.
           Department, Role and Country are lists, and Manager is the other shape of one: 10,000
           possible values, fetched 25 at a time as the dropdown is scrolled or searched. Both
           edit in the same themed panel rather than a native select, so a letter typed into
           either typeaheads against the label on screen. Country is the same list handed to the
           editor slot, which commits on leave through the `blur` it is given."
    :api="[
      'useRowEditing',
      'CellEditor',
      'useAsyncOptions',
      'AsyncSelect',
      'useStaticOptions',
      'StaticSelect',
      'replaceRowIn',
      'applyPatch',
      'validateDraft',
      'parseCellInput',
      'editorFor',
      'EditMode',
      'RowChange',
      'validateCell',
      'applyCellValue',
      'isColumnEditable',
      'REQUIRED_MESSAGE',
      'SAVE_FAILED_MESSAGE',
    ]"
  >
    <template #controls>
      <ControlGroup legend="useRowEditing">
        <ChoiceControl
          v-model="mode"
          label="mode"
          code
          :options="[
            { value: 'cell', label: 'cell', title: 'commit each field on its own' },
            { value: 'row', label: 'row', title: 'one Save for the whole row' },
          ]"
          hint="cell commits each field; row keeps a draft until Save"
        />
        <ToggleControl
          v-model="optimistic"
          label="optimistic"
          code
          hint="show the new value before the save resolves, revert if it fails"
        />
        <ToggleControl
          v-model="allowInactive"
          label="isEditable"
          code
          hint="off: inactive rows refuse to open a cell"
        />
        <template #hint>
          Editable: {{ editableColumns.join(', ') }}. Copy and paste are on the
          <strong>Cell cursor</strong> tab: they belong to a focused cell, and this table renders
          none.
        </template>
      </ControlGroup>

      <FakeServerControls
        v-model:latency-ms="latencyMs"
        v-model:failure-rate="failureRate"
        flaky-hint="half of all saves are rejected — the cell shows the error and keeps the draft"
      />
    </template>

    <DataTable
      :columns="columns"
      :source="source"
      :state="state"
      :editing="editing"
      :page-size="8"
      show-footer
      @row-saved="onRowSaved"
    >
      <template #editor:country="{ value, column, error, disabled, update, cancel, blur }">
        <StaticSelect
          :options="column.options"
          :value="value"
          :error="error"
          :disabled="disabled"
          :label="column.header ?? column.id"
          autofocus
          @update:value="update"
          @blur="blur"
          @keydown.esc="
            (event: KeyboardEvent) => {
              if (event.defaultPrevented || event.isComposing) return
              event.preventDefault()
              event.stopPropagation()
              cancel()
            }
          "
        />
      </template>
    </DataTable>

    <div class="panels">
      <h3>The functions behind a commit</h3>
      <label>
        Column
        <select :value="probeColumnId" @change="setProbeColumn(($event.target as HTMLSelectElement).value)">
          <option v-for="id in editableColumns" :key="id" :value="id">{{ id }}</option>
        </select>
      </label>
      <CellEditor
        :column="probeColumn"
        :row="probeRow"
        :value="probeInput"
        @update:value="probeInput = $event"
      />
      <StateInspector label="what the table would do with that input" :value="probeResult" open />
      <h3>AsyncSelect on its own</h3>
      <AsyncSelect v-model:value="pickedLevel" :source="levels" label="Level" searchable />
      <AsyncSelect v-model:value="pickedManager" :source="managers" label="Manager" searchable />
      <StateInspector label="Open drafts" :value="openDrafts" open />
      <StateInspector label="Saved" :value="saved" />
      <StateInspector
        label="Request log"
        :value="requestLog.map((entry) => `${entry.kind} · ${entry.label} · ${entry.outcome} · ${entry.ms}ms`)"
      />
    </div>
    <button type="button" class="tiny" @click="clearRequestLog()">Clear request log</button>
  </DemoSection>
</template>

<style scoped>
.panels { display: grid; gap: 8px; margin-top: 12px; }
</style>
