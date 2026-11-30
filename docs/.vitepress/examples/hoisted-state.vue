<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  DataTable,
  createQueryState,
  pruneFilters,
  useLocalDataSource,
  useTableState,
  type ColumnDef,
  type QueryState,
} from '@brillliand/vue-table-chad'
import '@brillliand/vue-table-chad/style.css'

type Person = { id: number; name: string; department: string; salary: number; hiredAt: string }

const columns: ColumnDef<Person>[] = [
  { id: 'name', header: 'Name', type: 'text', pinned: 'left' },
  { id: 'department', header: 'Department', type: 'enum', options: ['Engineering', 'Design', 'Sales', 'Support'] },
  {
    id: 'salary',
    header: 'Salary',
    type: 'number',
    align: 'right',
    format: (v) => (v == null ? '—' : `$${Number(v).toLocaleString()}`),
  },
  { id: 'hiredAt', header: 'Hired', type: 'date' },
]

function makePeople(count: number): Person[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Person ${i + 1}`,
    department: ['Engineering', 'Design', 'Sales', 'Support'][i % 4]!,
    salary: 50_000 + ((i * 7919) % 90_000),
    hiredAt: new Date(2015 + (i % 9), i % 12, 1 + (i % 28)).toISOString().slice(0, 10),
  }))
}

const rows = shallowRef<Person[]>(makePeople(600))

/*
 * `?q=` rather than the hash: this page is one of many on a VitePress site,
 * and writing the hash would send the reader to whatever anchor it named.
 * `replaceState` writes the URL without navigating either way.
 */
const PARAM = 'q'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const knownColumn = (id: string): boolean => columns.some((column) => column.id === id)

const isPositiveInt = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1

/** One filter, only if it has the shape `filterRows` reads; anything else is dropped. */
function isFilter(value: unknown): value is QueryState['filters'][string] {
  if (!isRecord(value)) return false
  if (value.kind === 'values') {
    return (
      (value.include === null || Array.isArray(value.include)) && typeof value.includeBlanks === 'boolean'
    )
  }
  if (value.kind === 'conditions') {
    return (
      (value.op === 'and' || value.op === 'or') &&
      Array.isArray(value.rules) &&
      value.rules.every((rule) => isRecord(rule) && typeof rule.operator === 'string')
    )
  }
  return false
}

/**
 * A query out of whatever JSON the link held, each field kept only when it has
 * the right shape and left at its default when not.
 *
 * A link is input. "Must not brick the page" covers a well-formed wrong shape
 * as much as a parse error: `?q={"sort":1}` parses fine and then throws in
 * `sortFor` during render if it is spread over the defaults unchecked. A column
 * id the table does not have is dropped the same way: it would sort or group
 * by nothing and still be written back into the URL.
 */
function queryFromJson(parsed: unknown): QueryState {
  const query = createQueryState({ pageSize: 10 })
  if (!isRecord(parsed)) return query

  const { sort, filters, groupBy, page, pageSize, globalSearch } = parsed
  if (
    Array.isArray(sort) &&
    sort.every(
      (rule) =>
        isRecord(rule) &&
        typeof rule.columnId === 'string' &&
        (rule.direction === 'asc' || rule.direction === 'desc'),
    )
  ) {
    query.sort = (sort as QueryState['sort']).filter((rule) => knownColumn(rule.columnId))
  }
  if (isRecord(filters)) {
    for (const [id, filter] of Object.entries(filters)) {
      if (knownColumn(id) && isFilter(filter)) query.filters[id] = filter
    }
  }
  if (Array.isArray(groupBy) && groupBy.every((id) => typeof id === 'string')) {
    query.groupBy = groupBy.filter(knownColumn)
  }
  if (isPositiveInt(page)) query.page = page
  if (isPositiveInt(pageSize)) query.pageSize = pageSize
  if (typeof globalSearch === 'string') query.globalSearch = globalSearch
  return query
}

function readFromUrl(): QueryState {
  const raw = new URLSearchParams(location.search).get(PARAM)
  if (raw) {
    try {
      return queryFromJson(JSON.parse(raw))
    } catch {
      // A hand-edited or truncated URL must not brick the page.
    }
  }
  return createQueryState({ pageSize: 10 })
}

/**
 * The single source of truth. `useTableState({ state })` stops owning anything
 * and mirrors this ref instead — both ways, and synchronously, so reading it
 * straight after `state.setPage(3)` gives you page 3 rather than the old one.
 */
const external = ref<QueryState>(createQueryState({ pageSize: 10 }))

const state = useTableState({ state: external })
const source = useLocalDataSource(rows, columns, state.query)

/** `pruneFilters` drops the cleared ones, so the URL carries no empty filters. */
const serialized = computed(() =>
  JSON.stringify({ ...external.value, filters: pruneFilters(external.value.filters) }),
)

watch(serialized, (value) => {
  const params = new URLSearchParams(location.search)
  params.set(PARAM, value)
  history.replaceState(null, '', `${location.pathname}?${params}`)
})

/**
 * The other direction: a link opened, pasted or edited, or back and forward
 * between this page's own entries (an anchor jump adds one). Not back after a
 * query change — `replaceState` above adds no history entry, so there is
 * nothing for back to restore.
 */
function onPopState(): void {
  external.value = readFromUrl()
}

/*
 * The URL is read on mount rather than during setup: this page is prerendered,
 * and `location` does not exist on the server. Reading it here means the first
 * client render matches the server's and the URL is applied a tick later.
 */
onMounted(() => {
  external.value = readFromUrl()
  window.addEventListener('popstate', onPopState)
})
onUnmounted(() => window.removeEventListener('popstate', onPopState))

/** Proof the ref is the real owner: this bypasses the table entirely. */
function jumpToPage3(): void {
  external.value = { ...external.value, page: 3 }
}
</script>

<template>
  <p>
    <button type="button" @click="jumpToPage3()">Write page 3 into the ref</button>
    <code>{{ serialized }}</code>
  </p>

  <!-- Nothing below knows the URL exists. -->
  <DataTable :columns="columns" :source="source" :state="state" />
</template>
