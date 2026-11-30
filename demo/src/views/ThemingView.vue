<script setup lang="ts">
/**
 * Retheming without touching a component.
 *
 * The primitives emit class names and `data-*` attributes and nothing else —
 * they ship no CSS at all. The preset's stylesheet hangs entirely off CSS
 * variables, so overriding them from outside is the whole theming story.
 *
 * One thing this view has to get right to be honest: the palette is a *set*.
 * The preset ships a light palette and a dark one behind
 * `prefers-color-scheme`, and overriding half of it — a light header colour
 * while `--vtc-text` stays on its dark-mode value — produces white-on-white.
 * So the controls own every colour variable at once, seeded from whichever
 * scheme the browser is actually in.
 */
import { computed, nextTick, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import {
  DataTable,
  defineTheme,
  useLocalDataSource,
  useTableState,
  type TableTheme,
  type Theme,
  type ThemeToken,
} from '@brillliand/vue-table-chad'
import { employees, type Employee } from '../data/dataset'
import { employeeColumns } from '../columns'
import { TOKEN_CONTROLS, TOKEN_GROUPS } from '../data/themeControls'
import DemoSection from '../components/DemoSection.vue'
import ControlGroup from '../components/ControlGroup.vue'
import ChoiceControl from '../components/ChoiceControl.vue'

const rows = shallowRef(employees.slice(0, 120))
const state = useTableState({ pageSize: 10 })
const source = useLocalDataSource<Employee>(rows, employeeColumns, state.query)

interface Palette {
  accent: string
  accentContrast: string
  bg: string
  bgHeader: string
  /**
   * Header labels. The preset derives this from `textMuted` and `bgHeader` —
   * 90% of the first — so every palette here carries that mix rather than a
   * colour picked on its own: a header foreground chosen independently of the
   * two it sits between is the same white-on-white trap the file warns about
   * above.
   */
  textHeader: string
  bgSelected: string
  /** How much of `bgSelected` actually lands, so stripes show through it. */
  selectedAlpha: number
  /** Row striping. Equal to `bg` on both means an unstriped table. */
  bgRowOdd: string
  bgRowEven: string
  /**
   * Hover as a percentage of the text colour washed over the row (and, for the
   * second one, the single cell under the pointer). No hover *colour* here —
   * that is the point of a delta.
   */
  hoverDelta: number
  cellHoverDelta: number
  border: string
  borderStrong: string
  text: string
  textMuted: string
  radius: number
  rowHeight: number
  fontSize: number
  /** Rule widths in px. All three at 0 is a table with no rules at all. */
  bodyBorder: number
  bodyBorderVertical: number
  outerBorder: number
}

/** The two palettes the preset itself ships, copied verbatim from styles/tokens.css. */
const LIGHT: Palette = {
  accent: '#2563eb', accentContrast: '#ffffff',
  bg: '#ffffff', bgHeader: '#f6f7f9', textHeader: '#747f8b',
  bgSelected: '#e6f0fd', selectedAlpha: 16,
  hoverDelta: 6, cellHoverDelta: 0,
  bgRowOdd: '#ffffff', bgRowEven: '#ffffff',
  border: '#dfe3e8', borderStrong: '#c4cad2',
  text: '#1f2933', textMuted: '#66727f',
  radius: 6, rowHeight: 38, fontSize: 14,
  bodyBorder: 1, bodyBorderVertical: 0, outerBorder: 1,
}

const DARK: Palette = {
  accent: '#5b93f7', accentContrast: '#0d1117',
  bg: '#16191d', bgHeader: '#1e2228', textHeader: '#8e97a2',
  bgSelected: '#1d2c47', selectedAlpha: 18,
  hoverDelta: 8, cellHoverDelta: 0,
  bgRowOdd: '#16191d', bgRowEven: '#16191d',
  border: '#333a44', borderStrong: '#454d59',
  text: '#e6e8eb', textMuted: '#9aa4b0',
  radius: 6, rowHeight: 38, fontSize: 14,
  bodyBorder: 1, bodyBorderVertical: 0, outerBorder: 1,
}

const presets: Array<{ label: string; palette: Palette }> = [
  { label: 'Preset light', palette: LIGHT },
  { label: 'Preset dark', palette: DARK },
  {
    label: 'Compact',
    palette: {
      accent: '#0f766e', accentContrast: '#ffffff',
      bg: '#ffffff', bgHeader: '#f1f5f9', textHeader: '#728196',
      bgSelected: '#ccfbf1', selectedAlpha: 18,
      hoverDelta: 7, cellHoverDelta: 0,
      bgRowOdd: '#ffffff', bgRowEven: '#ffffff',
      border: '#e2e8f0', borderStrong: '#cbd5e1',
      text: '#0f172a', textMuted: '#64748b',
      radius: 3, rowHeight: 26, fontSize: 12,
      bodyBorder: 1, bodyBorderVertical: 1, outerBorder: 1,
    },
  },
  {
    label: 'Roomy',
    palette: {
      accent: '#7c3aed', accentContrast: '#ffffff',
      bg: '#ffffff', bgHeader: '#faf5ff', textHeader: '#8a79a4',
      bgSelected: '#f3e8ff', selectedAlpha: 16,
      hoverDelta: 6, cellHoverDelta: 0,
      bgRowOdd: '#ffffff', bgRowEven: '#ffffff',
      border: '#e9d5ff', borderStrong: '#d8b4fe',
      text: '#2e1065', textMuted: '#7e6b9a',
      radius: 12, rowHeight: 52, fontSize: 15,
      bodyBorder: 1, bodyBorderVertical: 0, outerBorder: 1,
    },
  },
  {
    // Stripes carry the row separation, so the rules are switched off entirely.
    label: 'Zebra, no rules',
    palette: {
      accent: '#2563eb', accentContrast: '#ffffff',
      bg: '#ffffff', bgHeader: '#eef2f7', textHeader: '#747f8b',
      bgSelected: '#d7e6ff', selectedAlpha: 14,
      hoverDelta: 5, cellHoverDelta: 4,
      bgRowOdd: '#ffffff', bgRowEven: '#f4f6f9',
      border: '#dfe3e8', borderStrong: '#c4cad2',
      text: '#1f2933', textMuted: '#66727f',
      radius: 8, rowHeight: 36, fontSize: 14,
      bodyBorder: 0, bodyBorderVertical: 0, outerBorder: 0,
    },
  },
  {
    // The other extreme: a full grid, every rule visible.
    label: 'Spreadsheet',
    palette: {
      accent: '#15803d', accentContrast: '#ffffff',
      bg: '#ffffff', bgHeader: '#e8ece9', textHeader: '#697870',
      bgSelected: '#d7f0dd', selectedAlpha: 16,
      hoverDelta: 6, cellHoverDelta: 6,
      bgRowOdd: '#ffffff', bgRowEven: '#ffffff',
      border: '#9aa5a0', borderStrong: '#6d7a74',
      text: '#132018', textMuted: '#5b6b62',
      radius: 0, rowHeight: 28, fontSize: 13,
      bodyBorder: 1, bodyBorderVertical: 1, outerBorder: 2,
    },
  },
  {
    label: 'High contrast',
    palette: {
      accent: '#000000', accentContrast: '#ffff00',
      bg: '#ffffff', bgHeader: '#ffff00', textHeader: '#191900',
      bgSelected: '#ffe08a', selectedAlpha: 30,
      hoverDelta: 14, cellHoverDelta: 0,
      bgRowOdd: '#ffffff', bgRowEven: '#ffffff',
      border: '#000000', borderStrong: '#000000',
      text: '#000000', textMuted: '#000000',
      radius: 0, rowHeight: 40, fontSize: 15,
      bodyBorder: 2, bodyBorderVertical: 2, outerBorder: 2,
    },
  },
  {
    label: 'Midnight',
    palette: {
      accent: '#f472b6', accentContrast: '#1a1120',
      bg: '#14101c', bgHeader: '#1d1729', textHeader: '#9689ae',
      bgSelected: '#3b2545', selectedAlpha: 22,
      hoverDelta: 9, cellHoverDelta: 0,
      bgRowOdd: '#14101c', bgRowEven: '#1a1526',
      border: '#332a45', borderStrong: '#4b3d63',
      text: '#f3e8ff', textMuted: '#a396bd',
      radius: 10, rowHeight: 42, fontSize: 14,
      bodyBorder: 0, bodyBorderVertical: 0, outerBorder: 1,
    },
  },
]

const prefersDark =
  typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

/** Start on whichever palette the page is already showing, so nothing jumps. */
const palette = reactive<Palette>({ ...(prefersDark ? DARK : LIGHT) })

/**
 * The `theme` prop, which is the other half of this view: everything below
 * overrides variables, and this one picks which palette those variables start
 * from. `'system'` emits no attribute at all and leaves the media query in
 * charge, which is what the table did before the prop existed.
 *
 * The controls follow it, because in this view they have to. Every colour
 * below is written back as an inline custom property on `.vt-datatable`, and
 * an inline value beats the stylesheet — so a theme switch on its own would
 * change the attribute and change nothing visible on the table, while the
 * teleported panels, which carry the same inline values, would not follow
 * either. Moving the controls with it keeps the two halves telling the same
 * story.
 */
const theme = ref<TableTheme>('system')

watch(theme, (next) => {
  apply(next === 'system' ? (prefersDark ? DARK : LIGHT) : next === 'dark' ? DARK : LIGHT)
})

/**
 * The palette as a `Theme`, which is the one place these names are written.
 *
 * It feeds the live table, the copy-pasteable snippet below it, and nothing
 * else — where this view used to carry the list three times over: a `v-bind`
 * block in `<style scoped>`, a hand-typed `<pre>`, and two more rules for the
 * hover overrides. Any of them could drift from the others, and the snippet
 * being the one a reader copies made it the worst one to be wrong.
 *
 * The hover pairs are spread conditionally because "off" has to mean the
 * declaration is absent. Emitting `--vtc-row-hover-bg: <colour>` when the
 * checkbox is clear would replace the preset's delta-derived hover with a
 * fixed copy of it, which looks identical until the palette changes under it.
 */
const themeVars = computed<Theme>(() => ({
  accent: palette.accent,
  accentContrast: palette.accentContrast,
  bg: palette.bg,
  headerBg: palette.bgHeader,
  headerText: palette.textHeader,
  ...(hoverOverride.value
    ? { rowHoverBg: hoverColorValue.value }
    : { rowHoverDelta: hoverDelta.value }),
  ...(cellHoverOverride.value
    ? { cellHoverBg: cellHoverColorValue.value }
    : { cellHoverDelta: cellHoverDelta.value }),
  rowSelectedBg: selectedColor.value,
  rowOddBg: palette.bgRowOdd,
  rowEvenBg: palette.bgRowEven,
  border: palette.border,
  borderStrong: palette.borderStrong,
  text: palette.text,
  textMuted: palette.textMuted,
  radius: radius.value,
  rowHeight: rowHeight.value,
  font: font.value,
  bodyBorderWidth: bodyBorder.value,
  bodyBorderVerticalWidth: bodyBorderVertical.value,
  outerBorderWidth: outerBorder.value,
  rowHoverBorderWidth: hoverBorderWidth.value,
  rowHoverBorderColor: hoverBorder.rowColor,
  cellHoverBorderWidth: cellHoverBorderWidth.value,
  cellHoverBorderColor: hoverBorder.cellColor,
}))

/* ------------------------------------------- every other variable, generically */

/**
 * The panels above cover the dozen variables a palette usually turns on. This
 * is the rest of the theme — every `--vtc-*` the package declares, one control
 * each, so nothing in the token list is reachable only by writing CSS by hand.
 *
 * Overrides are sparse on purpose: a token is absent until its control is
 * touched, so the snippet stays a list of the things this palette actually
 * changes rather than ninety lines restating the defaults.
 */
const overrides = reactive<Partial<Record<ThemeToken, string>>>({})

const ALL_TOKENS = Object.keys(TOKEN_CONTROLS) as ThemeToken[]

/**
 * `rowHoverBg` → `--vtc-row-hover-bg`, asked of the package rather than
 * reimplemented here. `defineTheme` is the only thing that knows the naming
 * rule, and a second copy of it in the demo would be a second thing to get
 * wrong the next time a token is added.
 */
const PROPERTY = Object.fromEntries(
  ALL_TOKENS.map((token) => [token, Object.keys(defineTheme({ [token]: '0' }))[0]!]),
) as Record<ThemeToken, string>

/**
 * What each token currently resolves to, read off the live table.
 *
 * Seeding the controls from the DOM rather than from a copied table of
 * defaults is what keeps this view honest: the numbers a reader sees are the
 * stylesheet's own, in whichever palette is showing, and they follow a theme
 * switch without anything here having to know that the dark block exists.
 */
const resolved = reactive<Partial<Record<ThemeToken, string>>>({})
const host = ref<HTMLElement>()

function readResolved(): void {
  const table = host.value?.querySelector('.vt-datatable')
  if (!table) return
  const style = getComputedStyle(table)
  for (const token of ALL_TOKENS) resolved[token] = style.getPropertyValue(PROPERTY[token]).trim()
}

const valueOf = (token: ThemeToken): string => overrides[token] ?? resolved[token] ?? ''

/** A colour input holds `#rrggbb` and nothing else, so anything else is coerced. */
function hexOf(token: ThemeToken): string {
  const value = valueOf(token)
  if (/^#[0-9a-f]{6}$/i.test(value)) return value
  if (/^#[0-9a-f]{3}$/i.test(value)) return `#${[...value.slice(1)].map((c) => c + c).join('')}`
  const rgb = value.match(/^rgba?\(([^)]+)\)$/)
  if (!rgb) return '#000000'
  const parts = rgb[1]!.split(/[\s,/]+/).slice(0, 3).map((n) => Number(n))
  return `#${parts.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
}

const numberOf = (token: ThemeToken): number => {
  const parsed = Number.parseFloat(valueOf(token))
  return Number.isFinite(parsed) ? parsed : 0
}

function setRaw(token: ThemeToken, value: string): void {
  overrides[token] = value
}

function setNumber(token: ThemeToken, value: number): void {
  const control = TOKEN_CONTROLS[token]
  overrides[token] =
    control.kind === 'percent' ? `${value}%` : `${value}${control.unit ?? ''}`
}

/** Deleting the key, not blanking it — an empty declaration is invalid, not absent. */
function resetToken(token: ThemeToken): void {
  delete overrides[token]
}

function resetAll(): void {
  for (const token of ALL_TOKENS) delete overrides[token]
}

const overriddenCount = computed(() => Object.keys(overrides).length)

/*
  Bound on the table rather than on a wrapper: the tokens are declared on
  `.vt-datatable` itself, so a value set on an ancestor never reaches them.
  An inline custom property lands on that element and beats the stylesheet
  without needing `!important` or a `:deep` selector.

  The generic overrides come last, so a control below wins over the curated
  panel above when both name the same token.
*/
const themeStyle = computed(() => defineTheme({ ...themeVars.value, ...overrides }))

/** The same object again, printed. Generated, so it cannot disagree. */
const snippet = computed(() =>
  [
    '.vt-datatable {',
    ...Object.entries(themeStyle.value).map(([name, value]) => `  ${name}: ${value};`),
    '}',
  ].join('\n'),
)

function apply(next: Palette): void {
  Object.assign(palette, next)
}


const radius = computed(() => `${palette.radius}px`)
const rowHeight = computed(() => `${palette.rowHeight}px`)
const font = computed(() => `${palette.fontSize}px/1.4 system-ui, -apple-system, sans-serif`)
const bodyBorder = computed(() => `${palette.bodyBorder}px`)
const bodyBorderVertical = computed(() => `${palette.bodyBorderVertical}px`)
const outerBorder = computed(() => `${palette.outerBorder}px`)
const hoverDelta = computed(() => `${palette.hoverDelta}%`)
const cellHoverDelta = computed(() => `${palette.cellHoverDelta}%`)

/**
 * A colour input can only give an opaque hex, so the alpha is a second control
 * and the two are recombined here. `color-mix` with `transparent` is the CSS
 * way to say "this colour, at N%".
 *
 * `color-mix` rejects a percentage outside 0–100 — and an invalid value makes
 * the whole custom property invalid, so the layer silently vanishes rather than
 * clamping itself. Anything computing a percentage has to clamp it first.
 */
const withAlpha = (color: string, percent: number): string =>
  `color-mix(in srgb, ${color} ${Math.min(Math.max(percent, 0), 100)}%, transparent)`

const selectedColor = computed(() => withAlpha(palette.bgSelected, palette.selectedAlpha))

/* ------------------------------------------------ hover: delta or colour */

/**
 * The delta is only how `--vtc-row-hover-bg` is *derived*. Setting the variable
 * itself replaces that derivation, which is the escape hatch for a hover that
 * has to be a specific brand colour rather than a wash of the text.
 *
 * Toggling these off does not write the variable at all — the entries are
 * spread into `themeVars` only while the switch is on, so off writes no override
 * and the preset's own definition applies again rather than being overwritten with a copy of itself.
 */
const hoverOverride = ref(false)
const hoverColor = ref('#2563eb')
const hoverColorAlpha = ref(12)

const cellHoverOverride = ref(false)
const cellHoverColor = ref('#2563eb')
const cellHoverColorAlpha = ref(20)

const hoverColorValue = computed(() => withAlpha(hoverColor.value, hoverColorAlpha.value))
const cellHoverColorValue = computed(() =>
  withAlpha(cellHoverColor.value, cellHoverColorAlpha.value),
)

/* ------------------------------------------------------- hover outlines */

/**
 * Inset shadows, not borders, so turning one on does not resize the cell and
 * shift the table under the pointer. The row draws top and bottom; the cell
 * draws all four edges.
 */
const hoverBorder = reactive({
  rowWidth: 0,
  rowColor: '#2563eb',
  cellWidth: 0,
  cellColor: '#2563eb',
})

const hoverBorderWidth = computed(() => `${hoverBorder.rowWidth}px`)
const cellHoverBorderWidth = computed(() => `${hoverBorder.cellWidth}px`)

const borderControls = [
  {
    widthKey: 'rowWidth',
    colorKey: 'rowColor',
    label: '--vtc-row-hover-border-*',
    hint: 'row outline, top and bottom',
  },
  {
    widthKey: 'cellWidth',
    colorKey: 'cellColor',
    label: '--vtc-cell-hover-border-*',
    hint: 'cell outline, all four edges',
  },
] as const

/* --------------------------------------------------- one column, tinted */

/**
 * The odd one out on this page: a column background is not a theme variable but
 * a field on the column def, because "which column" is not something a
 * stylesheet should have to know. It is painted as a layer over the row's
 * stripe, so an alpha below 100% tints the column rather than covering it —
 * drop it to ~15% and the stripes, hover and selection all read straight
 * through the tint.
 */
const tintedColumn = ref('salary')
const columnBg = ref('#f97316')
const columnAlpha = ref(14)
const tintColumn = ref(true)

const themedColumns = computed(() =>
  employeeColumns.map((column) =>
    tintColumn.value && column.id === tintedColumn.value
      ? {
          ...column,
          background: withAlpha(columnBg.value, columnAlpha.value),
          // The header sits on its own background, so it needs a touch more to
          // land at the same visual weight.
          headerBackground: withAlpha(columnBg.value, columnAlpha.value + 8),
        }
      : column,
  ),
)

const colorControls = [
  { key: 'accent', label: '--vtc-accent' },
  { key: 'bg', label: '--vtc-bg' },
  { key: 'bgHeader', label: '--vtc-header-bg' },
  { key: 'textHeader', label: '--vtc-header-text' },
  { key: 'bgSelected', label: '--vtc-row-selected-bg' },
  { key: 'bgRowOdd', label: '--vtc-row-odd-bg' },
  { key: 'bgRowEven', label: '--vtc-row-even-bg' },
  { key: 'text', label: '--vtc-text' },
  { key: 'border', label: '--vtc-border' },
] as const

/**
 * Metrics, on the same row shape as every other slider on the page. They were
 * three hand-written labels once, which is why they were the only controls
 * whose name wrapped: nothing held the name and the readout apart.
 */
const metricControls = [
  { key: 'radius', label: '--vtc-radius', hint: 'corner rounding', min: 0, max: 20 },
  { key: 'rowHeight', label: '--vtc-row-height', hint: 'row height', min: 22, max: 64 },
  { key: 'fontSize', label: '--vtc-font', hint: 'body text size', min: 10, max: 20 },
] as const

const widthControls = [
  { key: 'bodyBorder', label: '--vtc-body-border-width', hint: 'row rules' },
  { key: 'bodyBorderVertical', label: '--vtc-body-border-vertical-width', hint: 'column rules' },
  { key: 'outerBorder', label: '--vtc-outer-border-width', hint: 'the frame' },
] as const

/**
 * Percentages, all three feeding a `color-mix`. `overridden` greys the delta
 * out once an explicit colour has taken over deriving from it.
 */
const alphaControls = [
  {
    key: 'hoverDelta',
    label: '--vtc-row-hover-delta',
    hint: 'row under the pointer',
    max: 30,
    overridden: () => hoverOverride.value,
  },
  {
    key: 'cellHoverDelta',
    label: '--vtc-cell-hover-delta',
    hint: 'cell under the pointer',
    max: 30,
    overridden: () => cellHoverOverride.value,
  },
  {
    key: 'selectedAlpha',
    label: '--vtc-row-selected-bg alpha',
    hint: 'selected rows',
    max: 100,
    overridden: () => false,
  },
] as const

/** The two "or name a colour instead" escape hatches. */
const hoverOverrides = [
  {
    label: '--vtc-row-hover-bg',
    hint: 'row',
    on: hoverOverride,
    color: hoverColor,
    alpha: hoverColorAlpha,
  },
  {
    label: '--vtc-cell-hover-bg',
    hint: 'cell',
    on: cellHoverOverride,
    color: cellHoverColor,
    alpha: cellHoverColorAlpha,
  },
] as const

const hooks = [
  { selector: ".vt-th[data-sorted='asc' | 'desc']", when: 'the column is a sort key' },
  { selector: '.vt-th[data-filtered]', when: 'the column has an active filter' },
  {
    selector: ".vt-th[data-band-edge='0'], .vt-td[data-band-edge='0']",
    when: 'a header band ends here — the digit is the band’s nesting depth',
  },
  { selector: ".vt-th[data-pinned='left' | 'right']", when: 'the column is pinned to an edge' },
  { selector: ".vt-td[data-align='right' | 'center']", when: 'the column def sets align' },
  { selector: ".vt-td[data-column='salary']", when: 'you want to style one column only' },
  { selector: '.vt-td[data-column-bg]', when: 'the column def sets background' },
  { selector: '.vt-tr:nth-child(odd | even)', when: 'striping rows' },
  { selector: '.vt-td:hover', when: 'the pointer is on one cell' },
  { selector: '.vt-tr[data-selected]', when: 'the row is selected' },
  { selector: '.vt-datatable[data-loading]', when: 'the source is fetching' },
  { selector: '.vt-sort[data-direction]', when: 'styling the sort affordance itself' },
  { selector: '.vt-resize[data-dragging]', when: 'a resize drag is in progress' },
]
/*
  Last in the file, not beside `apply`: `watch` reads its sources once to hold
  an old value, and `themeStyle` reaches the hover refs declared further down —
  which is a `ReferenceError` rather than an `undefined`, since a `const` in a
  module is in its temporal dead zone until the line that declares it runs.

  After the patch, not with it: `getComputedStyle` reports what the browser
  has, and the browser has the new custom properties only once Vue has flushed
  them onto the element.
*/
onMounted(async () => {
  await nextTick()
  readResolved()
})

watch([theme, themeStyle], async () => {
  await nextTick()
  readResolved()
})
</script>

<template>
  <DemoSection
    title="Theming"
    :try-it="[
      'Drag the accent colour: the sort caret, the focus ring and the selected row all follow it.',
      'Set theme to dark on a light page — the table and its filter popover flip, the page does not.',
      'Click a palette, then read the stylesheet snippet at the bottom: that is the CSS to paste.',
    ]"
    blurb="The preset stylesheet is variables and data-attributes all the way down. Nothing below
           touches a component or overrides a rule — it only sets custom properties on the table
           element, which is also all a consumer ever has to do."
    :api="[
      '--vtc-* custom properties',
      'defineTheme',
      'DataTable.theme',
      'createTable',
      'data-* state attributes',
      'ColumnDef.background',
      'ColumnDef.headerBackground',
      '@brillliand/vue-table-chad/style.css',
    ]"
  >
    <template #controls>
      <ControlGroup legend="Palettes" hint="Each one writes every token below at once.">
        <button v-for="preset in presets" :key="preset.label" type="button" @click="apply(preset.palette)">
          {{ preset.label }}
        </button>
      </ControlGroup>

      <ControlGroup legend="DataTable theme">
        <ChoiceControl
          v-model="theme"
          label="theme"
          code
          :options="[
            { value: 'system', label: 'system' },
            { value: 'light', label: 'light' },
            { value: 'dark', label: 'dark' },
          ]"
        />
        <template #hint>
          This browser prefers <strong>{{ prefersDark ? 'dark' : 'light' }}</strong>, so the
          controls started on the preset's {{ prefersDark ? 'dark' : 'light' }} palette.
          <code>theme</code> overrules it: the table gets <code>data-theme</code>, the controls
          move to the matching palette, and the teleported filter panel follows the table rather
          than the browser. App-wide, the same default is
          <code>app.use(createTable({ theme: 'dark' }))</code>.
        </template>
      </ControlGroup>
    </template>

    <div class="theme-groups">
      <section class="group">
        <h4>Colours</h4>
        <div class="grid swatches">
          <label v-for="control in colorControls" :key="control.key">
            <span class="var">{{ control.label }}</span>
            <input v-model="palette[control.key]" type="color" />
          </label>
        </div>
      </section>

      <section class="group">
        <h4>Metrics</h4>
        <div class="grid rows">
          <label v-for="control in metricControls" :key="control.key">
            <span class="var">{{ control.label }}</span>
            <input
              v-model.number="palette[control.key]"
              type="range"
              :min="control.min"
              :max="control.max"
            />
            <span class="value">{{ palette[control.key] }}px</span>
            <span class="hint">{{ control.hint }}</span>
          </label>
        </div>
      </section>

      <section class="group wide">
        <h4>Rules</h4>
        <div class="grid rows">
          <label v-for="control in widthControls" :key="control.key">
            <span class="var">{{ control.label }}</span>
            <input v-model.number="palette[control.key]" type="range" min="0" max="4" />
            <span class="value">{{ palette[control.key] }}px</span>
            <span class="hint">{{ control.hint }}</span>
          </label>
        </div>
      </section>

      <!-- One topic, so one group: the delta derives the hover colour, naming a
           colour replaces that derivation, and the outline is drawn on top of
           whichever won. Split across three panels they read as three features. -->
      <section class="group">
        <h4>Hover and selection</h4>
        <div class="grid rows">
          <label
            v-for="control in alphaControls"
            :key="control.key"
            :data-overridden="control.overridden() || undefined"
          >
            <span class="var">{{ control.label }}</span>
            <input
              v-model.number="palette[control.key]"
              type="range"
              min="0"
              :max="control.max"
              :disabled="control.overridden()"
            />
            <span class="value">{{ palette[control.key] }}%</span>
            <span class="hint">{{ control.hint }}</span>
          </label>
        </div>

        <div class="grid rows">
          <label v-for="control in hoverOverrides" :key="control.label">
            <input v-model="control.on.value" type="checkbox" />
            <span class="var">{{ control.label }}</span>
            <input v-model="control.color.value" type="color" :disabled="!control.on.value" />
            <input
              v-model.number="control.alpha.value"
              type="range"
              min="0"
              max="100"
              :disabled="!control.on.value"
            />
            <span class="value">{{ control.alpha.value }}%</span>
            <span class="hint">{{ control.hint }} hover, as a colour</span>
          </label>
        </div>

        <div class="grid rows">
          <label v-for="control in borderControls" :key="control.label">
            <span class="var">{{ control.label }}</span>
            <input v-model.number="hoverBorder[control.widthKey]" type="range" min="0" max="4" />
            <span class="value">{{ hoverBorder[control.widthKey] }}px</span>
            <input v-model="hoverBorder[control.colorKey]" type="color" />
            <span class="hint">{{ control.hint }}</span>
          </label>
        </div>
      </section>

      <section class="group">
        <h4>Column tint</h4>
        <div class="grid rows column-tint">
          <label>
            <input v-model="tintColumn" type="checkbox" />
            <span class="var">ColumnDef.background</span>
            <select v-model="tintedColumn" :disabled="!tintColumn">
              <option v-for="column in employeeColumns" :key="column.id" :value="column.id">
                {{ column.header }}
              </option>
            </select>
            <input v-model="columnBg" type="color" :disabled="!tintColumn" />
            <input
              v-model.number="columnAlpha"
              type="range"
              min="0"
              max="100"
              :disabled="!tintColumn"
            />
            <span class="value">{{ columnAlpha }}%</span>
          </label>
        </div>
        <p class="hint">
          A field on the column def, not a variable — and a layer, not a swap: below 100% the
          stripes, hover and selection all read through it.
        </p>
      </section>
    </div>

    <details class="all-vars">
      <summary>
        Every <code>--vtc-*</code> variable
        <span v-if="overriddenCount" class="count">{{ overriddenCount }} overridden</span>
      </summary>

      <p class="hint">
        Each control starts on whatever the token resolves to right now, read off the table
        itself — so they follow a preset or a theme switch without this page holding a second
        copy of the palette. Move one and it becomes an override and joins the snippet below;
        <strong>reset</strong> hands it back to the stylesheet, which is not the same as setting
        it to the value it happens to have.
        <button v-if="overriddenCount" type="button" class="reset-all" @click="resetAll">
          reset all {{ overriddenCount }}
        </button>
      </p>

      <div class="theme-groups">
        <section v-for="group in TOKEN_GROUPS" :key="group.label" class="group">
          <h4>{{ group.label }}</h4>
          <div class="grid rows">
            <label
              v-for="token in group.tokens"
              :key="token"
              :data-set="token in overrides || undefined"
            >
              <span class="var">{{ PROPERTY[token] }}</span>

              <input
                v-if="TOKEN_CONTROLS[token].kind === 'color'"
                type="color"
                :value="hexOf(token)"
                @input="setRaw(token, ($event.target as HTMLInputElement).value)"
              />

              <input
                v-else-if="TOKEN_CONTROLS[token].kind === 'text'"
                class="text"
                type="text"
                :value="valueOf(token)"
                @change="setRaw(token, ($event.target as HTMLInputElement).value)"
              />

              <template v-else>
                <input
                  type="range"
                  :min="TOKEN_CONTROLS[token].min"
                  :max="TOKEN_CONTROLS[token].max"
                  :step="TOKEN_CONTROLS[token].step ?? 1"
                  :value="numberOf(token)"
                  @input="setNumber(token, Number(($event.target as HTMLInputElement).value))"
                />
                <span class="value">
                  {{ numberOf(token)
                  }}{{ TOKEN_CONTROLS[token].kind === 'percent' ? '%' : TOKEN_CONTROLS[token].unit ?? '' }}
                </span>
              </template>

              <button
                v-if="token in overrides"
                type="button"
                class="reset"
                @click="resetToken(token)"
              >
                reset
              </button>
              <span class="hint">{{ TOKEN_CONTROLS[token].hint }}</span>
            </label>
          </div>
        </section>
      </div>
    </details>

    <div ref="host" class="theme-host">
      <DataTable
        :columns="themedColumns"
        :source="source"
        :state="state"
        :theme="theme"
        :style="themeStyle"
        selectable
      />
    </div>

    <p class="hint">
      A palette is a set, not a list of independent knobs. Override <code>--vtc-header-bg</code>
      alone while the browser is in dark mode and you get a light header under the dark palette's
      near-white text — which is why every colour here is set together.
    </p>

    <p class="hint">
      The scroll bar down the side of that table — and along the bottom of it, since the columns
      declare more width than the page has — is themed too. Its tokens are under
      <strong>Every <code>--vtc-*</code> variable</strong>, in <strong>Scrollbars</strong>: the
      thumb is a wash of <code>--vtc-text</code>, so it follows the palette the way the hover
      deltas do and every preset on the <strong>Themes</strong> tab gets it without a colour of its
      own. Two size tokens, because two mechanisms are in play:
      <code>--vtc-scrollbar-width</code> takes the keywords <code>auto | thin | none</code> and is
      what Firefox and current Chromium read, while <code>--vtc-scrollbar-size</code> is the length
      and only Safari and older Chromium can honour it.
    </p>

    <pre class="snippet">{{ snippet }}</pre>

    <div class="panel">
      <h3>State hooks</h3>
      <p class="hint">
        Every piece of table state a stylesheet might care about is on the DOM already, so you
        never have to reach into the component to find out about it.
      </p>
      <table class="hooks">
        <tbody>
          <tr v-for="hook in hooks" :key="hook.selector">
            <td><code>{{ hook.selector }}</code></td>
            <td class="hint">{{ hook.when }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="hint">
      The theme is <code>import '@brillliand/vue-table-chad/style.css'</code>, needed with
      <code>DataTable</code> and with primitives alike; the published JS does not load it. It is deliberately not pulled in by the
      package barrel — <code>sideEffects</code> marks the JS modules side-effect-free, so a bare
      CSS import there would be tree-shaken away and you would silently get an unstyled table.
    </p>
  </DemoSection>
</template>

<style scoped>
/* Five groups, each a named topic rather than another run of sliders. The
   panels wrap against each other, so a narrow window stacks them instead of
   squeezing every track down to nothing. */
.theme-groups {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px;
}
.group {
  flex: 1 1 320px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
}
/* `--vtc-body-border-vertical-width` is the longest name on the page, and the
   only one that pushes its hint onto a second line at an even share. */
.group.wide { flex-grow: 1.4; }
.group h4 {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  opacity: 0.6;
}

.grid {
  display: grid;
  gap: 8px 16px;
  font-size: 12.5px;
}
.grid label { display: flex; align-items: center; gap: 6px; min-width: 0; }

/* The swatches carry no track, so they pack several to a row. Every other
   group is one control per row: the name, the track and the readout only line
   up down the group if each row owns the full width. */
.swatches { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }

/* `nowrap` on the name and the readout, not on the whole row: those two are
   what used to break across three lines, and the hint is the one part that can
   afford to drop to a second line rather than push the readout off the end. */
.rows label { flex-wrap: wrap; }
.rows label[data-overridden] { opacity: 0.45; }
.rows .var { flex: none; white-space: nowrap; }
.rows .hint { flex: 1 1 auto; min-width: 0; }
.rows input[type='color'],
.rows input[type='checkbox'],
.rows select { flex: none; }
.rows input[type='range'] { flex: 1; min-width: 60px; }
.value {
  flex: none;
  width: 32px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  text-align: right;
}


/* Closed by default: ninety controls open on arrival would bury the table. */
.all-vars > summary {
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  opacity: 0.75;
}
.all-vars > .hint { margin: 6px 0 10px; }
.all-vars .theme-groups { margin-bottom: 4px; }
/* Wider than the curated panels: these rows carry the longest names in the
   package *and* a hint, and two columns wrap far fewer of them onto a second
   line than three do. */
.all-vars .group { flex: 1 1 440px; }

/* A row that is no longer the stylesheet's says so, since its value alone
   cannot: an override often starts out equal to what it replaced. */
.rows label[data-set] .var { color: var(--accent, #2563eb); font-weight: 600; }
.rows input.text { flex: 1; min-width: 120px; font: inherit; font-size: 11.5px; }
.reset,
.reset-all {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.reset-all { margin-left: 6px; }

/* The one group whose hint is a paragraph rather than a per-row suffix. */
.group > .hint { margin: 0; }

/* The table paints its own background, so give it somewhere to sit. */
.theme-host { padding: 10px; border: 1px solid var(--line); border-radius: 8px; }

.snippet { font-size: 12px; }

.panel { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; }
.panel h3 { margin: 0 0 4px; font-size: 14px; }
.hooks { border-collapse: collapse; font-size: 12.5px; width: 100%; margin-top: 8px; }
.hooks td { padding: 3px 10px 3px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
</style>
