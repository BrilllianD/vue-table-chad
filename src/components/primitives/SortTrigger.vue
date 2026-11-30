<script setup lang="ts">
/**
 * The clickable header label: cycles asc → desc → unsorted, and shift-click
 * stacks sort keys.
 *
 * Shift (or ctrl/cmd) appends to the multi-sort instead of replacing it,
 * and the badge shows the column's position in that ordering.
 */
import { computed } from 'vue'
import { useTableContext, useTableLabels } from '../../core/context'
import type { SortDirection } from '../../core/types'

const props = withDefaults(
  defineProps<{
    columnId: string
    label?: string
    /** Stand-ins for the context, so this works outside a TableRoot. */
    direction?: SortDirection | false
    /** An explicit one shows its badge whenever it is above 0, however many keys are sorted. */
    index?: number
    disabled?: boolean
  }>(),
  // `direction` includes `false` in its type, so Vue counts it as a boolean
  // prop and casts an absent one to `false` — which reads as "not sorted" and
  // would shadow the injected direction for good. The explicit `undefined`
  // keeps "not passed" distinguishable from "passed as false".
  { direction: undefined },
)

const emit = defineEmits<{ toggle: [columnId: string, additive: boolean] }>()

const context = useTableContext()
const labels = useTableLabels()

const direction = computed(() => props.direction ?? context?.state.sortFor(props.columnId) ?? false)
const index = computed(() => props.index ?? context?.state.sortIndexFor(props.columnId) ?? 0)
/** Only worth showing a rank when more than one key is active; a rank passed in is shown as given. */
const showIndex = computed(() =>
  props.index !== undefined
    ? props.index > 0
    : index.value > 0 && (context?.state.sort.value.length ?? 0) > 1,
)
/** The root's header for a column given no `label`. */
const labelText = computed(
  () =>
    props.label ??
    context?.columns.all.value.find((entry) => entry.id === props.columnId)?.header ??
    props.columnId,
)

function onClick(event: MouseEvent | KeyboardEvent): void {
  if (props.disabled) return
  const additive = event.shiftKey || event.ctrlKey || event.metaKey
  emit('toggle', props.columnId, additive)
  context?.state.toggleSort(props.columnId, additive)
}
</script>

<template>
  <button
    type="button"
    class="vt-sort"
    :disabled="disabled"
    :data-direction="direction || 'none'"
    :title="labels.sortByColumn(labelText)"
    @click="onClick"
  >
    <span class="vt-sort-label"><slot>{{ labelText }}</slot></span>
    <span class="vt-sort-icon" aria-hidden="true">
      <template v-if="direction === 'asc'">▲</template>
      <template v-else-if="direction === 'desc'">▼</template>
      <template v-else>⇅</template>
    </span>
    <span v-if="showIndex" class="vt-sort-index">{{ index }}</span>
  </button>
</template>
