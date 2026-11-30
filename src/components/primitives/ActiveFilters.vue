<script setup lang="ts">
/**
 * Chips summarising what is currently filtered. Without this, a filter set on a
 * column that later got hidden or scrolled away is invisible and unexplainable.
 */
import { computed } from 'vue'
import { requireTableContext, useTableLabels } from '../../core/context'
import type { ColumnDataType, ColumnFilter } from '../../core/types'
import { isBinaryOperator, isIncompleteRule, isUnaryOperator } from '../../core/filters/model'

const context = requireTableContext('ActiveFilters')
const labels = useTableLabels()

const chips = computed(() =>
  context.state.activeFilterIds.value.map((columnId) => {
    const column = context.columns.all.value.find((entry) => entry.id === columnId)
    return {
      columnId,
      label: column?.header ?? columnId,
      summary: describe(context.state.filters.value[columnId]!, column?.type),
    }
  }),
)

function describe(filter: ColumnFilter, type: ColumnDataType | undefined): string {
  const words = labels.value
  if (filter.kind === 'values') {
    const count = filter.include?.length ?? 0
    if (count === 0) return filter.includeBlanks ? words.filterBlanksOnly : words.filterNone
    const listed = count <= 2 ? filter.include!.map((v) => String(v)).join(', ') : words.valueCount(count)
    return filter.includeBlanks ? `${listed}, ${words.blanksFacet}` : listed
  }
  // Rules the predicate skips are not part of what the filter does. If the column type makes every
  // rule unreadable the filter is still active, so fall back rather than render an empty chip.
  let rules = filter.rules.filter((rule) => !isIncompleteRule(rule, type))
  if (rules.length === 0) rules = filter.rules.filter((rule) => !isIncompleteRule(rule))
  const joiner = filter.op === 'or' ? words.conjunctionOr : words.conjunctionAnd
  return rules
    .map((rule) => {
      const name = words.operators[rule.operator]
      if (isUnaryOperator(rule.operator)) return name
      const second =
        isBinaryOperator(rule.operator) && rule.value2 !== undefined && rule.value2 !== ''
          ? ` ${words.conditionAnd} ${rule.value2}`
          : ''
      return `${name} ${rule.value}${second}`
    })
    .join(` ${joiner} `)
}
</script>

<template>
  <div v-if="chips.length" class="vt-chips">
    <span
      v-for="chip in chips"
      :key="chip.columnId"
      class="vt-chip"
      :title="labels.filterChip(chip.label, chip.summary)"
    >
      <strong>{{ chip.label }}</strong>
      <span class="vt-chip-summary">{{ chip.summary }}</span>
      <button
        type="button"
        class="vt-chip-remove"
        :aria-label="labels.clearFilterOn(chip.label)"
        @click="context.state.clearFilter(chip.columnId)"
      >
        ×
      </button>
    </span>
    <button type="button" class="vt-btn vt-btn-link" @click="context.state.clearAllFilters()">
      {{ labels.clearAll }}
    </button>
  </div>
</template>
