# Labels and i18n

<script setup>
import Example from './.vitepress/examples/labels.vue'
</script>

<Demo :is="Example" />

<<< @/.vitepress/examples/labels.vue

Every string the library renders — button text, placeholders, empty and error
states, the `aria-label`s screen readers announce, the validation messages the
core writes — comes off one record. Override the keys you have translations for
and leave the rest; what you leave falls back to English rather than rendering
blank.

```ts
import type { TableLabelOverrides } from '@brillliand/vue-table-chad'

const fr: TableLabelOverrides = {
  search: 'Rechercher…',
  searchAllColumns: 'Rechercher dans toutes les colonnes',
  noRows: 'Aucune ligne',
  rowsPerPage: 'Lignes par page',
  rowRange: (first, last, total) => `${first}–${last} sur ${total}`,
}
```

```vue
<DataTable :columns="columns" :source="source" :state="state" :labels="fr" />
```

That is the whole surface for the preset. The prop is a `Partial`, it is
reactive, and swapping it re-renders in place — no remount, no key trick.

## Shipped locales

Five languages ship complete, behind their own entry point:

```ts
import { es, ja, ru, tr, zhCN } from '@brillliand/vue-table-chad/locales'
```

| Export | Language |
| --- | --- |
| `ru` | Russian |
| `tr` | Turkish |
| `es` | Spanish |
| `ja` | Japanese |
| `zhCN` | Simplified Chinese |

Each bundle also sets `locale` (`ru-RU`, `es-ES`, `ja-JP`, `tr-TR`, `zh-CN`), which drives number reading and
sort order; see [Number format and sort order](#number-format-and-sort-order).

Each is a whole `TableLabels`, not a `Partial`, so there is nothing to merge and
nothing left in English — the filter operators and the cell-editor parse messages
the core owns are translated too:

```vue
<DataTable :columns="columns" :source="source" :state="state" :labels="ru" />
```

They are a separate entry point on purpose. The locales import no runtime value
from the library, so a consumer who imports none downloads none — `pnpm size`
budgets `dist/locales.js` on its own line, and adding a language is visible
there rather than hidden in the main bundle.

Completeness is enforced rather than intended. The type fails to compile when a
flat key is missing, and `tests/locales.spec.ts` covers what the type cannot see:
the nested `operators` and `parse` maps, a label function that drops an argument
it was handed, and the pin sides `pinState` interpolates. A locale covering nine
tenths of the record would render the last tenth in English with nothing saying
which tenth, which is worse than no locale at all.

Your language is not there? Write the `Partial` below — it is the same prop.

## Setting the language once, for the whole app

Handing `:labels` to every table is the same locale written out once per table,
and one of them is eventually forgotten. Install it at the app root instead:

```ts
// main.ts
import { createApp } from 'vue'
import { createTable } from '@brillliand/vue-table-chad'
import { ru } from '@brillliand/vue-table-chad/locales'
import App from './App.vue'

createApp(App).use(createTable({ labels: ru })).mount('#app')
```

`createTableLabels(ru)` is the deprecated spelling of the same call, removed at 1.0. One
`createTable` call can also carry `locale` (which outranks the locale inside `labels`) and `theme`
(the default palette of every `DataTable` without a `theme` prop). Do not install
`createTableLabels` beside a `createTable` that carries `labels` or `locale`: both provide the same key, Vue warns, and the later one wins.

Every `<DataTable>`, every `<TableRoot>` and every bare primitive in the app now
renders Russian with nothing passed down:

```vue
<DataTable :columns="columns" :source="source" :state="state" />
```

A `labels` prop still wins, and wins **per key** — it is merged over the
inherited record rather than over English, so a table that rewords one string
keeps the rest of the app's locale:

```vue
<!-- this table's search box only; the other ~120 strings stay Russian -->
<DataTable :labels="{ search: 'Искать сотрудника' }" … />
```

The plugin takes a ref or a getter as readily as a plain record, so a runtime
language switch re-renders every table in place:

```ts
// locale.ts
import { shallowRef } from 'vue'
import { ru } from '@brillliand/vue-table-chad/locales'
import type { TableLabelOverrides } from '@brillliand/vue-table-chad'

export const locale = shallowRef<TableLabelOverrides>(ru)

// main.ts
createApp(App).use(createTable({ labels: locale })).mount('#app')

// anywhere later
locale.value = es
```

Driving it off an existing i18n setup is the same shape — the plugin re-reads
whatever the getter returns:

```ts
app.use(createTable({ labels: () => (i18n.global.locale.value === 'ru' ? ru : DEFAULT_LABELS) }))
```

Building a table out of `useTable` rather than the preset? Called in a
component's setup, that composable inherits the app record too, and its `labels`
option is merged over it per key:

```ts
const table = useTable({ columns: () => columns, source: () => source, state })
```

Called outside a setup, where the plugin cannot be read, it merges over English;
see [Below the preset](#below-the-preset).

`TableLabelsKey` is exported for the same reason `TableContextKey` is: the
plugin publishes on it, so a consumer with a reason to provide the record
themselves — a micro-frontend with no root it owns, a Storybook decorator — can
`app.provide(TableLabelsKey, shallowRef(mergeLabels(ru)))` and get the identical
result.

## One string, two knobs

Eight props and options set a string that a `TableLabels` key also sets; the last one has no
key.

| Prop or option | Label key | Which wins |
| --- | --- | --- |
| `DataTable` `footerLabel` | `footerLabel` | The prop. |
| `DataTable` `emptyMessage` | `emptyMessage` | The prop. |
| `DataTable` `loadingMessage` | `loading` | The prop. |
| `DataTable`, `TableRoot` and `useTable` `blankGroupLabel` | `blankGroup` | The prop. |
| `RowGroupMenu` `label` | `groupBy` | The prop. |
| `ColumnVisibilityMenu` `label` | `columns` | The prop. |
| `AsyncSelect` and `StaticSelect` `placeholder` | `selectPlaceholder` | The prop. |
| `useRowGrouping` `blankLabel` | none | The option. Unset, it falls back to the English `DEFAULT_LABELS.blankGroup`, not to the table's labels. |

The prop wins in every row. A string set through a prop stays put when the locale
switches, so leave the prop unset and set the key to have it translate. Every key
in the table above follows a locale switch, `blankGroup` included. One prop is also read only once:
`blankGroupLabel` is read when the table is set up, so changing it later does not
change the blank group caption.

## Number format and sort order

The table follows the app's language, not the browser's. A Russian app opened in an `en-US`
browser would otherwise read `5,5` in a number cell as `55`, because `,` groups there. One
`locale` (a BCP 47 tag) decides, and the first of these that is set wins:

1. the `locale` option of `useTable` or prop of `TableRoot` and `DataTable`;
2. `locale` in the labels (the prop merged over the plugin's bundle, so
   `app.use(createTable({ labels: ru }))` sets `ru-RU` app-wide);
3. the runtime's own locale.

The value must be a well-formed BCP 47 tag. A malformed one (`'en_US'`) throws a `RangeError` from
`Intl` while rendering; a well-formed tag the runtime does not support falls back silently.

Number entry follows the locale's separators, so under the `es` bundle (`es-ES` groups with `.`,
decimal `,`) a typed `5.5` reads as `55`, where 0.6.1 in an `en-US` browser read `5.5`. An app that
wants the old reading passes its own `locale`.

It drives how the cell editor reads and groups numbers, aggregate numbers without
`aggregateFormat`, text and enum sort order on client grouping, and the order of the value
checklist of a column without `options`. It is never rendered, and rewording a label does not
re-sort.

A `useLocalDataSource` created in a component's setup inherits the plugin's locale. A per-table
`locale` prop does not reach a source the app built, so pass the same value there:
`useLocalDataSource(rows, columns, state.query, { locale: 'ru-RU' })` (a ref or getter works, and
re-sorts once when it changes). Text `min` and `max` aggregates still compare with the runtime's
collation.

## Why some keys are functions

Any label that interpolates is a function rather than a string with `{}`
placeholders in it:

```ts
rowRange: (first: number, last: number, total: number) => string
expandGroup: (columnLabel: string, groupLabel: string) => string
searchIn: (label: string | undefined) => string
```

A template string fixes the order of its parts in English. A function does not:
French writes `1–10 sur 240`, German `1–10 von 240`, and a language that puts
the noun last can reorder them outright. The same reasoning splits the
expand/collapse pairs into two whole messages — `expandGroup` and
`collapseGroup` — instead of one message with an `Expand`/`Collapse` word
concatenated onto the front of it.

Two keys are nested records rather than flat strings, and they merge one level
deeper than the rest, so overriding a single operator keeps the other fifteen:

```ts
const labels = { operators: { contains: 'contient' } }
// merged.operators.between is still 'is between'
```

`operators` is keyed by `ConditionOperator` and `parse` by `ColumnDataType` —
the messages a cell editor produces when a typed value will not parse.

## Below the preset

`DataTable` forwards the prop; `TableRoot` takes the same one, and `useTable`
the same option:

```ts
const table = useTable({ columns: () => columns, source: () => source, state, labels: () => fr })
```

A getter, matching `columns` and `source`, so a locale switch is reactive at
every layer.

`DataTable`, `TableRoot` and `useTable` merge their labels over whatever
`createTable` installed, rather than over English: the app-wide record is
the base, the prop or option is the override, per key. `useTable` and
`useRowEditing` do so when they are called in a component's setup, where the
plugin can be read; called outside one, they merge over English.
`provideTableContext(table)` publishes the table's labels with its context, so
the primitives beneath a hand-built table render the same wording as its
pipeline.

Primitives read the record out of an injection rather than a prop, on a key of
their own — `provideTableLabels` / `useTableLabels` — for the reason the theme
uses its own key: a caller assembling a table by hand should not have to satisfy
a full `TableContext` to translate a pager.

```vue
<script setup lang="ts">
import { computed } from 'vue'
import { mergeLabels, provideTableLabels } from '@brillliand/vue-table-chad'

provideTableLabels(computed(() => mergeLabels(fr)))
</script>

<template>
  <TablePagination :page="page" :page-size="25" :total="total" />
</template>
```

A primitive with no provider above it renders English rather than failing, which
is the standalone contract every primitive keeps. `useTableLabels()` returns
`DEFAULT_LABELS` when nothing was provided.

## The pure functions

`core/` cannot inject, so the functions that produce messages take the record as
a trailing argument defaulting to `DEFAULT_LABELS`:

```ts
validateCell(value, column, row, labels)
```

`useRowEditing` takes a `labels` option of its own, because an editing session is
built before the table it belongs to and handed in. A session handed to a table
words its messages in that table's `labels` and locale, with its own `labels`
option laid over them; one never handed to a table inherits the app-wide record.

One label is not purely presentational: `blankGroup`, the caption on the group
holding rows whose grouped value is empty. It is part of each blank group's header,
so changing it, by a locale switch or a new `labels` record, rebuilds the group tree
once, in place; the filter, the sort and the group counts are not redone, and
rewording any other key rebuilds nothing. `useTable`'s `blankGroupLabel` option
outranks it and is read once, when the table is set up.

## What keeps it honest

`tests/labels.spec.ts` reads the source of every component and every core module
and fails on a hardcoded string: an `aria-label`, `placeholder` or `title` holding
a literal, a rendered text node holding a word, a core module holding a sentence.
It names the file and the line. Icons (`×`, `‹`, `↑` and the rest) and
developer-facing text (`devWarn`, `new Error`, `console`) are allowlisted; nothing
else is.

The point is that the record cannot drift behind the components. A string written
directly into a template fails the build the moment it is written, rather than
being discovered later by a consumer who cannot translate it.

## The default record

`DEFAULT_LABELS` is exported and frozen. Read a key off it to see today's English,
or spread it as the base of a full translation:

```ts
import { DEFAULT_LABELS, mergeLabels } from '@brillliand/vue-table-chad'

DEFAULT_LABELS.noRows           // 'No rows'
mergeLabels(fr).operators.between // 'is between' — untouched by the override
```

Keys are named for the *role* a string plays, never for the English it holds
today, so rewording a default is not a breaking rename.

---

Live: the **Labels** tab of `pnpm demo` (`#labels`). Back to the [docs index](/).
