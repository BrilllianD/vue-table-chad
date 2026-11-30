# Styling

<script setup>
import Example from './.vitepress/examples/styling.vue'
</script>

<Demo :is="Example" />

<<< @/.vitepress/examples/styling.vue

Primitives ship **no CSS** — they emit class names and `data-*` attributes only:

```css
.vt-th[data-sorted='asc']   { … }
.vt-th[data-sortable]       { … }   /* can be sorted, whether or not it is */
.vt-th[data-filterable]     { … }
.vt-th[data-pinned='left']  { … }
.vt-tr[data-selected]       { … }
```

State and capability are separate attributes on purpose: `data-sorted` says a column *is* sorted,
`data-sortable` that a click would. The preset styles both: the sorted column's header label and
its bottom edge take `--vtc-accent`, so overriding that border means matching the specificity of
`.vt-thead tr .vt-th[data-sorted]`, which is what clears the lighter rule drawn under a band's
header rows. The preset also draws `cursor: pointer` off the capability pair,
and off `data-grouped` and a collapsible band's `data-collapsible`, because a header that acts on
a click has to say so before the click. A column the rows are grouped by carries no
`data-sortable` at all — its click folds the band instead. Every attribute the preset keys on is listed under [State hooks](#state-hooks).

The default theme is a separate import. It is required with `DataTable`, whose published JS does not load it, and optional for primitives:

```ts
import '@brillliand/vue-table-chad/style.css'
```

Retheme by overriding the CSS variables on `.vt-datatable` (`--vtc-accent`, `--vtc-border`,
`--vtc-header-bg`, `--vtc-row-height`, …). Dark mode follows `prefers-color-scheme` unless you
[ask for a palette](#picking-a-palette).

The table takes its font family from the page, as widgets and dialog do. Set `--vtc-font-family`
on `:root` or `body` to pick another. Inside a `DataTable`, the filter panel, the menus, the select list and the drag ghost are
teleported to `<body>` but take the family the table computes, read each time one opens, so a
family on a wrapper such as `#app`, an ancestor's `--vtc-font-family` or `defineTheme({ fontFamily })`
reaches them too (a `--vtc-font-family` you set on `.vt-portal` yourself is overridden by that
stamp). Primitives used without a `DataTable` take it from `body`, so for those set it on `body` or
put the token on `.vt-datatable, .vt-portal`.
`--vtc-font` carries the size and line height only; the family inside it is ignored. The previous
look is `--vtc-font-family: system-ui, -apple-system, "Segoe UI", sans-serif`.

> The stylesheet is intentionally not imported from the package barrel: `sideEffects` marks JS
> modules side-effect-free, so a bare CSS import there gets tree-shaken away and consumers silently
> get an unstyled table.

## The two tiers, and how names are built

Variables come in two tiers, and which one you reach for depends on how wide a change you want.

**Scales** are the values the design uses at all — spacing, corner radii, type sizes, line weights,
the z-index ladder, elevation, motion, opacity. Set one and everything built on it moves together:

```css
.vt-datatable, .vt-portal {
  --vtc-space-4: 10px;      /* every 8px gap and padding in the preset widens */
  --vtc-radius-sm: 0px;     /* square off the nested controls, keep the outer radius */
  --vtc-font-size-sm: 13px; /* counts, hints and sort indices */
}
```

**Tokens** are the roles built out of those — `--vtc-header-bg`, `--vtc-header-text`,
`--vtc-cursor-border-color`, `--vtc-band-border-width`. Set one and you have changed exactly one thing. Both tiers live on
`.vt-datatable, .vt-portal`. An override set inline on a `DataTable` (a `style` binding, `defineTheme`) also
reaches the panels it teleports to `<body>`, copied when each one opens, so a binding changed while a panel is open shows on its next open; an override in a stylesheet rule on
`.vt-datatable` does not, so write that rule on `.vt-datatable, .vt-portal`.

Token names read **subject first, property last**: `--vtc-row-hover-bg` is the background of a
hovered row and `--vtc-row-hover-border-color` is that row's outline, so the fill and the outline of
one state sort next to each other. Every fill ends in `-bg`; every outline is a `-border-width` /
`-border-color` pair. Four fills predate the rule and do not end in `-bg`: `--vtc-loading-scrim`,
`--vtc-scrollbar-track`, `--vtc-scrollbar-thumb` and `--vtc-scrollbar-thumb-hover`. And `group` names two
features: `--vtc-group-bg` and `--vtc-group-indent-step` are row grouping, while
`--vtc-header-group-border-width` / `-color` is the rule between the header rows that column bands create,
the feature the rest of the theme calls `band` (`--vtc-band-border-*` is the rule beside a band). The
classes repeat it: `.vt-group-toggle` folds a row group and `.vt-th-group-toggle` a column band.

A **leading underscore** — `--_vtc-shadow-cursor`, `--_vtc-row-hover-clamped` — marks a property the
stylesheet computes for itself. Those are machinery, not API: setting one from outside is not
supported, and the set of them will change without notice.

## Themes in TypeScript

A theme written as CSS is a string the compiler cannot see into: a typo in a variable name is a
declaration the browser drops silently. `defineTheme` takes the same tokens as an object, camelCased,
and returns the custom properties to bind:

```vue
<script setup lang="ts">
import { defineTheme, type Theme } from '@brillliand/vue-table-chad'

const brand: Theme = {
  accent: '#7c3aed',
  accentContrast: '#ffffff',
  radius: '10px',
  rowHeight: '44px',
  rowHoverDelta: '8%',
}
</script>

<template>
  <DataTable :style="defineTheme(brand)" … />
</template>
```

A style binding rather than a stylesheet, because of where the tokens are declared: they live on
`.vt-datatable` itself, so a value set on an ancestor never reaches them and a rule elsewhere has to
out-specify them. An inline property lands on the right element and wins without `!important`.
The same binding reaches the filter panel, the menus, the select list and the drag ghost, which take the
table's inline tokens each time one opens.

In [virtual mode](./virtualization.md) the `rowHeight` prop wins over the token: `DataTable` writes
`--vtc-row-height` inline on the scroll box from the prop, so a `rowHeight` set in a theme is ignored
there. Set the prop. The two share a name and not a type: the `Theme` field is a CSS length string
(`'44px'`), the prop a number of pixels (`44`).

Every field is optional and an absent one is not emitted at all, so a theme sets what it means to
change and leaves the rest — including the light/dark switch — to the stylesheet. The return value
is a plain object, so themes compose:

```ts
const compact = { ...defineTheme(brand), ...defineTheme({ rowHeight: '28px', space4: '6px' }) }
```

Under `virtual` the `rowHeight` here is ignored too: see the caveat above.

Numbers pass through verbatim, which is what the unitless tokens want (`zPopover`, `weightBold`,
`opacityBusy`). **Everything else needs its unit** — `0` alone is not a length once it reaches the
`calc()` behind the hover outlines, and an invalid value there takes the whole `box-shadow` with it.

The field list is the token list: `tests/theme.spec.ts` compares the two against the stylesheet and
fails if either grows a name the other has not heard of, so a token the stylesheet *declares* is one
you can set from here. The stylesheet also reads seven `--vtc-` names it never declares; those are
[per-element channels](#per-element-channels), not tokens.

### Per-element channels

Components write these inline on the element, and the stylesheet reads them with `var()`. They are
not `Theme` fields and not knobs: each is overwritten wherever a component writes it, so do not set
one on an ancestor.

| Name | Written by | On |
| --- | --- | --- |
| `--vtc-column-bg` | `TableCell`, `TableHeaderCell`, `TableHeaderGroupCell` | the cell, from the column's `background` (`headerBackground` on a header cell) or the group's `background` |
| `--vtc-group-depth` | `TableGroupRow`, `TableDetailRow`, `TableRow` | the group or detail cell, and the `.vt-group-indent` span inside the row's leading cell |
| `--vtc-header-row` | `TableHeaderCell`, `TableHeaderGroupCell` | the header cell, its band's depth |
| `--vtc-header-rows` | `DataTable` | `.vt-scroll`, the number of header bands |
| `--vtc-pin-left`, `--vtc-pin-right` | `DataTable` | `.vt-scroll`, the pinned widths |
| `--vtc-scrollport-width` | `DataTable` | `.vt-scroll`, the measured client width |

## Picking a palette

With nothing set the table follows `prefers-color-scheme`, which is right until the app has a theme
switch of its own and the table is the one thing on the page still asking the OS. The `theme` prop
overrules it:

```vue
<DataTable theme="dark" />     <!-- dark, whatever the OS says -->
<DataTable theme="light" />
<DataTable theme="system" />   <!-- no attribute, media query decides -->
```

To set it once for the whole app, give `createTable` a `theme`. It becomes the default of every
`DataTable` left without a `theme` prop; a prop still wins, `"system"` included. `TableRoot` reads it too (and takes the
same `theme` prop) but renders no element, so it themes only the panels its primitives teleport to
`<body>` and forwards no inline tokens either (it has no element to carry them); put `data-theme` on your own wrapper for the rest. Bare primitives with no `TableRoot` do
not read it:

```ts
createApp(App).use(createTable({ theme: 'dark' })).mount('#app')
```

It writes `data-theme` on `.vt-datatable`, so a stylesheet can key off the same attribute:

```css
.vt-datatable[data-theme='dark'] { --vtc-accent: #7aa2ff; }
```

**It also reaches the filter popover, the context menu, the columns and group-by menus and the
column drag ghost**, which are teleported to `<body>` and are no longer descendants of the table
once they are open. Custom properties inherit through
the DOM, so without that they would render in the OS's colours next to a table that is not — which
is the same reason `.vt-portal` re-declares the whole palette in the first place.

The same goes for a `data-vtc-theme` palette: set on a wrapper element rather than on `<html>`, it
reaches the table but not the teleported panels, so set it on `<html>`.

Thirty ready-made palettes — Dracula, Nord, Catppuccin, Gruvbox and the rest — ship as opt-in
stylesheets and need none of the above: see [Theme presets](themes.md). What follows is for a
palette of your own.

Any palette of your own, light included, states its `color-scheme` (`light` or `dark`) beside its
colours on the same selector, since `defineTheme` emits custom properties only and native controls
read the scheme, not the tokens. Left unstated under a dark OS, a light palette gets `dark` from
`tokens.css`.

## Scoping the dark theme

Set the `theme` attribute on the table itself; an ancestor is not read. Expressing "dark unless something
above said light" needs a descendant selector carrying both palettes, which is more CSS than the
prop costs — and the prop is what covers the teleported case anyway.

## Rules and row striping

Three widths, each independently zeroable — all three at `0` is a table with no rules at all:

```css
.vt-datatable {
  --vtc-body-border-width: 1px;            /* rules between rows */
  --vtc-body-border-vertical-width: 0px;   /* rules between columns; off by default */
  --vtc-outer-border-width: 1px;           /* the frame around the scroll box */
  --vtc-header-border-width: 1px;          /* the header underline, kept separate  */
  --vtc-body-border-color: var(--vtc-border);
  --vtc-outer-border-color: var(--vtc-border);
}
```

Every width has a colour beside it. The frame's went missing for a while — it was hardwired to
`--vtc-border` in the stylesheet while this list implied otherwise — which is worth knowing if you
recall setting it and seeing nothing happen.

Two more rules are drawn as inset shadows rather than as borders, because they appear and disappear
with state and a real border would resize the cell under the pointer:

```css
.vt-datatable {
  --vtc-pin-border-width: 1px;                        /* a pinned column's separator */
  --vtc-pin-border-color: var(--vtc-border);
  --vtc-row-state-border-width: 2px;                  /* the stripe on an editing row */
  --vtc-row-state-border-color: var(--vtc-accent);
  --vtc-row-state-error-border-color: var(--vtc-danger);
}
```

The header underline is its own variable on purpose: a borderless body usually still wants the
header separated from the rows.

The two vertical rules also have prop forms on `DataTable`, so the common case needs no CSS at all:

```vue
<DataTable column-rules />              <!-- separators between every pair of columns -->
<DataTable :band-rules="false" />       <!-- no rule where a band's columns end -->
```

`column-rules` writes `--vtc-body-border-vertical-width`, `band-rules` writes
`--vtc-band-border-width`. Left unset **neither emits anything**, so the variables above keep
governing — which is the whole reason the props default to `undefined` rather than to `false`.
Pass one and it wins, because it arrives as an inline custom property on `.vt-datatable`, the
element the tokens are declared on.

## Band rules

Where a [header band](column-groups.md)'s run of columns ends, a vertical rule is drawn the full
height of the table — through every header row, the body and the footer — so a band reads as a
region rather than as a caption floating above one:

```css
.vt-datatable {
  --vtc-band-border-width: 1px;
  --vtc-band-border-color: var(--vtc-border);
}
```

**On by default**, unlike `--vtc-body-border-vertical-width`. It can afford to be: the attribute
that triggers it is emitted only where a boundary actually falls, so a table declaring no bands
never sees it. `0px` turns it off — with a unit, since a bare `0` is not a length and an invalid
value takes the whole `border-right` with it.

Each edge carries the nesting depth of the band that stops there, `0` being the outermost, which
is the hook for weighting one boundary heavier than another:

```css
.vt-datatable .vt-th[data-band-edge='0'],
.vt-datatable .vt-td[data-band-edge='0'] { --vtc-band-border-width: 2px; }
```

One band can also differ from the rest without a stylesheet knowing which — see
[Styling a band](column-groups.md#styling-a-band).

Row striping is off by default — both stripes inherit `--vtc-bg`, so setting one is enough:

```css
.vt-datatable {
  --vtc-row-even-bg: #f4f6f9;   /* zebra: odd rows keep --vtc-bg */
}
```

## The header

Two tokens, the fill and the foreground:

```css
.vt-datatable {
  --vtc-header-bg: #eef2f7;   /* header cells, and the group bands above them */
  --vtc-header-text: #0f172a; /* their labels, and the ghost shown while dragging a column */
}
```

`--vtc-header-text` is **not** `--vtc-text`. Column names are structure rather than content, and at
the body colour's full strength they compete with the data underneath them, so the default is
`--vtc-text-muted` taken a further 10% toward the header's own background:

```css
--vtc-header-text: color-mix(in srgb, var(--vtc-text-muted) 90%, var(--vtc-header-bg));  /* the default */
```

**Check this one against your palette.** Over the shipped backgrounds it is 3.8:1 on light and
5.4:1 on dark, so the light default is under WCAG AA's 4.5:1 for body-sized text — the labels are
bold, but bold only earns the 3:1 large-text threshold from 18.66px up. Two ways back:

```css
.vt-datatable { --vtc-header-text: var(--vtc-text-muted); }  /* 4.6:1 light, 6.3:1 dark */
.vt-datatable { --vtc-header-text: var(--vtc-text); }        /* a flat header, same as the body */
```

Either way you have moved the header labels and nothing else — where moving `--vtc-text` would take
the body text with it, plus every hover and cursor wash, which are mixed out of that same colour.

Header labels are bold by default, at `--vtc-weight-bold` (600). That one is a *scale*: it is the
same weight the group headers, the chosen option in a select and the drag ghost use, so overriding
it moves all of them. To change the header alone, style the class:

```css
.vt-datatable .vt-th { font-weight: var(--vtc-weight-normal); }
```

The header's underline is `--vtc-header-border-width` / `--vtc-header-border-color`, kept separate
from the body rules — see [Rules and row striping](#rules-and-row-striping) — and the lighter rule
between band rows is `--vtc-header-group-border-*`.

## Hover, selection, and how cell backgrounds stack

A cell's background is a **stack**, not a single colour. `background-color` is the opaque base —
the table background or the row's stripe — and every state above it is a `background-image` layer
painted over it, topmost first:

```
cell hover    ┐ topmost   the pointer, most specific of the four first
selected      │
row hover     │
column hover  ┘           the pointer's ambient arm, under the row it is on
cursor row    ┐           the keyboard: persistent, and under everything the
cursor column ┘           pointer is doing right now
column tint   ─ bottom    static, declared by the column itself
────────────── background-color: stripe / --vtc-bg
```

That is what lets any of them carry an alpha channel: a translucent layer blends with what is
underneath instead of replacing it, so a tinted column still shows the stripes through it and a
selected row still shows the tint. Each state fills its own layer variable, so none of them
compete on specificity. Keep the *base* opaque, though — pinned cells are sticky, and rows scroll
underneath them.

**Hover is a brightness delta.** Rather than a colour that has to be re-picked for every palette,
hover is a percentage of the text colour washed over the row — which darkens a light theme and
lightens a dark one from the same number:

```css
.vt-datatable {
  --vtc-row-hover-delta: 6%;        /* the row under the pointer */
  --vtc-cell-hover-delta: 4%;   /* the cell under it — head, body and foot alike; off at 0% */
  --vtc-column-hover-delta: 3%; /* the whole column under it, header included; off at 0% */
}
```

The column arm is the vertical guide a wide table needs to read one field down, and it is the one
of the three that CSS cannot express on its own: no selector relates a hovered cell to the cells
above and below it, so the table tracks the column the pointer is in and marks every cell of it
with `data-column-hover` — `.vt-td[data-column-hover]` and `.vt-th[data-column-hover]` are yours
to style directly if the tint is not what you want. It is independent of
[`cellCursor`](keyboard.md): a pointer move never disturbs where the cursor is, and the guide is
there on a plain read-only table. Touch input sets it never — a tap has no way to say it has
left again.

Both are clamped to 0–100% for you. Worth knowing if you compute a colour of your own for any of
these variables: `color-mix()` rejects a percentage outside that range, and an invalid value does
**not** degrade gracefully — it invalidates the layer, which invalidates the whole
`background-image` declaration and takes every other layer with it. Clamp before you interpolate:

```ts
const tint = (color: string, pct: number) =>
  `color-mix(in srgb, ${color} ${Math.min(Math.max(pct, 0), 100)}%, transparent)`
```

Give the deltas a `%`. A bare `0` is a number, not a percentage, so `clamp(0%, 0, 100%)` is invalid
and takes every other layer with it; the clamp bounds a stray percentage, it does not rescue a
missing unit.

Name a colour instead if you'd rather — the delta only feeds the default:

```css
--vtc-row-hover-bg: rgb(37 99 235 / 0.1);
--vtc-cell-hover-bg: rgb(37 99 235 / 0.16);
--vtc-column-hover-bg: rgb(37 99 235 / 0.06);
--vtc-row-selected-bg: color-mix(in srgb, var(--vtc-accent) 16%, transparent);   /* the shipped default */
```

An opaque value works too; it simply hides the layers below it. Either way the two mechanisms are
exclusive per variable — set the colour and the delta stops being consulted, since the delta exists
only to derive that colour. `--vtc-row-hover-delta: 0%` turns row hover off altogether, and
`--vtc-column-hover-delta: 0%` the column guide.

**Hover outlines** are separate from the fills, and off by default:

```css
.vt-datatable {
  --vtc-row-hover-border-width: 0px;                    /* row: a rule top and bottom */
  --vtc-row-hover-border-color: var(--vtc-accent);
  --vtc-cell-hover-border-width: 0px;               /* cell: all four edges */
  --vtc-cell-hover-border-color: var(--vtc-accent);
}
```

The row draws top and bottom only — every cell draws both edges, so they join into two rules
spanning the row; a full ring per cell would draw the internal verticals and turn a hovered row
into a row of boxes. The cell gets the full ring.

Both are inset `box-shadow`s, not borders: a border that appears on hover changes the cell's size
and shoves the table around under the pointer. They compose through `--_vtc-shadow-*` slots for
the same reason the fills do — `box-shadow` is a single property, and writing one directly would
wipe out the edge shadow that separates a pinned column from what scrolls beneath it. Those slots
carry the underscore because they are the composition itself rather than a knob on it: the widths
and colours above are what you set, and the slots are what the stylesheet builds from them.

Give the widths a unit. `0` alone is not a length once it goes through the `calc()` that mirrors
the top edge to the bottom, and an invalid value takes the whole `box-shadow` with it.

## The cell cursor

With [`cellCursor`](keyboard.md) on, the focused cell gets a ring and a faint crosshair runs down
its column and across its row — the header cell of that column included.

```css
.vt-datatable {
  --vtc-cursor-row-delta: 4%;                       /* the crosshair, same idiom as hover */
  --vtc-cursor-column-delta: 4%;
  --vtc-cursor-border-width: 2px;                   /* the ring: all four edges */
  --vtc-cursor-border-color: var(--vtc-accent);
  --vtc-cursor-idle-border-color: var(--vtc-border-strong);
}
```

The two tints are deltas for the reason hover is — one number that reads in both themes — and are
clamped for you like the others. The ring is not a delta: it is a focus indicator, so it is
`--vtc-accent` and has to hold contrast against whatever the row underneath happens to be doing.

Three things about it are deliberate:

- **The ring is on by default**, unlike the hover outlines. A focus indicator you have to switch on
  is not a focus indicator. Set either delta to `0%` to keep the ring and drop that arm of the
  crosshair.
- **The cursor cell has no fill layer of its own.** It sits in both the cursor row and the cursor
  column, so it takes both washes and comes out the darkest cell on screen without a third layer
  being declared for it.
- **The ring goes grey while the grid does not hold focus** (`--vtc-cursor-idle-border-color`), so a
  position the table merely remembers never looks like a live one. The cell counts as holding focus
  while an editor inside it has the caret.

The cursor's layers sit *above* the static per-column background and *below* hover and selection.
Above, because `--vtc-column-bg` is a colour you name and is usually opaque — a crosshair painted
under it would be invisible in exactly the columns it is hardest to keep your place in. Below,
because hover and selection are the user's own doing, and an ambient cursor must not argue with the
feedback someone is actively generating.

One more variable belongs to the cursor rather than to the palette. Focusing a cell scrolls it into
view, and the browser's idea of "in view" knows nothing about a sticky header, so the body's
`scroll-margin-top` has to say how much of the top is already spoken for:

```css
.vt-scroll { --vtc-header-rows: 1; }   /* the preset writes this from headerRows.length */
```

`--vtc-header-rows` is one of the [per-element channels](#per-element-channels): `DataTable`
overwrites it inline on `.vt-scroll`, so a value you set there is lost. Set it only on a
`.vt-scroll` you assembled from primitives, with a header of your own.

## State hooks

The attributes the preset's own rules key on, and so the ones to key your overrides on. An
attribute set to nothing is a flag: it is there or it is not.

| Attribute | On | Means |
| --- | --- | --- |
| `aria-disabled` | `.vt-select-option` | the option cannot be chosen |
| `aria-expanded` | `.vt-detail-toggle` | the row's detail panel is open (`'true'`); the row itself carries `data-expanded` |
| `aria-invalid` | `.vt-condition-value` | the bound is empty or unusable, which is why Apply keeps the panel open (`'true'`) |
| `data-active` | `.vt-btn-icon`, `.vt-filter-tab`, `.vt-filter-trigger`, `.vt-select-option` | the control's state is on: a grouping, a pin, the selected tab, a filter in force; on an option, the keyboard-highlighted one |
| `data-align` | `.vt-th`, `.vt-td` | the column's alignment (`'center'`, `'right'`) |
| `data-band-edge` | `.vt-th`, `.vt-td` | the cell sits on the edge of a column band; the value is the band's depth |
| `data-chosen` | `.vt-select-option` | the option is the current value |
| `data-collapsed` | `.vt-th-group`, `.vt-group-row` | a column band or a row group is folded |
| `data-collapsible` | `.vt-th-group` | the band can be folded by a click |
| `data-column-bg` | `.vt-th`, `.vt-td` | the column sets its own background |
| `data-column-hover` | `.vt-th`, `.vt-td` | the pointer is over the column |
| `data-current` | `.vt-page-btn` | the button is the current page |
| `data-cursor` | `.vt-th`, `.vt-td`, `.vt-tr` | the cell cursor: `'cell'` or `'column'` on a cell, present on the cursor's row |
| `data-direction` | `.vt-sort` | `'asc'`, `'desc'` or `'none'` |
| `data-dragging` | `.vt-th`, `.vt-resize` | the header is being dragged, or the resize handle is being dragged |
| `data-drop` | `.vt-th` | a dragged column would land `'before'` or `'after'` this one |
| `data-fill` | `.vt-table` | a fixed layout that stretches to the container |
| `data-filterable` | `.vt-th` | the column can be filtered |
| `data-grouped` | `.vt-th` | the rows are grouped by this column |
| `data-groups-collapsed` | `.vt-th` | the groups of a grouped column are folded |
| `data-inline` | `.vt-context-menu`, `.vt-filter-panel`, `.vt-select-panel` | the panel renders in place rather than teleported to `<body>` |
| `data-invalid` | `.vt-cell-editor` | the draft failed validation |
| `data-kind` | `.vt-cell-editor` | the editor's kind (`'checkbox'` and others); a styling hook, not state |
| `data-layout` | `.vt-table` | `'fixed'` or `'auto'` |
| `data-measuring` | `.vt-table` | the column-width probe's own state, not a hook to style |
| `data-parity` | `.vt-tr` | `'odd'` or `'even'`, for row striping |
| `data-pinned` | `.vt-th`, `.vt-th-group`, `.vt-td` | the column is pinned (`'left'` or `'right'`) |
| `data-placeholder` | `.vt-select-trigger` | nothing is chosen yet |
| `data-reorderable` | `.vt-th` | the header can be dragged to move the column |
| `data-row-state` | `.vt-tr` | the row's standing with the server: `'dirty'`, `'saving'` or `'error'` |
| `data-selected` | `.vt-tr` | the row is selected |
| `data-sortable` | `.vt-th` | a click would sort the column, whether or not it is sorted |
| `data-sorted` | `.vt-th` | the column is sorted (`'asc'` or `'desc'`) |
| `data-sticky` | `.vt-scroll` | the header sticks while the body scrolls |
| `data-theme` | `.vt-datatable`, `.vt-portal` | `'light'` or `'dark'` forces the palette; absent follows the system |

State is `data-*`, with three `aria-*` exceptions that are hooks exactly as written: `aria-expanded` on
`.vt-detail-toggle` (the row itself carries `data-expanded`), `aria-disabled` on `.vt-select-option` and
`aria-invalid` on `.vt-condition-value`.

Folds do not share one spelling. `data-collapsed` marks a band's header cell and a group row,
`data-groups-collapsed` marks the header cell of a grouped column, and a row whose detail panel is open
carries `data-expanded`, the opposite polarity.

## Per-row classes

`rowClass` puts classes on each body data row's `<tr>`. Pass a string, an array, an object of
`{ class: boolean }`, or a function of the row returning one of those, which is the form that styles a row by
its data:

```vue
<DataTable :row-class="(row) => ({ 'row-overdue': row.overdue })" ... />
```

Cells paint the row background, not the `<tr>`, so a `background` on the row is hidden behind them. Set the
two stripe variables on the row instead; they inherit into the cells, and the hover and selection layers
still stack above them (see [Hover, selection, and how cell backgrounds stack](#hover-selection-and-how-cell-backgrounds-stack)):

```css
.vt-tr.row-overdue {
  --vtc-row-odd-bg: rgb(254 226 226);
  --vtc-row-even-bg: rgb(254 226 226);
  color: rgb(153 27 27);
}
```

Keep the colour opaque: pinned cells are sticky, per the section above.

The function runs for every rendered row on every body render, so keep it cheap. Rows live in a
`shallowRef`, so replace the rows array rather than mutating a row in place, or the function does not run
again. Data rows only: group rows, detail rows and message rows get no class.

## Per-column background

`background` and `headerBackground` on the column def, because *which column* is not something a
stylesheet should have to know:

```ts
{ id: 'salary', header: 'Salary', background: 'rgb(249 115 22 / 0.14)' }
```

The value reaches the cell as the `--vtc-column-bg` custom property and is painted as the bottom
layer of the stack above — never as an inline `background`, which would outrank every state rule
and leave hover and selection dead in that column. Use an alpha below 1 and the column reads as a
tint over whatever the row is doing; use an opaque colour and the column wins outright.

## Column widths, and the table's own

The table is exactly as wide as its columns, and the space to the right of them
stays empty — `width: 100%` would hand that space back to the browser, which
shares it out over every column and turns a declared `width: 120` into a ratio.
A column that wants it asks for it with `flex: true`, and `TableGrid` then marks
the table `data-fill`:

```css
/* fill the box regardless, and let the browser share out the surplus */
.vt-datatable .vt-table { width: 100%; }
```

Widths themselves are a column concern rather than a stylesheet one — see
[Column layout](column-layout.md#sizing). One thing here does affect them: a
column that declares no width is measured from what it holds, so a rule that
changes `--vtc-cell-padding-x` or the font changes what gets measured on the next
mount.

## A table inside a window or modal

The filter panel, the select editor's list, the context menu and both toolbar menus (columns and
group by) are teleported to `<body>` at `--vtc-z-popover` (`9999`), and the column drag ghost at
`--vtc-z-ghost` (`10000`). A table inside a dialog window or above a modal therefore opens its
panels on top, and no window frame with `overflow: hidden` can clip them.

They read these tokens from `.vt-portal`, so an override goes on `.vt-datatable, .vt-portal`. A
host that stacks above 9999 raises both values; for `@korneevecin/vue3-dialogs-lib` the highest
z-index a window renders is `zIndexBase + 41 + 8 × N` for N open windows:

```css
.vt-datatable,
.vt-portal {
  --vtc-z-popover: 20000;
  --vtc-z-ghost: 20001; /* keep the ghost one above the popovers */
}
```

Neither side uses the browser top layer, so plain z-index is all that orders them.

## Scrollbars

The scroll box and the six scrollable popovers — the filter panel, the group-by
and columns menus, a value list, a select's list and the context menu — are painted from one set of tokens, and the thumb
is a wash of `--vtc-text` rather than a colour of its own. That is what makes it
follow the palette: a dark table gets a light bar and a light table a dark one
from one number, with nothing to restate in the dark block or in any of the
[palette presets](#picking-a-palette).

```css
.vt-datatable {
  --vtc-scrollbar-width: thin;   /* auto | thin | none — a keyword, never a length */
  --vtc-scrollbar-size: 10px;    /* the thickness; Safari and older Chromium only */
  --vtc-scrollbar-track: transparent;
  --vtc-scrollbar-thumb: color-mix(in srgb, var(--vtc-text) 25%, transparent);
  --vtc-scrollbar-thumb-hover: color-mix(in srgb, var(--vtc-text) 45%, transparent);
  --vtc-scrollbar-radius: 999px;
}
```

Two size tokens, because no one mechanism reaches every engine and the two
disagree about what a size is:

- **`--vtc-scrollbar-width` is the standard property's value**, read by Firefox
  and by current Chromium. It takes `auto`, `thin` or `none` and nothing else —
  a length there is invalid, and an invalid value resets the property to `auto`
  rather than falling back to anything you wrote.
- **`--vtc-scrollbar-size` is the length**, and only the `::-webkit-scrollbar`
  path can honour it. Setting it alone leaves Firefox on `auto`; setting the
  keyword alone leaves Safari on the default thickness. Set both.

The two paths never both paint: Chromium ignores `::-webkit-scrollbar` entirely
once `scrollbar-color` is anything but `auto`, so the pseudo-element rules are a
fallback for Safari and older Chromium rather than a second coat. One
consequence is visible: `--vtc-scrollbar-thumb-hover` is a WebKit-only
refinement, because `scrollbar-color` is a single value with no hover form. It
brightens the thumb when the pointer is anywhere in the scroller, not only when
it is on the bar — by the time the pointer is on the bar, the bar has been
found.

To opt out of the whole thing and keep the platform's own scrollbar, name the
keyword and the colours back to `auto`:

```css
.vt-datatable { --vtc-scrollbar-width: auto; --vtc-scrollbar-thumb: auto; --vtc-scrollbar-track: auto; }
```

`scrollbar-color: auto auto` is what the shorthand's initial value resolves to,
which hands the bar back to the browser — and, in Chromium, hands the WebKit
rules back their say, so the `--vtc-scrollbar-size` thickness returns there.

## Height, and filling the page

`.vt-scroll` caps itself at `max-height: 70vh`, and that is the only height the
library declares. It is a default rather than a policy: it keeps a long table
from running off the page on its own, and it is what gives the sticky header,
the sticky group footer and the virtual window a viewport to work against.

A table that should fill the page instead needs a bounded box handed down to it.
`.vt-datatable` is already a flex column, so constraining the root is enough —
the toolbar and the pager keep their natural heights and the grid takes the
surplus:

```css
.page { display: flex; flex-direction: column; height: 100dvh; }

.page .vt-datatable { flex: 1; min-height: 0; }
.vt-datatable > .vt-scroll-frame { flex: 1; min-height: 0; }
.vt-datatable .vt-scroll { max-height: none; height: 100%; }
```

Three parts of that are load-bearing:

- **`max-height: none` on its own is the trap.** Lifting the cap without
  bounding the box some other way makes the viewport as tall as the content,
  which turns the scrolling off — and with it the window, so every row renders.
  It is correct here only because the flex chain above supplies a height.
- **`min-height: 0` is not optional.** A flex item defaults to
  `min-height: auto`, which floors it at its content height; without it the
  scroller grows past the page rather than scrolling inside it.
- **Sticky only starts working once the box is bounded.** The sticky header and
  the sticky group footer have nothing to stick to in an unbounded scroller,
  which is why the footer rule is written as inert until the caller decides.

See [Virtualization](virtualization.md) for what the viewport height means to
the window.

---

Live: the **Theming** tab of `pnpm demo` (`#theming`), and **Header bands** for the band rules. Back to the [docs index](/).
