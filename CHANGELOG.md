# @brillliand/vue-table-chad

Releases up to 0.6.0 are described in their `Release version` commits
(`git log --grep '^Release version'`).

## Unreleased

- **Breaking:** every option of `useTable` that can change — `columns`, `source`, `labels`, `locale`, `selectable`, `cellCursor` and the rest — takes a value, a ref or a getter (`MaybeRefOrGetter`), as `useRowEditing`'s options already do; getters keep working. `getRowId` and `isRowSelectable` stay plain functions. Code that reads an option back off a `UseTableOptions` object reads it with `toValue` instead of calling it. (#48)
- **Breaking:** `useTable` returns the `state` you pass it instead of a copy with its own `setPage` and `setPageSize`, and the cell cursor follows every page and page-size change on that state — your own `state.setPage`, the pager, or a page written to a hoisted query ref — where it used to follow only `table.state`. The page-1 reset of a sort, filter, search or grouping, the clamp to the last page and virtual mode's page size still leave the caret where it is. Code that compared `table.state` with its own state, or relied on `state.setPage` leaving the cursor behind, sees the change. (#46)
- **Breaking:** `useRowGrouping`'s `collapsed`, and so `useTable`'s returned `grouping.collapsed` and the preset's `groupsCollapsed` prop (`collapsedByDefault`), always lists the collapsed group keys; under `collapsedByDefault` or after `collapseAll()` it used to hold the expanded ones, so a saved list restored the opposite fold state. In that mode `collapsed` is read from the bands on hand and a write to it is ignored with a development warning; the open bands are a new writable `expanded`, seeded by a new `initialExpanded` option, and `initialCollapsed` is ignored under `collapsedByDefault` (pass those keys as `initialExpanded`). Checking whether a band is folded no longer scans the list. (#42)
- **Breaking:** `parseCellInput` on a `type: 'date'` column returns the cell's own kind: a `Date` cell gets a `Date` on the typed day keeping its local time of day, a timestamp cell the matching timestamp, and any other cell the `YYYY-MM-DD` string as before, so editing or pasting into a `Date` or timestamp column no longer turns its value into a string. (#68)
- **Breaking:** `StaticSelect`, `AsyncSelect` and `CellEditor` take `modelValue` and emit `update:modelValue` instead of `value` / `update:value`, and `SelectionCheckbox` takes `modelValue` and emits `update:modelValue` (same `[checked, event]` payload) instead of `checked` / `change`, so `v-model` works on every value primitive as it already did on the filters. Replace `:value`/`@update:value` (or `v-model:value`) and `:checked`/`@change` with `v-model` or `:model-value`/`@update:model-value`. (#49)
- **Breaking:** `TableCell` and `TableHeaderCell` take the per-cell mark as `cursorMark` instead of `cursor`; `cursor` now always means the `useCellCursor` model (`TableGrid`, `TableRow`). Rename the prop where you render cells yourself. (#49)
- **Breaking:** `TableRow`'s save status is `rowState` instead of `state`, on the prop and on the `trailing` slot, and `DataTable`'s `rowActions` slot hands it as `rowState`; `state` now only ever means the `TableState`. `TableGroupRow` and `TableDetailRow` count the cells before the columns with `leadingCells` instead of `leading`, beside `trailingCells`; `leading` is only `TableRow`'s slot. (#49)
- **Breaking:** `SortTrigger` emits `sort` instead of `toggle`, the event `TableHeaderCell` already emits with the same payload, and `VirtualBody`'s `measure` prop is `measureRows`, as on `DataTable`. (#49)
- **Breaking:** `DataTable` and `TableRoot` emit `selectedRowsChange` (`@selected-rows-change`) instead of `update:selectedRows`, which had no prop to update; the lazy gate is unchanged and there is no alias for the old name. (#50)
- **Breaking:** `DataTable`'s slots are typed over the row, so a template reading a field the row lacks, or `detail` and `editor:<id>` props that do not exist, stops compiling. (#50)
- **Breaking:** `DataTable`'s `contextMenu` slot hands `rowId` as the row's own id (`getRowId`, else its `id`) whether or not `cellCursor` is on; without a cursor it used to be the id as text, or the row's index for a row with no id. A table of rows with no `id` and no `getRowId` no longer throws on a right-click; the slot gets `rowId` `undefined` there and the menu leaves out the filter-by-value and copy items. (#38)
- Added: `DataTable` and `TableRoot` take `query`, `selection` and `columnOrder` props beside their `update:` events, so `v-model:query`, `v-model:selection` and `v-model:column-order` work inbound as well; `selectionState` wins over `selection` when both are bound. `DataTable` gets a `header:<columnId>` slot for the label, `index` on `cell:<columnId>`, and eight more members on its template ref (`state`, `columns`, `cursor`, `pagination`, `dnd`, `grouping`, `editing`, `source`). (#50)
- Changed: `pageSize` and `isRowSelectable` follow changes on a mounted table; `getRowId`, `groupsCollapsed` and `blankGroupLabel` are documented as read once. A later `pageSize` change now overrides a caller-supplied `state` (it used to be ignored when `state` was supplied), so a caller binding both `state` and a `pageSize` it also writes through `state` should drop one; a `query` carrying a `pageSize` no longer overrides the dataset-sized page of a `virtual` table. (#50)
- Added: `ColumnFilterPopover`, `ColumnVisibilityMenu` and `RowGroupMenu` take an optional `open` prop and emit `update:open`, so `v-model:open` opens and closes their panel from outside as it already did on `TableContextMenu`; left unbound they keep their own state. `CellEditor` exposes `focus()`, which focuses its control the way `autofocus` does. (#49)
- Fix: a `class`, `style` or other attribute passed to `TableContextMenu` or `ColumnDragGhost` lands on the menu panel or the drag ghost instead of being dropped with a development warning; `TableRoot`, which renders no element, hands its attributes to the slot as `attrs` to bind where the caller wants them. (#49)

## 0.7.2

- Fix: the search box of a `StaticSelect` list, of `useStaticOptions` and of a column's value checklist ignores accents, so `zoe` finds `Zoë`; the global search box does not fold accents; in development, the memory of warnings already shown is capped, so a long-running server rendering many distinct column ids no longer grows it without bound; `useStaticOptions` returns a raw source as `useAsyncOptions` does, so it keeps working inside a reactive column array; the error for a row with no `id` names `getRowId` instead of `useRowSelection`, which it also came from in editing, the cell cursor and expansion. (#59)
- Fix: an editing session handed to a table takes the table's `getRowId` when it has none, so rows keyed by something other than `id` can be edited, refreshes the table's current source after a save rather than the one it was built with, and words its messages in the table's labels and locale; `useColumnDnd` listens on the window its press came from instead of the global one, so a header inside an iframe drags (a press with no window, neither `view` nor a node, is ignored rather than arming a drag nothing can clear), and a session whose table is gone returns to standalone behaviour. (#48)
- Changed: the sort arrow reads a new token, `--vtc-sort-glyph-size` (11px, from `--vtc-font-size-xs`), and `--vtc-font-size-3xs` drops to 10px so the type ramp no longer runs backwards by name; a theme that set 3xs to size the arrow sets the new token instead. The popover gap, the viewport inset, button, search-box and chip padding and the row error's size are read from the scales (the row error, `.vt-row-error`, now uses `--vtc-font-size-sm` and no longer scales with the cell font), and `columnRules` / `bandRules` write `var(--vtc-stroke-1)`, so retheming a scale moves them; the group-by and columns menu rows are 2px taller, matching the select list. `docs/styling.md` lists the state attributes the preset keys on and the token names that break its naming rule. (#58)
- Fix: theme tokens set inline on a `DataTable` (`:style="defineTheme(...)"` or a `style` binding) now reach the filter panel, the select list, the context menu, the columns and group-by menus and the column drag ghost, which are teleported to `<body>`; a stylesheet rule on `.vt-datatable` still does not, and `docs/styling.md` no longer says it does; the dark palette and the 21 dark presets set `color-scheme: dark`, so native checkboxes, selects, date and number inputs and their popups render dark under `theme="dark"`, a dark OS or a dark `data-vtc-theme`; the light palette and the 9 light presets set `light`, so a light preset stays light under a dark OS; checkboxes take `--vtc-accent` through `accent-color`; the WebKit scrollbar rules style the select list's track, corner and thumb instead of painting its whole bar thumb-coloured, and the context menu's thumb brightens on hover like the other scrollers; the docs say a hover or cursor delta turns off at `0%` (a bare `0` dropped every background layer of the cell); `docs/styling.md` lists the seven `--vtc-` names the components write per element, which are not theme tokens, and `docs/composing.md` names `.vt-visually-hidden` as the class a primitives-only table must define. (#39)
- Fix: the preset marks the empty bound of a one-sided "between" condition with the danger colour, so it is visible why Apply keeps the filter panel open. (#86)
- Fix: under a `TableRoot`, a `ColumnFilterPopover` with no `type` opens the filter its column's type calls for (the value list for an enum) instead of a text one, and it, `SortTrigger` and `ColumnResizeHandle` with no `label` name themselves after the column's `header`; `ColumnDragGhost` outside a `TableRoot` throws the named `requireTableContext` error instead of rendering nothing; an explicit `index` on `SortTrigger` shows its badge; `TableGroupRow` takes an optional `columnLabel` for use outside a table. (#51)
- Fix: the value checklist in a column filter renders only the rows its list can show, so opening the filter on a column with 10 000 distinct values no longer mounts 10 000 checkboxes, and each value is formatted once per facet list instead of three times per render. (#69)
- Fix: reopening an `AsyncSelect` no longer fetches and appends another portion, and closing it clears the search term; the blank choice is reachable from the keyboard (arrows, Home, End, Enter); a value that matches an option only as text (`'3'` against `3`) is labelled in the trigger instead of showing the raw value; Home and End skip disabled options and a new search clears the highlight; a failed first portion shows Retry without a Load more button beside it; option ids come from `useId()`, so they agree between server and client. (#30)
- Fix: the filter popover, group menu and column menu return focus to their trigger on Escape (and the filter popover on Apply or clear), the context menu to its cell on Escape or after an item; a `TableContextMenu` mounted open closes on an outside click and follows scrolling; the context menu closes when its cell scrolls away or its column is hidden instead of jumping to the corner; a rejected clipboard write from Copy no longer escapes as an unhandled rejection; scrolling a panel's own list no longer repositions it; the filter, group and column triggers carry `aria-haspopup="dialog"`, and a closed select's trigger no longer points `aria-controls` at a missing list. (#37)
- Fix: a cell-cursor table nested in another's detail row no longer moves, focuses or activates the outer table's cursor; a click on a `[role="button"]` or `<summary>` inside a cell no longer opens the cell's editor or selects the row; `Alt`+`←`/`→` on a header stops at the pin boundary instead of pinning or unpinning the column. (#38)
- Fix: a `TablePagination` inside a `TableRoot` and given no `page`, `page-size`, `total` or `sibling-count` shows the root's pagination, so the root's `sibling-count` reaches it; `DataTable` takes `sibling-count` and `page-sizes` for its pager; the page-size select always lists the current page size, so `page-size` 20 no longer leaves it blank; a pager given only `sibling-count` under a source that owns its paging shows one page rather than pages that change nothing. (#40)
- Fix: a paste into an editable cell emits `rowSaved` / `rowSaveError` like any other save, saves only the pasted cell (a draft already open is filled, not committed), and saves a pasted number as the number, whether formatted as the table shows it (`$120,000`) or plain (`1234.5`, as copied from a number column with no `format`), in every locale including those that group with `.` (es-ES, tr-TR); after a save the caret returns to the cursor cell instead of falling to `<body>`. (#34)
- Fix: `expandAll(rows)` adds to the open rows instead of closing every row it was not handed; the detail cache no longer copies itself on every write, so `expandAll` with `loadDetail` is linear; a toggle or `collapseAll` that changes nothing no longer re-renders the body; `loadDetail` receives `{ signal }`, aborted when `reload` overtakes a request or the table unmounts; `docs/detail-rows.md` documents the `{ signal }` argument of `loadDetail` and that the detail cache evicts nothing. (#36)
- Fix: with `expandable` and `show-footer` and no selection, the footer reserves the leading cell, so each aggregate sits under its own column. (#32, #64)
- Fix: a virtual table with `measure-rows` keeps measured row heights when the list changes (opening a detail panel, folding a band) instead of forgetting them and jumping; re-anchoring counts measured heights, so a fold lands on the band; changing `row-height` drops stale measurements and keeps the top row in view; the scroll container is corrected after the spacers resize, so unfolding a band near the bottom no longer clamps it; `VirtualBody` without `item-key` installs no anchoring watcher; the docs say the `rowHeight` prop wins over the `rowHeight` token in virtual mode. (#28)
- Fix: the auto column width probe no longer forces a layout when the rendered row count changes (a filter, a short last page, an infinite-scroll append); it runs on mount, on the first render with rows, for a newly shown undeclared column and on `remeasure()`. (#44)
- Fix: a `sortable: false` or grouped column header no longer announces `aria-sort="none"`; a reorderable header with neither sort nor filter takes focus so Alt+Arrow reaches it, and Alt+Arrow typed into a field inside a header no longer moves the column; the two header cells share one click guard. (#45)
- Fix: Alt+Arrow on a column resize handle no longer resizes and reorders at once, and the handle keeps every arrow key for itself; `ColumnResizeHandle` emits `resize` with the width the layout stored (rounded, clamped to `minWidth` and `maxWidth`), ends a drag on `lostpointercapture` or a move with no button held, emits a new `reset` event on every double-click (standalone and flex columns included), takes a `maxWidth` prop and carries `aria-valuenow`, `aria-valuemin` and `aria-valuemax`; a resize no longer re-runs every rendered cell's accessor and `format` per pointer move. (#43)
- Fix: changing a condition's operator off `between` no longer keeps its second bound, so a chip reads `is greater than 3` instead of `is greater than 3 and 5`; chips join conditions with the locale's `conjunctionAnd` / `conjunctionOr`, mention `includeBlanks` beside one or two values and skip incomplete rules; Apply on a `between` with one bound keeps the panel open and focuses and marks the blank input `aria-invalid` instead of closing on nothing; a server or infinite fetcher no longer receives rules with a blank operand, which local evaluation ignores. (#31)
- Fix: a number, date or boolean value its column cannot read sorts last in both directions instead of jumping to the top of a descending sort; a condition operand the column type cannot read (a half-typed `'-'`, an impossible date) is ignored as incomplete instead of hiding every row, and `isIncompleteRule` takes the column type to say so; `toNumber` no longer returns `NaN` for an invalid `Date`, `toBoolean(NaN)` is `undefined`, and `toTime` rejects impossible `YYYY-MM-DD` dates such as `2024-02-31` instead of rolling them into the next month. (#26)
- Fix: a state hoisted into an external ref (a store, the URL) now receives one write per change carrying the finished query instead of one per field, starting with a half-applied one; clearing filters that are not set no longer re-filters and re-sorts the rows; `clearSort` returns to page 1 as `setSort` does; `useTable` without a `state` warns in development that no data source reads the state it builds. (#46)
- Fix: a server-backed table whose page lies past the end of a shrunken result now moves to the last page instead of showing an empty body under the old count; a failed fetch with `keepPreviousData: false` clears the total with the rows; a virtual server table no longer refetches the same rows after a filter; a pager ellipsis never stands for a single page. (#24)
- Fix: `useAsyncOptions` labels every id a cell holds: a second label lookup no longer aborts the first and leaves its cells showing raw ids, and a lookup that failed is retried the next time a cell reads the id. (#29)
- Fix: `useInfiniteDataSource` starts the list over when its `pageSize` changes instead of fetching overlapping offsets, ends the list on an empty page even when `total` says more, and cancels an in-flight page when the query changes so a late append cannot skip pages of the new query; it declares the new optional `DataSource.ownsPaging`, so `useTable` gives it a one-page pager without `virtual`. (#25)
- Added: a server or infinite fetcher can return `groups`, whole-group counts by group path, and under `groupMode: 'server'` a band's `totalCount` reports them instead of the rows on the page; the new `GroupCount` type describes one entry; `DataSource.groupCounts` may now return `undefined`, and the server and infinite sources now provide it; `DataSource` declares an optional `filteredRows`, so a hand-rolled source holding every row gets cross-page `selectedRows` and a full export without matching an undeclared field. (#47)
- Fix: a nested header band no longer merges across a shallower column after a reorder; a folded band keeps a column the user has not hidden on screen, and the column menu never hides the last column on screen; a column added after a layout was saved keeps its declared neighbour instead of landing at the end; a restored width respects the column's min and max; a layout change made as the table unmounts is saved; changing `groupBy` no longer carries folded bands over to the new column's same-named values: the keys below the first changed level are dropped as it changes, so write a saved `collapsed` list after setting `groupBy`, not before. (#27)
- Fix: a `labels` override may name single operators or parse messages (`{ operators: { contains: 'contient' } }`), as `docs/labels.md` shows; the prop, `createTable`, `useTable` and `useRowEditing` options and `mergeLabels` take the new `TableLabelOverrides` type, which accepts every `Partial<TableLabels>`. The five locales are in the API reference. (#52)
- Fix: the error a root-only primitive throws outside a `TableRoot` no longer offers explicit props it does not take; the docs name all five such primitives, the six panels that teleport, the five remembered layout fields and the `contextMenu` prop, slot and `expansion` ref, and their URL, custom-source, label and template-ref examples work as written. (#57)

## 0.7.1

- Added: `TableRoot` takes a `theme` prop, resolved like `DataTable`'s (the prop, else the `createTable` theme, else `'system'`), and hands it to the primitives it holds that teleport to `<body>`, so a hand-built table with a forced theme no longer opens its filter popover, select, menus and drag ghost in the OS palette. `TableRoot` renders no element, so the table's own markup still needs its own `data-theme`; bare primitives with no `TableRoot` read no theme. This supersedes the 0.7.0 note that `TableRoot` does not read the plugin's `theme`. (#52)
- Deprecated: `createTableLabels` (use `createTable({ labels })`) and the English alias constants `REQUIRED_MESSAGE`, `OPERATOR_LABELS`, `BLANK_GROUP_LABEL` and `SAVE_FAILED_MESSAGE` (use `DEFAULT_LABELS.required`, `.operators`, `.blankGroup` and `.saveFailed`, or the table's labels to follow the locale). They still work, carry a `@deprecated` tag and give no runtime warning; they are removed at 1.0. (#81)

## 0.7.0

- The README points to the guide for using the table with the other chad libraries. (#79)
- Added: `createTable({ labels, locale, theme })`, one app plugin like `createForms` and `createWidgets`: its `theme` is the default for every `DataTable` without a `theme` prop, so an app no longer writes `DataTable.props.theme.default`; `locale` outranks the labels' own; each option takes a ref or getter. `createTableLabels(x)` stays and equals `createTable({ labels: x })`. A table built from `TableRoot` or bare primitives does not read the plugin's `theme`. (#74)
- **Breaking:** `DataTable`'s `theme` prop defaults to `undefined` instead of `'system'`; it resolves to the `createTable` theme, else `'system'`, so with no plugin installed a table renders as before. Code that reads `DataTable.props.theme.default` gets `undefined`, and `:theme="undefined"` follows the plugin; writing that default still works and outranks the plugin. (#74)
- **Breaking:** `TableLabels` gains a required `selectRow` key, the accessible name of a row's
  selection checkbox, which was the English literal "Select row" in every locale; all five shipped
  bundles translate it. A record declared as a whole `TableLabels` must add it; a
  `Partial<TableLabels>` passed to `labels` or `createTableLabels` is unaffected. (#33)
- Fix: `useRowEditing` and `useTable` built in a component's setup merge their `labels` over the
  `createTableLabels` record instead of English, so editing messages (`required`, the parse
  messages, `saveFailed`) and a hand-built table follow the app's locale; `provideTableContext` now
  also publishes a `useTable` result's labels, so primitives beneath a hand-built table render its
  wording. A `provideTableLabels` call made before `provideTableContext` in the same component is
  now replaced by the table's labels. (#33)
- Changed: the doc comments of `OPERATOR_LABELS`, `BLANK_GROUP_LABEL`, `REQUIRED_MESSAGE` and
  `SAVE_FAILED_MESSAGE` now say they are the English values and do not follow `labels` or a locale;
  read the table's labels instead. (#33)
- Fix: the caption of the blank group now follows a labels switch (a `labels` prop or a
  `createTableLabels` ref) instead of keeping the language the table was set up with;
  `useRowGrouping`'s `blankLabel` also takes a ref or getter. (#33)
- Added: a Turkish bundle, `tr`, on the `@brillliand/vue-table-chad/locales` entry, with
  `locale: 'tr-TR'`, so numbers read `1.234,5` and text sorts the Turkish way under it. (#73)
- Added: a `locale` option on `useTable`, `TableRoot`, `DataTable` and `useLocalDataSource`, and a
  `locale` field the `ru`, `es`, `ja` and `zhCN` bundles set. It drives number reading and grouping
  in the cell editor, aggregate numbers without `aggregateFormat`, text and enum sort order and
  the value checklist order, instead of the browser's locale: under `createTableLabels(ru)` in an
  `en-US` browser, `5,5` now reads as `5.5`. The other side: number entry follows the bundle's
  separators, so an app on the `es` bundle (`es-ES` groups with `.`, decimal `,`) reads a typed
  `5.5` as `55` where 0.6.1, in an `en-US` browser, read `5.5`; an app that wants the old reading
  passes its own `locale`. `compareText`, `comparatorFor`, `computeFacets` and
  `formatAggregate` take an optional trailing locale, and `SortOptions` gains `locale`. (#16)
- Fix: table popovers, the context menu, the select editor's list and the drag ghost now sit on the
  overlay layer (`--vtc-z-popover` 9999, `--vtc-z-ghost` 10000) instead of 20 and 60, so they open
  above a dialog window or modal. The columns and group-by menus are teleported to `<body>` like
  the filter panel, so a window frame no longer clips them. Consumer CSS scoped under
  `.vt-datatable` (a descendant selector, or a token set only on `.vt-datatable`) no longer reaches
  those two panels; style them through `.vt-portal` or `.vt-datatable, .vt-portal`. A
  `data-vtc-theme` palette set on a wrapper element other than `<html>` no longer reaches them
  either; set it on `<html>`. (#37)
- Fix: the columns menu, the group-by menu and the filter popover now stop the Escape that closes
  them (preventDefault and stopPropagation), as the right-click menu now also does, so a table
  inside a modal or dialog window no longer closes the window on the same key. An Escape that closes
  nothing, or ends an IME composition, still reaches the page. (#37)
- Added: the cell editor slot (`CellEditor` default slot and `#editor:<id>`) is handed `blur()`, the
  same report a built-in control makes when focus leaves it; in cell mode it commits the row, in row
  mode it does nothing. A slotted control with a teleported panel (a `StaticSelect`, a widgets
  select) can now commit on leave; `docs/editing.md` shows the recipe, including Escape. (#70)
- Fix: `rowDblclick` no longer fires for a double click on a control inside the row (a button,
  input, link, label, an open editor, the selection cell) or, while `editing`, on a cell that opens
  an editor (a plain double click only), so the detail-rows recipe no longer toggles a panel from
  them; a handler that relied on those double clicks stops receiving them. A double click on an editable select cell leaves its
  list open: `AsyncSelect` and `StaticSelect` no longer close on the second click of a double
  click. (#71)
- Fix: the docs and the `DataTable` doc comment no longer call the `style.css` import redundant.
  The published JS does not load the stylesheet, so
  `import '@brillliand/vue-table-chad/style.css'` is required wherever `DataTable` is used. (#72)
- **Breaking:** the table no longer pins `system-ui`: a new `--vtc-font-family` token, default
  `inherit`, gives the table, its popups and the drag ghost the page's font family, as widgets and
  dialog already do. Inside a `DataTable` the popups and the drag ghost follow the table's family,
  so a family set on a wrapper such as `#app` reaches them as it reaches the table; primitives
  used without a `DataTable` take it from `body`, so set it there, or set `--vtc-font-family` on
  `:root`. The family inside `--vtc-font` is now ignored; set `--vtc-font-family` instead, or
  `system-ui, -apple-system, "Segoe UI", sans-serif` to keep the old look. (#75, #80)

## 0.6.1

- Fix: the cell editor opens on the value the cell holds, and the number mask lets a Delete or
  Backspace through on exponent numbers (#20, #23).
- Fix: the save lifecycle. A successful save no longer aborts its own signal or swallows an
  `onSaved` throw (`commit` now rejects), cancelling an optimistic save rolls the edit back, typing
  is refused while a row is saving, the patch carries only the fields that changed, parse errors
  are kept, and `applyCellValue` keeps a class row's prototype (#23).
- Fix: selecting all matching rows honours `isSelectable`, and a range selection walks display
  order. In all-matching mode over a local source `count` is now `selectedRows.length`, the
  selectable matching rows; it used to be `total - excluded.length`, which also counted rows that
  `isSelectable` refuses (#21).
- Added: optional `rangeRows` in `UseRowSelectionOptions`, the rows a shift-range walks (#21).
- Fix: the values filter's Apply keeps values the checklist could not show (hidden by other
  filters or the search), applies only the checked matches under a search, is disabled while
  loading or when nothing among the matches is checked, no longer shows "no matching values" next
  to the blanks row, and ignores stale facet responses (#22).
- Fix: the published declarations compile for a consumer with `skipLibCheck: false`; the
  rolled-up `dist/vue-table-chad.d.ts` no longer contains a bare `GlobalComponents` (#65).
