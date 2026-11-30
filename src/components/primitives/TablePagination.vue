<script setup lang="ts">
/**
 * Pagination bar. Falls back to the injected table context, but every input can
 * be passed explicitly — so it also works as a standalone pager for any list.
 *
 * Inside a `TableRoot` and given none of `page`, `pageSize`, `total` or
 * `siblingCount`, it shows the root's own pagination, so the root's
 * `siblingCount` reaches it; any of them passed and it computes its own.
 */
import { computed } from 'vue'
import { useTableContext, useTableLabels } from '../../core/context'
import { usePagination, type UsePagination } from '../../core/usePagination'
import { DEFAULT_PAGE_SIZE } from '../../core/useTableState'

const props = withDefaults(
  defineProps<{
    page?: number
    pageSize?: number
    total?: number
    /** Options of the size select. The current page size is listed even when it is not here. */
    pageSizes?: number[]
    /** Numbered pages each side of the current one. Left out, the table root's, else 1. */
    siblingCount?: number
    showPageSize?: boolean
    showSummary?: boolean
  }>(),
  {
    pageSizes: () => [10, 25, 50, 100],
    showPageSize: true,
    showSummary: true,
  },
)

const emit = defineEmits<{
  'update:page': [page: number]
  'update:pageSize': [size: number]
}>()

const context = useTableContext()
const labels = useTableLabels()

const page = computed(() => props.page ?? context?.state.page.value ?? 1)
// Without a `pageSize` prop, the same rule `useTable` applies: a source that
// owns its paging has one page, so a pager computing its own (a lone
// `siblingCount` sends it down this path) must not list pages that change nothing.
const total = computed(() => props.total ?? context?.source.total.value ?? 0)
const pageSize = computed(
  () =>
    props.pageSize ??
    (context?.source.ownsPaging
      ? Math.max(1, total.value)
      : (context?.state.pageSize.value ?? DEFAULT_PAGE_SIZE)),
)

function goTo(next: number): void {
  emit('update:page', next)
  context?.state.setPage(next)
}

const own = usePagination(page, pageSize, total, {
  siblingCount: () => props.siblingCount,
  onChange: goTo,
})

// Inheriting reads the root's pagination, so its `siblingCount` (and its page
// size, which an owned-paging source sets to the total) reaches the pager. Only
// the navigators are wrapped: a page change must still emit `update:page`, and
// `goTo` writes the same `setPage` the root's `go` does. `own`'s computeds are
// lazy, so the branch not in use costs nothing.
const inherits = computed(
  () =>
    context !== undefined &&
    props.page === undefined &&
    props.pageSize === undefined &&
    props.total === undefined &&
    props.siblingCount === undefined,
)

function inheritFrom(root: UsePagination): UsePagination {
  const move = (next: number): void => {
    const clamped = Math.min(Math.max(next, 1), Math.max(root.pageCount.value, 1))
    if (clamped !== root.page.value) goTo(clamped)
  }
  return {
    ...root,
    go: move,
    first: () => move(1),
    prev: () => move(root.page.value - 1),
    next: () => move(root.page.value + 1),
    last: () => move(root.pageCount.value),
  }
}

const inherited = context ? inheritFrom(context.pagination) : undefined
const pagination = computed<UsePagination>(() => (inherits.value && inherited ? inherited : own))

const sizeOptions = computed(() =>
  props.pageSizes.includes(pageSize.value)
    ? props.pageSizes
    : [...props.pageSizes, pageSize.value].sort((a, b) => a - b),
)

function onPageSize(event: Event): void {
  const size = Number((event.target as HTMLSelectElement).value)
  emit('update:pageSize', size)
  context?.state.setPageSize(size)
}
</script>

<template>
  <nav class="vt-pagination" :aria-label="labels.pagination">
    <slot name="summary" :pagination="pagination" :total="total">
      <span v-if="showSummary" class="vt-pagination-summary">
        <template v-if="total === 0">{{ labels.noRows }}</template>
        <template v-else>
          {{ labels.rowRange(pagination.firstRow.value, pagination.lastRow.value, total) }}
        </template>
      </span>
    </slot>

    <div class="vt-pagination-controls">
      <button
        type="button"
        class="vt-page-btn"
        :disabled="!pagination.canPrev.value"
        :aria-label="labels.firstPage"
        @click="pagination.first()"
      >
        «
      </button>
      <button
        type="button"
        class="vt-page-btn"
        :disabled="!pagination.canPrev.value"
        :aria-label="labels.previousPage"
        @click="pagination.prev()"
      >
        ‹
      </button>

      <template v-for="(item, i) in pagination.items.value" :key="`${item}-${i}`">
        <span v-if="item === 'ellipsis'" class="vt-page-ellipsis">…</span>
        <button
          v-else
          type="button"
          class="vt-page-btn"
          :data-current="item === pagination.page.value || undefined"
          :aria-current="item === pagination.page.value ? 'page' : undefined"
          @click="pagination.go(item)"
        >
          {{ item }}
        </button>
      </template>

      <button
        type="button"
        class="vt-page-btn"
        :disabled="!pagination.canNext.value"
        :aria-label="labels.nextPage"
        @click="pagination.next()"
      >
        ›
      </button>
      <button
        type="button"
        class="vt-page-btn"
        :disabled="!pagination.canNext.value"
        :aria-label="labels.lastPage"
        @click="pagination.last()"
      >
        »
      </button>
    </div>

    <label v-if="showPageSize" class="vt-pagination-size">
      <span class="vt-visually-hidden">{{ labels.rowsPerPage }}</span>
      <select :value="pageSize" @change="onPageSize">
        <option v-for="size in sizeOptions" :key="size" :value="size">
          {{ labels.pageSizeOption(size) }}
        </option>
      </select>
    </label>
  </nav>
</template>
