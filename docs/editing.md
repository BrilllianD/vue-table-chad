# Editing cells

<script setup>
import Example from './.vitepress/examples/editing.vue'
</script>

<Demo :is="Example" />

<<< @/.vitepress/examples/editing.vue

```ts
const rows = shallowRef(employees)              // your rows; `columns` as in the example above
const state = useTableState({ pageSize: 20 })
const source = useLocalDataSource(rows, columns, state.query)

const editing = useRowEditing(source, columns, {
  save: ({ id, patch }) => api.patchEmployee(id, patch),   // `api`: your HTTP client
  apply: (next) => { rows.value = replaceRowIn(rows.value, next, (row) => row.id) },
})
```

```vue
<DataTable :columns="columns" :source="source" :state="state" :editing="editing" />
```

Editing is two halves that meet in the middle. A **column** says whether its cells can be written
and how — `editable`, `setValue`, `parse`, `validate`. A **session** (`useRowEditing`) holds one
draft per row, checks it, sends it, and writes the answer back. `DataTable` renders the halves;
`CellEditor` is the control it renders them with, and is usable on its own.

Without an `:editing` session every cell is read-only and the table costs exactly what it always
did. Editing is the one column capability that defaults to **off**: `sortable` and `filterable`
default on because they cannot damage anything, and a table that silently became writable would be
a different promise.

## The column half

```ts
{
  id: 'email',
  header: 'Email',
  type: 'text',
  editable: true,
  validate: (value) =>
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(value)) ? null : 'Not an email address',
}
```

| Field | Meaning |
| --- | --- |
| `editable` | `true`, or a per-row predicate — a closed record or a row the user does not own can refuse. Absent means read-only. |
| `setValue(row, value) => TRow` | Writes the value back, returning the **next row** rather than mutating this one. Defaults to `{ ...row, [id]: value }`. |
| `parse(input, row)` | Turns what the editor produced into the column's value. Defaults from `type`. Return `undefined` for "will not parse"; `null` is a legitimately blank cell. |
| `validate(value, row)` | A message, or `null`. Runs against the **parsed** value, so it never re-does the coercion. |
| `required` | Rejects a blank, through the same `isBlank` that buckets blanks for filtering. |
| `editor` | Overrides which control renders. Otherwise derived from `type` and `options`. |
| `asyncOptions` | A list fetched a portion at a time, from `useAsyncOptions`. Renders the paged dropdown. See [A list too long to send](#a-list-too-long-to-send). |

**A column with an `accessor` must declare `setValue`.** A function cannot be run backwards, so a
column reading `row.location.city` has to say where the edit lands; guessing `row.city` would put
the value somewhere nothing reads it back from. `applyCellValue` throws rather than guess:

```ts
{
  id: 'city',
  accessor: (row) => row.location.city,
  editable: true,
  setValue: (row, value) => ({ ...row, location: { ...row.location, city: String(value ?? '') } }),
}
```

### Which control a column gets

`editorFor(column)` decides, and `column.editor` overrides it.

| Column | Control (`CellEditorKind`) |
| --- | --- |
| `type: 'number'` | `number` — a masked text box, grouped into thousands (see below) |
| `type: 'date'` | `date` |
| `type: 'boolean'` | `checkbox` |
| `type: 'enum'` with `options` | `select`, with a blank choice unless the column is `required` |
| `type: 'enum'` without `options` | `text` — a text box beats an empty dropdown |
| any column with `asyncOptions` | `async-select`, whatever its `type` |
| anything else | `text` |

A `date` column's default parse keeps the cell's kind: a `Date` cell gets a `Date` on the chosen day
at its old local time of day, a timestamp cell a timestamp, anything else the `YYYY-MM-DD` string. A
`column.parse` overrides it.

`textarea` exists but is never derived; ask for it with `editor: 'textarea'`.

The option labels come from `column.groupLabel` — the grouping label function, borrowed for a second
job — and fall back to the value itself. That is also what a typed character is matched against: a
letter over a closed `select` picks the first option whose label starts with it, so the list answers
the keystroke rather than the draft taking a character no option carries.

A `number` cell edits in `<input type="text" inputmode="decimal">`, not in a number input, and shows
its value grouped — `1 234 000` — in whatever separators `Intl.NumberFormat` gives the runtime's
locale. The draft still holds the bare `1234000`, so `column.parse` and `column.validate` see exactly
what they saw before; only the characters on screen are grouped. A number input cannot do this: its
value has to parse as a bare float, so it reads a grouped value as empty.

That also costs the native spinner, which is no loss — nothing in `ColumnDef` declares a precision,
so it stepped by a `1` no column chose, and over a cell cursor Up and Down already mean
commit-and-move. A column that wants something else supplies `CellEditor`'s default slot.

## The dropdown

A `select` cell does **not** edit in a native `<select>`. It renders the same panel the paged
dropdown below uses — one control, two sources — and the reasons are all things an `<option>` list
cannot do: it is drawn by the operating system, so it ignores every `--vtc-` token; it cannot be
matched against a label the column supplied; and it reports no open state, which is what the cell
cursor reads to know whose the arrow keys are. The cost is the operating system's own picker on a
touch device.

What that buys at the keyboard is in [Keyboard navigation](keyboard.md); the short version is that
typing walks the list, `↑`/`↓` move the active option, and the arrows belong to the cursor again the
moment the panel closes.

Which is why an editor the keyboard opened opens with the list **down**: an open panel is
teleported, takes focus and claims the arrows, so a cell that opened its list would be a cell the
cursor cannot arrow out of. `Alt`+`↓`, `Space` or a click asks for the list. A cell opened by
*typing* opens it anyway — the character has already picked an option, and the list is what shows
which one — and so does a cell opened by a **click**, which is not a gesture the arrows are at stake
in. Under no cursor the control opens as it does on a page. `openOnFocus` is the prop underneath, on
`CellEditor` and on both dropdowns.

The same control is available on its own as the `StaticSelect` primitive, and the adapter under it as
`useStaticOptions` — a fixed list dressed as the source a paged dropdown reads, which is the whole
of how one panel serves both.

## A list too long to send

A column of ids — a manager, an account, a product — has as many options as the table it points at
has rows, and no request should carry them all. `useAsyncOptions` fetches them a portion at a time,
and the column names it instead of `options`:

```ts
const managers = useAsyncOptions(async ({ search, loaded, signal }) => {
  const response = await fetch(
    `/api/managers?q=${encodeURIComponent(search)}&offset=${loaded}&limit=25`,
    { signal },
  )
  const body = await response.json()
  return {
    options: body.items.map((m) => ({ value: m.id, label: m.name })),
    total: body.total,
  }
})

const columns = [
  { id: 'managerId', header: 'Manager', type: 'number', editable: true, asyncOptions: managers },
]
```

**The wire protocol is yours.** Each request carries everything the three common shapes need, and
you read the ones your endpoint speaks:

| `OptionPageRequest` | |
| --- | --- |
| `search` | The dropdown's search box, or `''`. A change resets to the first portion, debounced. |
| `page` | 1-based, advanced only by a portion that arrived. |
| `loaded` | How many options are already held — the offset. |
| `cursor` | Whatever your previous portion returned as `cursor`; `undefined` on the first. |
| `signal` | Aborted when a newer request supersedes this one, or the scope goes away. |

The answer says whether to ask again, and the three ways are read in one order: an explicit
`hasMore` wins, then a `total` compared against what is now loaded, and failing both an **empty
portion ends the list**.

| `OptionPage` | |
| --- | --- |
| `options` | `{ value, label, disabled? }[]`. |
| `hasMore` | Definitive, when your endpoint says so outright. |
| `total` | Options matching the search, across every portion. |
| `cursor` | Handed back in the next request. |

`useAsyncOptions` takes three options besides the fetcher: `debounceMs` (300), `immediate`
(**false** — twenty such columns would otherwise fire twenty requests for lists nobody opened), and
`resolveOptions`, below.

### What a closed cell shows

The cell stores an id; the label lives in whichever portion carried it. Portions are fetched in the
order they are scrolled, so the id in row 1 may sit on portion 40 and would read as a number
forever. `resolveOptions` is what fixes that:

```ts
// `fetchManagerPage` is the fetcher from the first snippet, moved out to a name.
const managers = useAsyncOptions(fetchManagerPage, {
  resolveOptions: (ids, { signal }) =>
    fetch(`/api/managers?ids=${ids.join(',')}`, { signal })
      .then((r) => r.json())
      .then((body) => body.items.map((m) => ({ value: m.id, label: m.name }))),
})
```

**One request for the page, and one ask per value.** The cells are what discover an unknown id — a
source cannot guess which of them are on screen — so every miss in a render is collected and sent
as a single batch. A value the endpoint answers nothing for is never asked about again, which is
what stops a deleted record turning into a request per render. A request that fails is asked
again the next time a cell reads one of its values.

Without a `resolveOptions` nothing is fetched on a cell's behalf and an id nobody has paged to
reads as itself. That is the right default for a column whose rows already carry the label — return
it alongside the id and give the column a `format` — and the wrong one for everything else.

Two consequences worth knowing:

- **The global search matches the stored id, not the label.** `format` is what the search reads,
  and putting the label lookup there would make the filter pass depend on the label cache — one
  full re-filter per portion that arrives. The lookup is done in the render instead, and
  `tests/invalidation.spec.ts` pins that.
- **Nothing validates the value against the list.** A list that arrives in portions is never the
  complete set, so membership in the portions loaded says nothing; the `'Not one of the options'`
  check that guards `options` is skipped for `asyncOptions` columns. Use `validate` for a rule that
  really is one.

### The keyboard, inside the dropdown

The panel is teleported out of the table, so it claims the keys that would otherwise reach the
editor around it — and hands them back the moment it closes.

| Key | |
| --- | --- |
| `Alt`+`↓` `Alt`+`↑` | Open the panel, and close it again. What a closed dropdown answers instead of a bare arrow. |
| `↑` `↓` `Home` `End` | Move the active option — while the panel is up. Closed, the arrows go back to the cursor; `editorMoveFor` reads the panel's state, not the control's kind. |
| `Enter` | Choose the active option. With the panel closed it is the commit it always was. |
| `Esc` | Close the panel, leaving the edit open. A second `Esc` cancels the edit. |
| `Tab` | Close the panel and go back to the trigger. The next `Tab` leaves the cell. |

Clicking into the panel does **not** finish the edit, though in cell mode leaving a cell normally
saves it: `AsyncSelect` reports a blur only once focus has left its panel as well as its trigger.

## The session half

```ts
const editing = useRowEditing(source, columns, options)   // `options`: the callbacks below
```

| Option | Default | What it is for |
| --- | --- | --- |
| `save(change)` | *required* | Persists one row. Reject to fail the save. |
| `apply(next, previous)` | refreshes the table's current source, else the source it was built with | Writes the saved row back into the data, because the table does not own it. |
| `mode` | `'cell'` | `'cell'` or `'row'`. Takes a ref or getter, so a table can switch without remounting. |
| `getRowId(row)` | the table's `getRowId`, else `row.id` | Stable identity. Drafts are keyed by it. |
| `optimistic` | `false` | Apply before the server answers, and roll back if it refuses or the save is cancelled. |
| `isEditable(row)` | — | Rows the user may not edit at all, whatever their columns say. |
| `validate(next, draft)` | — | The cross-field rule, handed the row **as it would be**. Return per-field messages, a string, or `null`. |
| `mapError(error)` | reads `error.fields` / `error.message` | Turns a rejection into messages. |
| `onSaved(row)`, `onError(error, row)` | — | Callbacks, mirrored by `DataTable`'s `@rowSaved` / `@rowSaveError`. |

What comes back:

| Member | |
| --- | --- |
| `drafts` | `ShallowRef<Map<RowId, RowEditState>>` — open drafts, replaced rather than mutated. |
| `mode`, `saving`, `editingIds` | The session's mode, whether any row is in flight, and which rows hold a draft. |
| `begin(row, columnId?)` | Opens a draft, optionally naming the cell to focus. |
| `setValue(row, column, input)` | Records the raw input *and* its parsed value, clearing that cell's message. |
| `commit(row)` | Validates, saves, applies. Resolves `true` only when the row was persisted. |
| `cancel(row)`, `cancelAll()` | Throws the draft away and aborts a save in flight. |
| `isEditing(id, columnId?)`, `isEditable(row, column)`, `isDirty(id)` | The cell predicates a renderer asks. |
| `inputFor(row, column)` | What the editor should show: the raw input if touched, else the cell value. |
| `valueFor(row, column)` | What the cell would hold if the draft were applied. |
| `errorFor(id, columnId?)` | A cell's message, or the row's when no column id is given. |
| `stateFor(id)`, `getRowId` | The raw `RowEditState`, and the id function in use. |

Drafts are keyed by row id rather than by position, which is what lets one survive a re-sort, a
re-filter or a page change while it is open — the row moves and the edit goes with it.

`begin` enforces the *row* veto but not the *column* one, and cannot: the composable holds no
column list, only the defs it is handed one at a time. The column gate lives in the preset, next to
the columns it reads.

### Two modes

**`'cell'`** — one cell holds an editor. Enter or Tab commits it, clicking away commits it, and
there are no Save/Cancel buttons because Enter and Escape are the whole interface. The table keeps
the width it had.

**`'row'`** — every editable cell in the row opens at once behind one Save, and `DataTable` adds a
trailing actions column to hold Save, Cancel and the row-level message. Moving between the row's
fields is navigation, not a decision to save: blur commits nothing, and Tab is left to reach the
next field on its own rather than being intercepted.

The session owns the mode, which is why `DataTable` has no `editMode` prop to disagree with it.

## Saving

`save` is handed a `RowChange`:

```ts
interface RowChange<TRow> {
  id: RowId
  row: TRow                        // as it is now
  patch: Record<string, unknown>   // only what changed, by column id, already parsed
  nextRow: TRow                    // patch applied through each column's setValue
  signal: AbortSignal              // aborted if the edit is taken back
}
```

`patch` is detached from the reactive draft before it crosses into your code, so a `save` can hold
it or serialise it without it shifting underneath.

**The server's row wins when it sends one back.** Return a row from `save` and that is what gets
applied — a normalised value or a field only the server can compute arrives in one visible change.
Returning nothing applies `nextRow`. This is the reason `optimistic` is off by default: waiting
costs a round trip but changes the cell once instead of twice.

### Writing the row back

`apply` exists because the table does not own the data. The default, refreshing the source (the current one of the table the session is
handed to), is right for a server source — it refetches and the new row arrives. A **local** source holds the array you
gave it and cannot see a change you have not made, so replace the row:

```ts
apply: (next) => { rows.value = replaceRowIn(rows.value, next, (row) => row.id) }
```

`replaceRowIn` returns a *copy* with the row swapped, and returns the original array untouched when
the id is not there. The copy is the point: row data belongs in a `shallowRef`, which notices a
reassignment and nothing else, so writing the row in place would leave the table showing the old
one.

### When a save is refused

Reject, and the draft stays exactly where it was — the same Save is the retry. `mapError` unpacks
the rejection into a `RowSaveFailure`:

```ts
throw { message: 'Could not save employee', fields: { email: 'Already taken' } }
```

The message lands on the row and `'Already taken'` lands on that cell — the same slot a validator's
message would occupy. The default `mapError` duck-types `fields` and `message`, because the common
case is not an `Error` at all but a parsed response body thrown as it arrived. A rejection carrying
neither falls back to the session's `saveFailed` label, and a blank `required` cell reports its
`required` label; both are English by default (`'Could not save'`, `'Required'`:
`DEFAULT_LABELS.saveFailed` and `DEFAULT_LABELS.required`).

Validation runs field rules first and stops the draft dead if any fails, so the cross-field rule is
only ever handed a row it could actually be given — and a value that did not survive validation is
never written, not even into a throwaway copy.

Only the newest save for a row may finish: `commit` refuses to start a second save for a row
already saving, and every other route to a new save goes through the close path, which aborts
first. A straggler resolving late finds `signal.aborted` and does nothing.

The signal is aborted only by `cancel`, `cancelAll`, a newer save or the scope going away, never by
the save's own success. In `optimistic` mode an aborted save puts the row back as it was, at the moment of the abort rather
than when the save settles, so a later edit of the same row is not overwritten by the stale save. `commit`
resolves `true` when the row was persisted or nothing changed, `false` on a validation failure, a
rejected save or an abort, and **rejects** only when `onSaved` throws: by then the row is applied
and the draft closed, so the error is yours to handle. A row that is saving takes no further
`setValue`.

## The keyboard

Inside an open editor, `CellEditor` is the only component in the library that handles Enter and
Tab:

| Key | |
| --- | --- |
| `Enter` | commit, and move down (`Shift`: up) |
| `Ctrl`/`Cmd` + `Enter` | commit, and move right (`Shift`: left) |
| `Esc` | cancel, putting the cell back and handing focus to the cell itself |
| `Tab` | commit, and open the next editable cell (`Shift`: the previous one) |
| `↑` `↓` `←` `→` | commit, and move that way — only with `arrowMove`, and not in a `textarea` or a dropdown whose panel is up |
| blur | reported, not decided — a commit in cell mode, nothing in row mode |

A cell opened by a click, `Enter` or `F2` opens with its value **selected**, so retyping it is one
gesture. A cell opened by *typing* is already holding the character that opened it, and a paste is
holding what was pasted: both put the caret after that text rather than selecting it, or the next
keystroke would eat it. `selectOnFocus` is the prop underneath, if you drive `CellEditor` yourself.

In a `textarea` both `Enter` and `Shift+Enter` insert the newline the control exists for, so the
`Ctrl`/`Cmd` pair carries the commit there and keeps meaning *down* and *up* rather than right and
left. That follows from the control, not from a second convention.

`arrowMove` is what makes an editor opened by typing leavable by the keys that brought the user to
it; `DataTable` turns it on for a table that has a cell cursor and is editing one cell at a time.
Off — no cursor, or a whole row open — the arrows are left to the caret, because there is nowhere
for them to go.

A commit the server refuses **stays put**: moving would scroll the message explaining the failure
out from under the user. A commit that takes opens the cell it lands on, whether `Enter` or an
**arrow** asked, so a column of values is typed with `Enter` alone and a row is crossed with the
arrows. Only a move out of an open editor does this; an arrow on a closed cell is navigation and
leaves it closed. A destination with no editor is simply moved onto, and typing is then what starts the next edit: the character replaces the cell's value, and
`Delete` or `Backspace` opens it cleared.

Opening a cell from the *outside* — `Enter`, `F2` or simply typing on a closed cell, arrow keys
between them — is
the cell cursor's job, and is covered in [Keyboard navigation](keyboard.md). Without a cursor,
every editable cell carries a `<button>` instead, because a cell you can only reach with a pointer
is a cell half your users cannot edit at all. With a cursor that button is gone: the `<td>` is
itself the focus target, and a second tab stop per editable cell is exactly what a roving tabindex
exists to avoid.

With the pointer it is **one left click**, cursor or no cursor — the button and the cell open on
the same gesture, so the table does not change how it is edited depending on a prop nobody clicking
it can see. A double click still opens the cell, because the first of its two clicks is what does
it. Three clicks are deliberately left alone:

- a click carrying `Shift`, `Ctrl`/`Cmd` or `Alt` opens nothing — those belong to
  [selection](selection.md), and `rowClickSelect` still extends a range across an editable column;
- a click landing on a control inside the cell — the open editor's own input, a link in a
  `#cell:<id>` template, row-mode Save and Cancel — belongs to that control;
- a click that ends a drag across the cell's text leaves the text selected.

What it costs is placing a caret in an editable cell's static text with the pointer: the click
opens the editor instead, on the value that was showing. `Escape` puts the cell back untouched. An
unmodified click on an editable cell does **not** select the row when `rowClickSelect` is on — one
click cannot mean both, and the checkbox is one target away while the cell the user aimed at is
not. `rowClick` is still emitted either way; it reports what the user did rather than deciding what
it meant.

## What `DataTable` adds

| | |
| --- | --- |
| `:editing` | The session. Absent means every cell is read-only. |
| `@rowSaved="(row) => …"` | A row reached the server, carrying the row as it now stands. |
| `@rowSaveError="(row, error) => …"` | A save was refused. |
| `#editor:<id>` | Replaces the control for one column. Handed `value`, `error`, `disabled`, `kind`, `update`, `commit`, `cancel`, `blur`, plus `row` and `column`. |
| `#cell:<id>` | The read-only rendering, still yours — it renders *inside* the edit trigger rather than replacing it. |
| `#rowActions` | Replaces Save/Cancel in row mode. Handed `row`, `rowState` and `editing`. |

A row with nothing open is not a save. `DataTable` guards on that before emitting `rowSaved`,
which is what stops a stray blur — Enter commits, the draft closes, the editor unmounts, and the
blur arrives with the draft already gone — from reporting a second save for a row already saved.

## Using `CellEditor` on its own

Standalone like every primitive: given a `column` and a `v-model` it needs no
`<TableRoot>` above it.

```vue
<CellEditor
  :column="column"
  :row="row"
  :model-value="editing.inputFor(row, column)"
  :error="editing.errorFor(editing.getRowId(row), column.id)"
  @update:model-value="editing.setValue(row, column, $event)"
  @commit="editing.commit(row)"
  @cancel="editing.cancel(row)"
/>
```

| Prop | Default | |
| --- | --- | --- |
| `column` | *required* | Decides the control, the label, the options. |
| `modelValue` | *required* | What to show. Usually the draft's raw input, falling back to the cell. |
| `row` | — | For a slot that needs it. Not read by the default controls. |
| `error` | `null` | Announced through an element of its own and mirrored into `title`, because `.vt-td` clips and a message under the input would be sheared off. |
| `disabled` | `false` | |
| `autofocus` | `true` | Focus the control as soon as it renders. |
| `openOnFocus` | `false` | Open a dropdown's panel as soon as it takes focus. Off, so a bare arrow over a select is the cell cursor's; the preset turns it on for a cell opened by typing or by a click, and wherever there is no cursor. The dropdowns' own default is the opposite — on a page the panel is the point of the control. |
| `selectOnFocus` | `true` | Select the whole value when the control takes focus, so the first keystroke replaces it. The preset turns it off for a cell opened by typing or by a paste — the value is then the text the user just produced — and in row mode, where Tab between fields is navigation. |
| `label` | column header | Labels the control for assistive tech. |
| `trapTab` | `true` | Take Tab over and report it as `move`. Off in row mode, where Tab already reaches the next editor. |

| Event | |
| --- | --- |
| `update:modelValue` | The raw input, unparsed. |
| `commit(next?)` | Finish, and — when the gesture named one — the `CursorMove` the cursor should make. The direction rides on `commit` rather than on an event of its own because the two must be sequenced: a failed commit must not move anyone. |
| `cancel` | |
| `move(delta)` | Tab: `1` forward, `-1` back. Only when `trapTab`. |
| `blur` | Focus left. What that means is the table's decision, not the cell's. |

The default slot replaces the control entirely and is handed `value`, `error`, `disabled`, `kind`,
`update`, `commit`, `cancel` and `blur`. `blur()` reports the same thing a built-in control reports
when focus leaves it, and the table decides what that means: a commit in cell mode, nothing in row
mode. What the slot does not give is key handling: Enter, Tab and the arrows are not wired for a
slotted control, and Escape is the control's own to bind to `cancel`.

Through a template ref, `focus()` puts focus on the control as `autofocus` does; it does nothing for a
slotted control, which owns its own focus.

### A non-native editor in a cell

A control with a panel of its own (a `StaticSelect`, a widgets select) calls `blur` only once focus
has left the panel as well as the trigger, which `StaticSelect` already does:

```vue
<DataTable :columns="columns" :source="source" :state="state" :editing="editing">
  <template #editor:country="{ value, column, error, disabled, update, cancel, blur }">
    <StaticSelect
      :options="column.options"
      :model-value="value"
      :error="error"
      :disabled="disabled"
      :label="column.header ?? column.id"
      autofocus
      @update:model-value="update"
      @blur="blur"
      @keydown.esc="(event: KeyboardEvent) => { if (event.defaultPrevented || event.isComposing) return; event.preventDefault(); event.stopPropagation(); cancel() }"
    />
  </template>
</DataTable>
```

The `defaultPrevented` guard lets an open panel that already consumed Escape keep the edit. A
widgets `WSelect` goes in the same way once it emits `blur`.

## The pure functions

`core/editing.ts` is the write half of a column, with no reactivity and no components, so the same
rules hold whether a cell is edited through `useRowEditing` or by hand:

`editorFor`, `isColumnEditable`, `parseCellInput`, `validateCell`, `validateDraft`,
`applyCellValue`, `applyPatch`, `replaceRowIn`.

Two conventions run through all of them. **`undefined` means "will not parse"; `null` means
"blank"** — clearing a cell is a legitimate edit, typing `abc` into a number column is not. And
**nothing mutates a row**: `applyCellValue` and `applyPatch` return the next row, because rows are
handed out by reference and a caller's `shallowRef` only notices a replacement.

## What it costs

Nothing here touches the data pipeline. Opening a draft, typing into it, a draft that fails
validation and a save the server rejects all leave `filterRows`, `sortRows` and the aggregates
entirely alone; only a *successful* save moves rows, and it redoes the pipeline exactly once.
`tests/invalidation.spec.ts` pins that.

The draft store is a `shallowRef` around a `Map` of `reactive` states, and the split is the whole
performance story: the Map's identity changes only when a row opens or closes a draft, so a
keystroke does not invalidate every cell in the table, while the one row being typed into is deeply
reactive and re-renders on its own. Plain objects in the shallowRef would re-render all `pageSize`
rows per character; a deep `ref` would proxy every draft value twice over.

Styling hooks: `.vt-cell-editor[data-invalid]`, `.vt-cell-input`, `.vt-cell-checkbox`,
`.vt-cell-trigger`, `.vt-cell-editable`, `.vt-row-actions`, `.vt-row-error`, and
`.vt-tr[data-row-state]` — `dirty`, `saving` or `error`, drawn as a stripe down the row's leading
edge rather than a background, so it does not have to win against the stripe, tint, hover and
selection layers `.vt-td` already composes.

---

Live: the **Editing** tab of `pnpm demo` (`#editing`). Back to the [docs index](/).
