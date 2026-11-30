# Keyboard navigation

<script setup>
import Example from './.vitepress/examples/keyboard.vue'
</script>

<Demo :is="Example" />

<<< @/.vitepress/examples/keyboard.vue

A **cell cursor**: a focused cell you move with the arrow keys, ringed and crossed by a tint down
its column and across its row. On a table that can edit, `Enter` opens the cell's editor and
`Enter` again commits and opens the next cell down — so a column of numbers can be typed with
`Enter` alone, without reaching for the pointer. The arrows do the same out of an open editor.

```vue
<DataTable :columns="columns" :source="source" :state="state" :editing="editing" cell-cursor />
```

Off by default, and off means off: no `role="grid"`, no `tabindex`, no cursor attributes, and
editable cells keep the button that is their only keyboard route without one.

The editing session the cursor drives — drafts, validation, and what a save does — is
[Editing cells](editing.md); this page is only the navigation over it.

## The keys

| Key | |
| --- | --- |
| `↑` `↓` `←` `→` | one cell |
| `Home` / `End` | first / last column of this row |
| `Ctrl`+`Home` / `Ctrl`+`End` | first / last cell of the page |
| `PageUp` / `PageDown` | ten rows |
| `Ctrl`/`Cmd`+`←` / `→` | previous / next **page** |
| `Shift`+`←` / `→` | scroll one column sideways, cursor stays put |
| `Ctrl`/`Cmd`+`↑` / `↓` | scroll one screenful, cursor stays put |
| `=` | fold or unfold the [header band](column-groups.md) over this column |
| `+` (`Shift`+`=`) | open every band |
| `Enter` / `F2` | open this cell's editor |
| any character except `=` and `+` | open the editor **holding that character** |
| `Delete` / `Backspace` | open the editor **empty** |
| `Ctrl`/`Cmd`+`C` | copy this cell's text |
| `Ctrl`/`Cmd`+`V` | paste into this cell, and save it |
| `Esc` | cancel the edit, and hand the focus back to the cell |
| `Shift`+`F10` (or `ContextMenu`) | open the [right-click menu](context-menu.md) on this cell |

`=` acts on the band **closest to the cursor's column**, and unfolds before it folds:
a folded band leaves one column standing, that column is still inside the band, so the press that
closed a band is the press that reopens it. A fold that takes the cursor's own column away carries
the ring to the column the band left standing, rather than dropping it somewhere arithmetic. On a
column under no band — or under none that folds — the key does nothing at all.

The key is bare because every modified `=` is already the browser's zoom. The price is the only
two characters typing does not open an editor with: `=` and `+` fold instead. Both are still
editable — `Enter` or `F2` opens the cell first, and from there the keys mean themselves.

Copy and paste are the clipboard's own events rather than a key binding, so whatever gesture the
platform uses is the gesture that works, and inside an **open editor** both keep their ordinary
meaning: selecting part of the text and copying it is the browser's, not the table's.

Copy puts the text the cell *shows* on the clipboard — `column.format` and all — because that is
what the user is looking at. Paste is a typed edit that arrived all at once: the text goes through
the column's `parse` exactly as typing does, and the cell saves. A read-only cell refuses the paste
and does not claim the gesture; a value that fails validation leaves the editor open holding the
message, the same as any other failed save.

One cell, not a region: a pasted block would need a cell *range* to land in, and the cursor is a
single cell. A multi-line paste is stored as it arrived, minus the one trailing newline a
spreadsheet appends — a `textarea` column means its newlines.

And in an open editor:

| Key | |
| --- | --- |
| `Enter` | commit, and open the cell **below** |
| `Shift`+`Enter` | commit, and open the cell **above** |
| `Ctrl`/`Cmd`+`Enter` | commit, and open the cell to the **right** |
| `Ctrl`/`Cmd`+`Shift`+`Enter` | commit, and open the cell to the **left** |
| `↑` `↓` `←` `→` | commit, and open the cell that way — except in row mode (`EditMode` `'row'`), where the arrows stay with the control |
| `Alt`+`↓` / `Alt`+`↑` | open a dropdown's panel, and close it again |
| `Tab` | commit, and open the next editable cell |

Every one of these **opens the cell it lands on**, so a column of values is typed with `Enter`
alone and a run of them is crossed with the arrows, rather than a keystroke between each: the key
came out of an open editor, which is the user saying they are editing, and closing the cell they
asked to move to would only make them say it again. Only a move that starts *inside* an editor does
this — an arrow on a closed cell moves the cursor and nothing more, so the table is still crossed
read-only by anyone not already editing. A destination with no editor — a read-only column, or a
row the session vetoes — is simply moved onto; the cursor goes where the key said and stops there
rather than hunting past it for the next editable cell.

Typing is what starts an edit on a cell you land on closed: the
character you type *replaces* the cell's value rather than being appended to it, and `Delete` or
`Backspace` opens the cell cleared instead. The clear is a draft like any other, so `Esc` puts the
value back and it is the commit that persists it.

What "replaces the value" means depends on the control. A list has no text to type into, so a
character over a **select** picks the first option it names — matched against the label you can see,
then against the value behind it — and opens the cell unchanged when it names none. Over a
**checkbox**, or over a dropdown whose options have not loaded, it opens the cell unchanged too: a
character is not a boolean, and there is nothing yet to match against. `Delete` and `Backspace`
still clear, whatever the control.

A `<textarea>` keeps its own arrows, since that is how a caret crosses a line — `Home` and `End`
still reach both ends of a text box. A commit the server refuses stays put — moving would scroll
the message explaining the failure out from under you.

A dropdown keeps them only while its **panel is up**, which is the whole rule: open, the panel is a
listbox and the arrows walk it; closed, the control is a button with a label on it and the arrows
belong to the cursor again. `Alt`+`↓` and `Alt`+`↑` open and close it — the ARIA combobox
convention, and the one arrow gesture the cursor has never claimed.

So an editor the *keyboard* opened opens with its list **down**, and an arrow over a select cell
moves the cursor on the first press like an arrow over any other. The list is asked for: `Alt`+`↓`,
`Space` — the trigger is a real button — or a click. Two editors open with the list up, because
neither gesture has a claim on the arrows to protect: one opened by *typing*, where the character
has already picked an option and the list is what shows which, and one opened by a **click**, which
would otherwise spend a second click buying the first one back. With no cell cursor over the table
at all, nothing is competing for the arrows and the control opens as it does on a page.

That used to be an exemption by control *kind*, which meant a select trapped the cursor: with every
arrow swallowed, the only ways out of the cell were `Enter`, `Ctrl`/`Cmd`+`Enter`, `Tab` and `Esc`.
A native `<select>` reports no open state — there is no API for it — so making openness the
discriminator is what the custom dropdown bought. Opening the panel with the editor left that rule
answering "the listbox's" every time, which is the same trap wearing the better rule's clothes.

`Enter` on a cell with **no** editor still moves down. Enter always means "move on", and
additionally opens an editor first when the cell has one. `F2` means only "edit", so a read-only
cell ignores it.

In a `<textarea>`, `Enter` and `Shift`+`Enter` insert the newline the control exists for and
neither commits; the `Ctrl`/`Cmd` pair carries the commit and still means **down** and **up** there
rather than right and left. A multi-line cell with no way to commit and move down would be missing
the gesture people actually use, so down is what its one modifier buys. Down and up are simply
unreachable from a textarea — a consequence of the control, not a second convention.

`PageUp`/`PageDown` move ten rows and stay on the page, which is what they mean in a spreadsheet;
`Ctrl`/`Cmd`+`←`/`→` turns the page itself. The modifier is the whole difference between "the next
column" and "the next page", the same split `Home` and `End` already use for "this row" against
"the whole table". Ten rows is a fixed count rather than the page size, because with `page-size:
100` and twelve rows visible a `PageDown` of 100 would put the cursor somewhere nobody can see.

Turning the page keeps the cursor's **offset and column**: the third row of page 2 becomes the
third row of page 3. Paging is reading, and the eye is already at a height on the screen — putting
the ring back at the top would cost a second gesture to get back to it. A short last page clamps,
and a page turn that cannot happen moves nothing at all. It works whether or not the pager is
rendered: a keyboard route that only exists when a control is on screen is not a keyboard route.

**Every** page change does this, not only the keyboard one. A click on the pager, a new page size,
and a `setPage` from your own code (on the `state` you passed, which is `table.state`, or as a page
written to a hoisted query) all restore the cursor the same way, and the focus follows it
onto the new cell — the cell the caret was on has left the document, and leaving the focus behind
strands a keyboard user on `<body>`.

A new **sort, filter, search or grouping** keeps the offset too, and for the same reason: each of
them sends the table back to page 1, so the row the cursor was on is usually not on the page that
comes back. What differs is the caret. These are typed into a search box and clicked on a header
button, and both have to keep it — the box because you are still typing in it, the sort button
because a second Enter is how you reverse the direction it just set. So the ring moves and the
caret does not, unless it was already on a body cell, which is the keyboard user who wants to be
carried along. `Tab` reaches the ring wherever it went: it is the grid's one tab stop.

Over a **server** source the page does not arrive in the tick it was asked for, so the ring waits
with you: it stays on the row you were reading — that page is still what is rendered — and moves to
the same offset on the new one the moment it lands. A page turn whose request fails moves nothing at
all, leaving the ring where it validly is.

`Shift`+`←`/`→` is the third meaning of the same pair of keys, and the only one that moves neither
the cursor nor the rows: it scrolls the **viewport** one column, and the ring stays exactly where it
was. That is the point of it. On a table wider than its box the far columns were otherwise reachable
only by walking the cursor onto them — losing your place — or by reaching for the scrollbar with the
pointer. A press snaps the next column's left edge flush against the scroll box, past the pinned
band rather than under it, and the last press of all goes to the far end rather than stopping short
of a column wider than the box. `Ctrl`/`Cmd`+`Shift`+`←`/`→` stays a page turn rather than becoming
a fourth thing.

`Ctrl`/`Cmd`+`↑`/`↓` is its vertical twin, and the gesture a **virtual** table was missing: with no
pages, `Ctrl`/`Cmd`+`←`/`→` has nothing to turn, and the bare arrows step one row through however
many rows there are. It scrolls one screenful and leaves the ring where it is — which is what
separates it from `PageUp`/`PageDown`, where the cursor moves ten rows and drags the viewport along
behind it. A screenful is the box's height less the sticky header, which covers the top of it
permanently, and less one row of overlap, so the row you were reading is still on screen afterwards.

`Shift`+`↑`/`↓` stays deliberately unclaimed. It is the spreadsheet gesture for extending a
selection, and spending it on scrolling would take the obvious binding away from a feature the table
may yet grow.

Whichever way it moves, the ring is scrolled into view — the *least* that works, and clear of the
sticky header and of either pinned band rather than underneath them. Pinned cells are
`position: sticky` and sit over the content, and a browser's own focus scroll neither knows that nor
acts on a cell that is only half covered, so the grid asks for the scroll itself and the preset
tells the stylesheet how wide the bands are.

`Alt` is left alone by the cursor throughout, and that is what left `Alt`+`↓`/`↑` free for a
dropdown to open on: the two rules can never both answer one key. `Alt`+`←`/`→` is already the
keyboard reorder gesture on a header (see [Column layout](column-layout.md)), and in the body most
browsers spend it on history navigation.

## Escape inside a window or modal

The columns menu, the group-by menu, the filter popover and the right-click menu each close on
`Esc`, and the `Esc` that closes one stops there: it is `preventDefault`ed and does not bubble. A
table inside a dialog window or modal therefore closes the menu first, and the window only on the
next `Esc`.

An `Esc` that closes nothing, and one that ends an IME composition, is left alone for the page. A
host's own Escape handler should listen in the bubble phase and skip events with `defaultPrevented`
(or `isComposing`) set. A capture-phase handler on `document` or `window` runs before the overlay
and cannot see it consume the key. The cell editor and the select's list already worked this way
(the `Esc` row in [The keys](#the-keys) is unchanged).

## One tab stop, not one per cell

The grid uses a **roving tabindex**: exactly one cell carries `tabindex="0"` and every other cell
carries `-1`. Tab enters the table once and lands on the cursor; Tab again leaves it. Without a
cursor an editable cell is reachable only through the `<button>` inside it, which means one tab
stop per editable cell — with a cursor that button is gone, because the cell itself is the focus
target and a nested focusable inside a `gridcell` would be one stop too many.

A table nobody has clicked yet still needs a way in, so the first cell nominates itself as the tab
stop before any cursor exists. That is what `useCellCursor` does on its own, and what a
hand-assembled grid gets: the tab stop with no ring, because nothing has been focused and nothing
should claim to be.

`DataTable` goes one step further and starts the cursor on that first cell rather than leaving it
unset, so a table asked for a keyboard looks like it has one before you press a key. Silently —
the ring appears, the caret does not move, and the page you were on keeps it. Say where it should
start instead with `initial-cursor`:

```vue
<DataTable :columns="columns" :source="source" :state="state" cell-cursor
           :initial-cursor="{ rowId: 42, columnId: 'salary' }" />
```

A row that is not on this page is not an error. The cursor keeps the position — the row may come
back when you page or re-filter — and the tab stop falls to the first rendered cell meanwhile.

On a page where the table *is* the point, `autofocus-cursor` hands it the caret on load, so the
arrow keys work on the first press with no Tab and no click:

```vue
<DataTable :columns="columns" :source="source" :state="state" cell-cursor autofocus-cursor />
```

Off by default, and the default is the important half: a table that took the focus on mount would
scroll itself into view and swallow the first keystroke on every page where it is one thing among
several. It is asked for exactly once, and not until there is a cell to give the caret to — a
server source has none at mount — so a table still fetching its first page takes the focus when the
rows land rather than not at all. Once only: the re-filter three keystrokes later must not pull the
caret back out of the search box.

The cells get no `role` of their own. HTML-AAM already maps a `<td>` to `gridcell` rather than
`cell` once its table is exposed as a grid, so writing it per cell would add an attribute to every
cell on the page to say what the platform already says.

## Where the cursor is

A position is a **row id and a column id**, never a pair of indices:

```ts
interface CellPosition { rowId: RowId; columnId: string }
```

An index is meaningless the moment the rows move underneath it. An id is not, so the cursor stays on
the row you put it on while that row travels — the same reason
[an open draft](https://github.com/BrilllianD/vue-table-chad/blob/main/README.md) survives a re-sort. Everything that reads a position — the ring, the row
cross, an editor, a copy — reads it as the pair of ids.

Where the *table* puts the cursor is a separate question, and it has a different answer: a page turn
and a query-shape change both re-place it at the offset it had, as above. The identity is what makes
the cursor survive being moved about; the offset is what decides where it is moved to.

The cursor walks the rows **as rendered**, which matters as soon as anything is grouped: the source
returns a page in one order and the screen shows it banded in another. Arrow down through a band
boundary and the cursor steps from the last row of one band to the first row of the next, never
onto a band header — a header is not a row. A folded band's rows are not rendered at all, so the
cursor steps over the band rather than into it. Hidden columns and the columns a folded header band
is withholding are skipped for the same reason.

Movement **clamps**. It does not wrap, and it does not page: falling off the bottom of a page into
a fetch is a different feature with a different failure mode, namely rows that have not arrived yet.

## Building one yourself

`DataTable` takes a boolean because the cursor carries no callbacks — unlike an editing session,
there is nothing to configure. Assembling a table from primitives, build it directly:

```ts
// `renderedRows` and `visibleColumns` are getters or refs for what you actually
// render, in that order; `getRowId` is the same function you gave the source.
const cursor = useCellCursor(renderedRows, visibleColumns, { getRowId })
```

Hand it to `<TableGrid>`, which owns the keyboard and the focus, and to each `<TableRow>`, which
marks its own cells:

```vue
<!-- `onActivate` receives the cell and the event; open your editor there. -->
<TableGrid :columns="columns" :cursor="cursor" @activate="onActivate">
  <tbody>
    <TableRow v-for="row in rows" :key="row.id" :row="row" :columns="columns" :cursor="cursor" />
  </tbody>
</TableGrid>
```

`rows` has to be the list you are actually rendering, in the order you are rendering it — that is
the one thing the composable cannot work out for itself, and it is why `TableRoot` builds its own
rather than accepting one.

`TableGrid` **reports** `activate` (Enter, `F2`, a printable key, a left click) rather than
acting on it, because
opening an editor needs an editing session it may not have. It reports `page-move` for the same
reason: paging needs a data source and a query, and a grid that assumed one could not be used on
its own. `useCellCursor` never imports `useRowEditing` and never will: a cursor is useful on a
read-only table, and a table can edit with no cursor.

To take the cursor along with the page yourself, read the offset *before* the page changes — there
is nothing left to read it from afterwards — and hand it to `anchorAt`:

```ts
// `pagination` from `usePagination`, `pages` the -1 or 1 that `page-move` reported.
const offset = Math.max(0, cursor.rowOffset.value)
const replacing = cursor.rowIds.value
pagination.go(pagination.page.value + pages)
cursor.anchorAt(offset, cursor.columnId.value, { focus: true, replacing })
```

`anchorAt` waits until the rendered rows are ones it has not already seen, and `replacing` is what
tells it which those are. Naming the outgoing page is what makes this work against a server source:
"are there rows yet" is answered "yes" by the very page you are turning away from, and with
`keepPreviousData` that page stays on screen for the whole fetch. So the ring holds on the row you
were reading until the new page lands, and then appears at the same height on it.

`cancelAnchor()` drops an anchor that is still waiting. A page whose fetch never arrives leaves one
armed, and the next rows to land need not be that page's — a new search produces rows too, and
resolving there would move the ring for a page turn you had already given up on. `DataTable` handles
this for you on a query-shape change: with a cursor to keep it arms a fresh anchor, which replaces
the stale one, and with none it cancels.

The pure half is exported too, for a key map of your own:

```ts
cursorMoveFor(event)              // what a key press asked for, or undefined
commitMoveFor(event, editorKind)  // where an Enter that commits should land
pageMoveFor(event)                // -1, 1, or undefined — a page turn
scrollMoveFor(event)              // -1, 1, or undefined — a sideways scroll
viewportMoveFor(event)            // -1, 1, or undefined — a screenful of scroll
nextPosition(from, move, rowIds, columnIds)   // where that lands, clamped
nextScrollLeft(scrollLeft, inset, boundaries, direction, maxScrollLeft)  // and where that does
nextScrollTop(scrollTop, viewportHeight, maxScrollTop, direction, inset, rowHeight)
```

The five decoders are exclusive: no gesture is claimed by more than one, which is why a caller can
try them in any order and act on the first that answers. `tests/cellCursor.spec.ts` proves it by
running every key against every combination of modifiers and failing if two of them answer.

`nextScrollLeft` is the arithmetic behind `scrollMoveFor` with the DOM taken out of it. `boundaries`
are the left edges of the columns that actually scroll and `inset` is the width of the left-pinned
band, both measured by the caller — declared widths part company with rendered ones as soon as a
`<colgroup>` carries a column the caller did not declare, which is exactly what the preset's
selection and actions columns are.

`nextScrollTop` is the same for the vertical gesture: a step is the viewport less `inset` — the
sticky header, which sits over the top of the scrollport — less one row of overlap, clamped at both
ends, and `undefined` when the box is already there.

`cursorMoveFor` takes a structural gesture rather than a `KeyboardEvent`, so a key table can be
tested with a plain object and with no DOM at all.

## What it costs

Nothing the row pipeline can see. Moving the cursor is layout, like a resize or a pin: it writes
one `shallowRef` and reads two lists that are already page-sized. `tests/invalidation.spec.ts`
asserts all four O(dataset) counters stay at zero across an arrow, a `Home`/`End`, a `PageDown` and
a `Ctrl`+`End`, and that a re-sort under a set cursor still costs exactly one sort pass. Turning
the page with `Ctrl`+`←`/`→` costs what turning it by the pager costs — it is the same `setPage`,
and the suite says so rather than assuming it.

The two scroll gestures cost less still: they write no reactive state at all. `Shift`+`←`/`→` and
`Ctrl`/`Cmd`+`↑`/`↓` each end in one assignment to the scroll box, and a press that would land where
the box already is writes nothing — so holding either key at the end of its travel costs no scroll
events either.

Within the page, a row subscribes to two *fields* of the cursor rather than to its position, so a
vertical move leaves them identical for every row but two and the rest stop at a string compare.

## Styling

The ring and the crosshair are `--vtc-*` variables like everything else — see
[Styling](styling.md#the-cell-cursor).

Live: the **Cell cursor** tab of `pnpm demo` (`#cursor`). Back to the [docs index](/).
