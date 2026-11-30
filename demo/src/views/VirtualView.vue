<script setup lang="ts">
/**
 * A hundred thousand rows, one scroll, and about thirty `<tr>`s.
 *
 * Everything else in this demo caps the DOM with `pageSize`. This view removes
 * the cap and puts a window in its place: the page becomes the whole result
 * set, and the `<tbody>` renders the slice the scroll box can show, with two
 * spacer rows standing in for the height of everything else.
 *
 * Three things are worth doing rather than reading about.
 *
 * **Watch the counter while you scroll.** It says how many rows are in the
 * document. It does not move. The `<table>` is nearly two million pixels tall
 * and about thirty of them are real.
 *
 * **Turn the cursor on and hold the down arrow.** The ring walks past the
 * bottom of the window and the window follows it. A cursor position is a row id
 * — scrolling does not change which row it names — so the body scrolls the row
 * back into the document and asks for the focus again. Then scroll away with
 * the mouse and press Tab: exactly one cell is still reachable, because the
 * tab stop falls to a rendered row rather than to a row that is no longer
 * there.
 *
 * **Group it, scroll deep, then collapse the band you are inside.** The virtual
 * height shrinks by the rows the band was holding, and you land on that band's
 * header row rather than a thousand rows further down — the offset is anchored
 * to an item, not to a pixel. Folding does not rebuild the group tree either —
 * that is P1-6's split, and `tests/invalidation.spec.ts` holds it to it — so a
 * collapse at 100k costs a walk, not a regroup.
 *
 * **Set the row height wrong, then turn `measureRows` on.** The spacers and the
 * scrollbar are arithmetic over a declared height, so a group row that lays out
 * taller than a data row makes the table slightly taller than its rows —
 * bounded by the window rather than accumulating, which is why the switch is
 * off by default: it buys exactness for one forced layout per update.
 *
 * What it costs is worth being straight about: virtual mode is a page size of
 * everything, so the filter, the sort and the grouping all run over the whole
 * dataset on every change rather than over a page. The scroll is free; the
 * pipeline underneath is the same pipeline, doing the same work at full size.
 *
 * **Turn selection on and click a row.** It used to be off here: the header
 * checkbox's tri-state asked "are all of these selected" over every row on
 * every click, which is 8.2ms at 100k. It now counts from the selection — a
 * list as long as your own clicks — rather than from the rows, so the click
 * costs the same here as it does on a page of 25.
 */
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import {
  DataTable,
  OVERSCAN_ROWS,
  useLocalDataSource,
  useTableState,
  useVirtualRows,
  VirtualBody,
  type TableState,
} from '@brillliand/vue-table-chad'
import { makeRows, type Employee } from '../data/dataset'
import { employeeColumns } from '../columns'
import { useGroupingToggle } from '../chrome'
import DemoSection from '../components/DemoSection.vue'
import ControlGroup from '../components/ControlGroup.vue'
import ToggleControl from '../components/ToggleControl.vue'
import ChoiceControl from '../components/ChoiceControl.vue'
import RangeControl from '../components/RangeControl.vue'
import StateInspector from '../components/StateInspector.vue'

const count = ref(100_000)
const rows = shallowRef<Employee[]>(makeRows(count.value))

const virtual = ref(true)
const cursor = ref(false)
const selectable = ref(false)
const measureRows = ref(false)
const rowHeight = ref(38)

const state: TableState = useTableState({ pageSize: 25 })
const { grouped, toggleGrouping } = useGroupingToggle(state)
const source = useLocalDataSource<Employee>(rows, employeeColumns, state.query)

/** Regenerating is not free, and is deliberately not part of anything timed. */
function setCount(next: number): void {
  count.value = next
  rows.value = makeRows(next)
  state.setPage(1)
}

/**
 * How many rows are actually in the document.
 *
 * Read off the DOM rather than derived, because the derived number would be
 * this view agreeing with itself. It is refreshed on a timer rather than on
 * scroll: reading `querySelectorAll` from a scroll handler would be this page
 * making the thing it is measuring slower.
 *
 * Bound to the view's lifetime: started on mount and cleared on unmount, and
 * scoped to this view's own table. A timer per visit would keep running over
 * whatever view is open next, including the ones that measure.
 */
const rendered = ref(0)
const virtualHeight = ref(0)
const tableBox = ref<HTMLElement | null>(null)
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => {
    rendered.value = tableBox.value?.querySelectorAll('.vt-tbody .vt-tr').length ?? 0
    virtualHeight.value = Math.round(
      tableBox.value?.querySelector('.vt-tbody')?.getBoundingClientRect().height ?? 0,
    )
  }, 500)
})
onUnmounted(() => clearInterval(timer))

const windowSize = computed(() => `${OVERSCAN_ROWS} beyond each edge`)

/**
 * The composable on its own: the same window arithmetic the table's body uses,
 * run over the rows the source currently holds, with no DOM involved. Reads
 * only existing state, so it adds no timer.
 */
const sample = useVirtualRows(() => source.rows.value, {
  rowHeight: () => rowHeight.value,
  viewportHeight: 400,
  enabled: () => virtual.value,
})
/**
 * The sample is fed the scroll offset of the very box it describes: the table's
 * own scroll parent, found through `tableBox`. A passive listener, one number
 * written per event — the composable floors it to a row, so a scroll that does
 * not move the window propagates nothing.
 */
let sampledBox: Element | null = null
function onSampleScroll(event: Event): void {
  sample.setScrollOffset((event.currentTarget as HTMLElement).scrollTop)
}
onMounted(() => {
  sampledBox = tableBox.value?.querySelector('.vt-scroll') ?? null
  sampledBox?.addEventListener('scroll', onSampleScroll, { passive: true })
})
onUnmounted(() => sampledBox?.removeEventListener('scroll', onSampleScroll))
const sampleWindow = computed(() => ({
  start: sample.start.value,
  end: sample.end.value,
  rendered: sample.items.value.length,
  totalSize: sample.totalSize.value,
}))

/** `VirtualBody` outside any table: a plain list windowed by props alone. */
const plainItems = Array.from({ length: 2_000 }, (_, i) => `Item ${i + 1}`)
const plainBox = ref<HTMLElement | null>(null)
</script>

<template>
  <DemoSection
    title="Virtual rows"
    :try-it="[
      'Scroll fast and watch the rows-in-the-document count under the controls stay flat.',
      'Turn on group by department + role and collapse a band — the window reflows without a dataset pass.',
      'Switch to 100k rows, then type in the search box.',
    ]"
    blurb="A hundred thousand rows as one continuous scroll. The page size becomes the whole result
           set and the tbody renders only what the box can show — two spacer rows stand in for the
           height of everything else, so the scrollbar is honest and the DOM is not."
    :api="[
      'DataTable virtual',
      'DataTable rowHeight',
      'DataTable measureRows',
      'DataTable overscan',
      'useVirtualRows',
      'VirtualBody',
      'OVERSCAN_ROWS',
    ]"
  >
    <template #controls>
      <ControlGroup legend="Window">
        <ToggleControl
          v-model="virtual"
          label="virtual"
          code
          hint="off is the same table paginated, for comparison"
        />
        <RangeControl
          v-model="rowHeight"
          label="rowHeight"
          code
          :min="24"
          :max="80"
          :step="2"
          unit="px"
          hint="what the window is placed with"
        />
        <ToggleControl
          v-model="measureRows"
          label="measureRows"
          code
          hint="measure real heights instead of trusting rowHeight"
        />
        <ChoiceControl
          :model-value="count"
          label="rows"
          :options="[
            { value: 10_000, label: '10k' },
            { value: 100_000, label: '100k' },
          ]"
          @update:model-value="setCount"
        />
      </ControlGroup>

      <ControlGroup legend="Combined with">
        <ToggleControl v-model="cursor" label="cellCursor" code />
        <ToggleControl v-model="selectable" label="selectable" code />
        <ToggleControl
          :model-value="grouped"
          label="group by department + role"
          hint="bands in a virtual window, collapsible"
          @update:model-value="toggleGrouping"
        />
      </ControlGroup>

      <p class="hint">
        <strong>{{ rendered }}</strong> rows in the document, out of
        {{ source.total.value.toLocaleString() }} matching —
        {{ virtual ? `a window plus ${windowSize}` : 'one page at a time' }}. The
        <code>&lt;tbody&gt;</code> is {{ virtualHeight.toLocaleString() }}px tall either way.
      </p>
    </template>

    <div ref="tableBox">
      <DataTable
        :columns="employeeColumns"
        :source="source"
        :state="state"
        :virtual="virtual"
        :row-height="rowHeight"
        :measure-rows="measureRows"
        :cell-cursor="cursor"
        :selectable="selectable"
        :group-mode="'client'"
      />
    </div>

    <StateInspector label="useVirtualRows over the rows held now" :value="sampleWindow" />

    <p class="hint">
      <code>VirtualBody</code> needs no table: here it windows 2,000 plain strings in a 120px box.
    </p>
    <div ref="plainBox" class="plain-box">
      <table>
        <VirtualBody
          :items="plainItems"
          :row-height="24"
          :viewport-height="120"
          :scroll-parent="plainBox"
        >
          <template #default="{ items }">
            <tr v-for="item in items" :key="item" class="plain-row">
              <td>{{ item }}</td>
            </tr>
          </template>
        </VirtualBody>
      </table>
    </div>
  </DemoSection>
</template>

<style scoped>
.plain-box { height: 120px; overflow: auto; border: 1px solid var(--vtc-border, #ccc); }
.plain-row td { height: 24px; box-sizing: border-box; padding: 0 8px; }
</style>
