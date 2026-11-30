<script setup lang="ts">
/**
 * Excel's checkbox list: search, tri-state "Select All", and a "(Blanks)" row.
 *
 * Works on a draft copy so nothing applies until the user confirms — checking
 * boxes one at a time must not refetch or re-filter on every click.
 *
 * The checklist is windowed: a 10 000-value column was 10 000 checkbox
 * components, mounted the moment the funnel opened. Only the rows the scroll
 * box can show (plus overscan) render, with two spacers standing in for the
 * rest. Each facet's key and text are derived once per facet list, not once
 * per render.
 */
import { computed, onMounted, onUpdated, ref, watch } from 'vue'
import { useTableLabels } from '../../core/context'
import { useVirtualRows } from '../../core/useVirtualRows'
import type { FacetValue, FilterValue, ValuesFilter } from '../../core/types'
import { compileFoldedMatch, compileTextMatch, foldText } from '../../core/filters/predicates'
import { facetKey } from '../../core/utils/values'
import SelectionCheckbox from './SelectionCheckbox.vue'

const props = defineProps<{
  facets: FacetValue[]
  modelValue: ValuesFilter | undefined
  loading?: boolean
  /** Renders a value for display (dates, enums, booleans). */
  format?: (value: FilterValue) => string
}>()

const emit = defineEmits<{ 'update:modelValue': [filter: ValuesFilter | undefined] }>()

/** The preset's `.vt-valuelist-items` max-height, assumed until the box is measured (happy-dom: always). */
const ASSUMED_LIST_HEIGHT = 210
/** One `.vt-valuelist-row` in the preset, corrected by measuring the first rendered row. */
const FACET_ROW_HEIGHT = 28

interface FacetRow {
  facet: FacetValue
  key: string
  text: string
}

const labels = useTableLabels()
const search = ref('')

/** Checked facet keys, re-seeded from props by the watcher below. */
const checked = ref<Set<string>>(new Set())
const blanksChecked = ref(true)

const nonBlankFacets = computed(() => props.facets.filter((f) => f.value !== null))
/** Key and display text once per facet-list change; the template and the search read these. */
const rows = computed<FacetRow[]>(() =>
  nonBlankFacets.value.map((facet) => ({
    facet,
    key: facetKey(facet.value),
    text: label(facet.value),
  })),
)
/**
 * Folded text per row, read first on the first non-blank term: opening the popover
 * folds nothing, and a keystroke folds only the needle, not every facet again.
 */
const foldedTexts = computed(() => rows.value.map((row) => foldText(row.text)))
const blankFacet = computed(() => props.facets.find((f) => f.value === null))

/** Re-seed the draft whenever the incoming filter or the facet list changes.
 *
 * Not deep: both props are replaced, never mutated, by their owners
 * (`ColumnFilterPopover` and the core facet computation), and a deep watch
 * traversed every facet on every change.
 */
watch(
  () => [props.modelValue, props.facets] as const,
  () => {
    const filter = props.modelValue
    if (!filter || filter.include === null) {
      // No filter yet: everything starts checked, matching Excel.
      checked.value = new Set(rows.value.map((r) => r.key))
      blanksChecked.value = true
    } else {
      checked.value = new Set(filter.include.map(facetKey))
      blanksChecked.value = filter.includeBlanks
    }
  },
  { immediate: true },
)

const filtered = computed<FacetRow[]>(() => {
  const test = compileFoldedMatch(search.value)
  if (!test) return rows.value
  const folded = foldedTexts.value
  return rows.value.filter((_, i) => test(folded[i]!))
})

const box = ref<HTMLElement | null>(null)
const measuredHeight = ref(ASSUMED_LIST_HEIGHT)
const rowHeight = ref(FACET_ROW_HEIGHT)
// No `itemKey`: a search resets the offset below, and nothing else reorders the list.
const virtual = useVirtualRows(filtered, { rowHeight, viewportHeight: measuredHeight })
const { items: windowRows, spaceBefore, spaceAfter } = virtual

/** No ResizeObserver: the preset gives the box a fixed max-height, and without CSS the assumed one holds. */
function measure(): void {
  const el = box.value
  if (!el) return
  measuredHeight.value = el.clientHeight || ASSUMED_LIST_HEIGHT
  const first = el.querySelector<HTMLElement>('.vt-valuelist-row')
  if (first && first.offsetHeight > 0) rowHeight.value = first.offsetHeight
}
onMounted(measure)
onUpdated(measure)

watch(search, () => {
  // A shorter result list must not open scrolled past its end.
  virtual.setScrollOffset(0)
  if (box.value) box.value.scrollTop = 0
})

function label(value: FilterValue): string {
  if (value === null) return labels.value.blanksFacet
  if (props.format) return props.format(value)
  return String(value)
}

/**
 * The blanks row is part of the list, so the search box filters it too —
 * matched against the label itself rather than against a second literal. A
 * translated label and a hardcoded `'(blanks)'` needle would agree only in
 * English, and the row would vanish the moment anything was typed everywhere
 * else.
 */
const blankVisible = computed(() => {
  if (!blankFacet.value) return false
  const test = compileTextMatch(search.value)
  return !test || test(labels.value.blanksFacet)
})

/**
 * Select-all state spans the value rows *and* the blanks row — in Excel,
 * clearing "(Select All)" clears "(Blanks)" with it. Treating blanks
 * separately leaves them checked and silently keeps blank rows in the result.
 */
const allChecked = computed(() => {
  const visible = filtered.value
  if (visible.length === 0 && !blankVisible.value) return false
  const valuesOk = visible.every((row) => checked.value.has(row.key))
  return valuesOk && (!blankVisible.value || blanksChecked.value)
})

const someChecked = computed(() => {
  if (allChecked.value) return false
  const anyValue = filtered.value.some((row) => checked.value.has(row.key))
  return anyValue || (blankVisible.value && blanksChecked.value)
})

function toggle(key: string): void {
  const next = new Set(checked.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  checked.value = next
}

/** "Select All" acts on the search matches only; Apply under a search applies just the checked matches (see `buildFilter`). */
function toggleAll(): void {
  const next = new Set(checked.value)
  const shouldCheck = !allChecked.value
  for (const row of filtered.value) {
    if (shouldCheck) next.add(row.key)
    else next.delete(row.key)
  }
  checked.value = next
  if (blankVisible.value) blanksChecked.value = shouldCheck
}

function buildFilter(): ValuesFilter | undefined {
  // Under a search, Apply applies only the checked matches, like Excel: the
  // rows the search hid are not part of what the user just chose.
  if (search.value.trim() !== '') {
    return {
      kind: 'values',
      include: filtered.value.filter((r) => checked.value.has(r.key)).map((r) => r.facet.value),
      includeBlanks: blankVisible.value && blanksChecked.value,
    }
  }

  // Facets are computed after the other filters and the global search, so the
  // list can lack values the incoming filter still includes. Apply keeps them;
  // rebuilding from the list alone would drop them (or drop the whole filter).
  const listed = new Set(rows.value.map((r) => r.key))
  const unseen = (props.modelValue?.include ?? []).filter(
    (v) => v !== null && !listed.has(facetKey(v)),
  )
  const everyValueChecked = rows.value.every((r) => checked.value.has(r.key))
  const blanksOk = !blankFacet.value || blanksChecked.value
  // Everything checked == no filter at all, so the query stays clean.
  if (everyValueChecked && blanksOk && unseen.length === 0) return undefined

  const include = [
    ...rows.value.filter((r) => checked.value.has(r.key)).map((r) => r.facet.value),
    ...unseen,
  ]
  return { kind: 'values', include, includeBlanks: blanksChecked.value }
}

/**
 * Under a search with nothing checked among the matches, Apply would emit an
 * empty include and hide every row; Excel greys out OK there. `apply()` honours
 * the same rule, as it does while values load.
 */
const cannotApply = computed(() => {
  if (props.loading) return true
  if (search.value.trim() === '') return false
  const anyValue = filtered.value.some((r) => checked.value.has(r.key))
  return !anyValue && !(blankVisible.value && blanksChecked.value)
})

function apply(): void {
  if (cannotApply.value) return
  emit('update:modelValue', buildFilter())
}

function clear(): void {
  checked.value = new Set(rows.value.map((r) => r.key))
  blanksChecked.value = true
  emit('update:modelValue', undefined)
}

defineExpose({ apply, clear })
</script>

<template>
  <div class="vt-valuelist">
    <input
      v-model="search"
      type="search"
      class="vt-valuelist-search"
      :placeholder="labels.searchValuesPlaceholder"
      :aria-label="labels.searchValues"
    />

    <div v-if="loading" class="vt-valuelist-status">{{ labels.loading }}</div>

    <template v-else>
      <label class="vt-valuelist-row vt-valuelist-all">
        <SelectionCheckbox
          :model-value="allChecked"
          :indeterminate="someChecked"
          :label="labels.selectAllValues"
          @update:model-value="toggleAll"
        />
        <span class="vt-valuelist-label">{{ labels.selectAllRow }}</span>
        <span class="vt-valuelist-count">{{ filtered.length + (blankVisible ? 1 : 0) }}</span>
      </label>

      <div
        ref="box"
        class="vt-valuelist-items"
        role="group"
        @scroll.passive="virtual.setScrollOffset(($event.currentTarget as HTMLElement).scrollTop)"
      >
        <p v-if="filtered.length === 0 && !blankVisible" class="vt-valuelist-status">
          {{ labels.noMatchingValues }}
        </p>

        <div
          v-if="spaceBefore > 0"
          class="vt-valuelist-spacer"
          aria-hidden="true"
          :style="{ height: `${spaceBefore}px` }"
        />

        <label v-for="row in windowRows" :key="row.key" class="vt-valuelist-row">
          <SelectionCheckbox
            :model-value="checked.has(row.key)"
            :label="row.text"
            @update:model-value="toggle(row.key)"
          />
          <span class="vt-valuelist-label" :title="row.text">{{ row.text }}</span>
          <span class="vt-valuelist-count">{{ row.facet.count }}</span>
        </label>

        <div
          v-if="spaceAfter > 0"
          class="vt-valuelist-spacer"
          aria-hidden="true"
          :style="{ height: `${spaceAfter}px` }"
        />

        <label v-if="blankFacet && blankVisible" class="vt-valuelist-row vt-valuelist-blank">
          <SelectionCheckbox
            :model-value="blanksChecked"
            :label="labels.blanksCheckbox"
            @update:model-value="blanksChecked = !blanksChecked"
          />
          <span class="vt-valuelist-label">{{ labels.blanksFacet }}</span>
          <span class="vt-valuelist-count">{{ blankFacet.count }}</span>
        </label>
      </div>
    </template>

    <div class="vt-valuelist-actions">
      <button type="button" class="vt-btn" @click="clear">{{ labels.clear }}</button>
      <button type="button" class="vt-btn vt-btn-primary" :disabled="cannotApply" @click="apply">
        {{ labels.apply }}
      </button>
    </div>
  </div>
</template>
