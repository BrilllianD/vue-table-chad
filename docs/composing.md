# Composing your own

<script setup>
import Example from './.vitepress/examples/composing.vue'
import HoistedStateExample from './.vitepress/examples/hoisted-state.vue'
</script>

<Demo :is="Example" />

<<< @/.vitepress/examples/composing.vue

The `TableRoot` slot hands you everything; the markup is yours. This renders cards, not a table,
using the same sort triggers, filter popovers and pager as the preset:

```vue
<TableRoot v-slot="{ rows, selection, total }" :columns="columns" :source="source" :state="state" selectable>
  <SortTrigger column-id="salary" label="Salary" />
  <ColumnFilterPopover column-id="department" type="enum" />

  <article v-for="row in rows" :key="row.id" @click="selection.toggle(row)">
    {{ row.name }}
  </article>

  <TablePagination />
</TableRoot>
```

Every primitive also takes explicit props that override the injected context, so it works with no
`TableRoot` at all:

```vue
<!-- a standalone pager for any list -->
<TablePagination :page="page" :page-size="20" :total="count" @update:page="page = $event" />
```

The live example at the top of this page is that shape with cards; the fully standalone form — no
`TableRoot` at all, every primitive fed by props — is
[`docs/examples/ComposedFromPrimitives.vue`](https://github.com/BrilllianD/vue-table-chad/blob/main/docs/examples/ComposedFromPrimitives.vue),
walked through in [Porting an existing table](examples/README.md).

## The primitives, and what each one slots

Every primitive reads the table context with `useTableContext()`, which returns `undefined` with
no `TableRoot` above, and then prefers whatever explicit props you passed — which is what makes
each of them usable standalone. Five read a whole model rather than a value and cannot do that:
`ColumnVisibilityMenu`, `RowGroupMenu`, `ActiveFilters`, `TableContextMenu` and `ColumnDragGhost`
call `requireTableContext()` instead and throw a named error outside a root.

What standalone leaves out, for the rest:

- `ColumnResizeHandle`: a double-click emits `reset` and nothing more; there is no layout to read
  the restored width from, so no `resize` follows.
- `ColumnFilterPopover`: without `facets` it loads none. Under a root an explicit
  `:model-value="undefined"` does not override the root's filter (it reads as "not passed"); clear
  it in the state to show an empty popover.
- `SortTrigger` and `ColumnFilterPopover`: under a root, `label` and `type` left off come from the
  column's `header` and `type`; standalone they fall back to the column id and a text filter.
- `TableGroupRow`: takes `columnLabel` for the grouped column's name; under a root it reads the
  column's `header`.

Every primitive that holds a value binds with `v-model` (`modelValue` / `update:modelValue`):
`ConditionFilter`, `ValueListFilter`, `ColumnFilterPopover`, `StaticSelect`, `AsyncSelect`,
`CellEditor` and `SelectionCheckbox`. A name also means one thing across them: `cursor` is the
`useCellCursor` model (`TableGrid`, `TableRow`) and `cursorMark` the per-cell mark (`TableCell`,
`TableHeaderCell`); `state` is the `TableState`, and a row's save status is `rowState`.

Every popover — `ColumnFilterPopover`, `ColumnVisibilityMenu`, `RowGroupMenu`, `TableContextMenu` — takes
`v-model:open`; the first three keep their own state when it is left unbound. Attributes on
`TableContextMenu` and `ColumnDragGhost` land on the panel and the ghost; `TableRoot` renders no
element of its own, so its slot receives them as `attrs` — `v-bind="attrs"` on your root element.

The slots below are the ones the preset's own slot table does not show, because `DataTable` fills
them itself. Reach for them when you assemble the rows and headers from the primitives directly:

| Primitive | Slot | Props | What it replaces |
| --- | --- | --- | --- |
| `TableRow` | `leading` | `row`, `selected` | The first cell — the preset puts the selection checkbox here. Rendered only when the slot is given, so the grid stays aligned with a `<colgroup>` that has no column for it. |
| `TableRow` | `trailing` | `row`, `rowState` | The last cell — the preset's row-edit Save/Cancel. Same rule: no slot, no cell. |
| `TableRow` | `cell` | `row`, `column`, `value`, `text`, `index` | Per-cell content, for every column at once; the preset routes its `cell:<id>` slots through it. |
| `TableHeaderCell` | default | `column`, `grouped`, `groupsCollapsed`, `fold` | The header label. `fold` is the call a grouped column's click makes. |
| `TableHeaderCell` | `resize` | `column` | Where the preset mounts `ColumnResizeHandle`. Left empty, the column has no drag handle. |
| `TableGroupRow` | `aggregate` | `column`, `result`, `text` | One aggregate figure inside a group header row. |
| `TablePagination` | `summary` | `pagination`, `total` | The "X–Y of Z" text. `pagination` is the whole `UsePagination`, so `firstRow` and `lastRow` are there. |

Primitives ship no CSS, with one exception you have to supply: `CellEditor` (the error alert),
`TablePagination` ("Rows per page") and `AsyncSelect` (the loading status) put screen-reader-only
text behind `.vt-visually-hidden`. The preset defines that class; a table built from primitives
alone must define it too, or the text shows on screen:

```css
.vt-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
```

Two primitives carry no slot of their own worth naming and are easy to miss. `TableCell` is one
`<td>` sharing the header's sticky and pin logic, so a hand-built row that uses it stays aligned
with a pinned header; `TableRow` renders one per column, and a row built without `TableRow` can
render them itself. `ColumnResizeHandle` is the pointer-and-keyboard resizer, a `separator` role
that emits `resize(columnId, width)`, with the width the layout actually stored, and `reset(columnId)`
on a double-click, and reads the width to start from off the header cell when the column declared
none. Alt+Arrow on it does nothing: the handle keeps every arrow key for itself.

## Without a component at all — `useTable()`

`TableRoot` is a thin thing: it calls `useTable()`, publishes the result with
`provideTableContext()`, and renders a slot. When you want the wiring but not the component — a
table whose markup shares nothing with the preset's, or several tables in an app that each assemble
their own — call it directly.

```ts
const table = useTable({
  columns: () => columns,
  source: () => source,
  state,                       // the state the source was built on
  selectable: () => true,
})
```

An option that can change takes a value, a ref or a getter — a composable has no props to watch, so
you supply the read. Function-valued options (`getRowId`, `isRowSelectable`) stay functions. The
rest are read once at setup, and `UseTableOptions` says which are which.

What comes back is the `TableContext` every primitive reads, plus `headerRows`, `cursor`,
`rowSelection` and `getRowKey`. Publish it if primitives beneath need to find it:

```ts
provideTableContext(table)
```

It also publishes the table's labels, so the primitives beneath render the table's wording.

`table.state` is the `state` you passed, not a copy, and a page change through either carries the
cell cursor.

Everything the preset does about grouping, selection gating, cursor seeding and layout persistence
happens here, so a hand-built table gets those rules rather than reimplementing them. What stays
with the component is what only a component can do: `provide`, and turning a change into an emit.

`useTable`'s `TRow` is unconstrained, so an ordinary `interface Row { … }` works — no index signature needed. The components are not: see [The row type constraint](getting-started.md#the-row-type-constraint).

## Hoisting state (URL, store)

Pass a ref and the table stops owning its state — it reads and writes yours. `readFromUrl` is the
one defined under [Hoisting the query into a URL or store](getting-started.md#hoisting-the-query-into-a-url-or-store):

```ts
const external = ref<QueryState>(readFromUrl() ?? createQueryState({ pageSize: 25 }))
const state = useTableState({ state: external })

watch(external, (q) => {
  const params = new URLSearchParams(location.search)
  params.set('q', JSON.stringify(q))
  history.replaceState(null, '', `${location.pathname}?${params}`)
}, { deep: true })
```

Mirroring is synchronous both ways, so reading `external.value` right after `state.setPage(3)`
gives you page 3.

Sort, filter or page the table below and the address bar follows; open or paste that link and the table follows. Back does not undo a query change: `replaceState` adds no history entry.
Nothing in the table knows the URL exists:

<Demo :is="HoistedStateExample" />

<<< @/.vitepress/examples/hoisted-state.vue

---

Live: the **Composed** tab of `pnpm demo` (`#composed`). Back to the [docs index](/).
