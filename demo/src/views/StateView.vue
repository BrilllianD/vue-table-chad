<script setup lang="ts">
/**
 * Hoisting the query out of the table.
 *
 * Pass a ref and `useTableState` stops owning anything — it reads and writes
 * yours. Mirroring is synchronous in both directions, so reading
 * `external.value` immediately after `setPage(3)` gives you page 3, not the old
 * page. That is what makes the URL the source of truth rather than a laggy
 * copy of it.
 */
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  DataTable,
  createQueryState,
  pruneFilters,
  useLocalDataSource,
  useTableState,
  valuesFilter,
  type QueryState,
} from '@brillliand/vue-table-chad'
import { employees, type Employee } from '../data/dataset'
import { employeeColumns } from '../columns'
import DemoSection from '../components/DemoSection.vue'
import ControlGroup from '../components/ControlGroup.vue'
import ToggleControl from '../components/ToggleControl.vue'
import StateInspector from '../components/StateInspector.vue'

const rows = shallowRef(employees.slice(0, 600))

/* ------------------------------------------------------------ URL <-> ref */

/*
 * `#state?` rather than a bare `#`: the tab shell reads the hash up to the `?`
 * to decide which view is open (see `App.vue`), so naming the tab here is what
 * makes a copied link select this view instead of the default one.
 */
const HASH_PREFIX = '#state?q='

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const knownColumn = (id: string): boolean => employeeColumns.some((column) => column.id === id)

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
 * as much as a parse error: `{"sort":1}` parses fine and then throws in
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
  const hash = location.hash
  if (hash.startsWith(HASH_PREFIX)) {
    try {
      return queryFromJson(JSON.parse(decodeURIComponent(hash.slice(HASH_PREFIX.length))))
    } catch {
      // A hand-edited or truncated URL must not brick the page.
    }
  }
  return createQueryState({ pageSize: 10 })
}

/** The single source of truth. The table only ever mirrors this. */
const external = ref<QueryState>(readFromUrl())

const state = useTableState({ state: external })
const source = useLocalDataSource<Employee>(rows, employeeColumns, state.query)

const serialized = computed(() =>
  encodeURIComponent(JSON.stringify({ ...external.value, filters: pruneFilters(external.value.filters) })),
)

const syncUrl = ref(true)

watch(
  serialized,
  (value) => {
    if (syncUrl.value) history.replaceState(null, '', `${HASH_PREFIX}${value}`)
  },
  { immediate: true },
)

/**
 * The other direction: someone pasting or editing a link, or back and forward
 * between tabs. Not back after a query change — `replaceState` above adds no
 * history entry, so there is nothing for back to restore.
 */
function onHashChange(): void {
  external.value = readFromUrl()
}
onMounted(() => window.addEventListener('hashchange', onHashChange))
onUnmounted(() => window.removeEventListener('hashchange', onHashChange))

/* -------------------------------------------------- writing from outside */

/** Proof the ref is the real owner: this bypasses the table entirely. */
function setFromOutside(): void {
  external.value = {
    sort: [{ columnId: 'rating', direction: 'desc' }],
    filters: { department: valuesFilter(['Design']) },
    groupBy: [],
    page: 2,
    pageSize: 5,
    globalSearch: 'a',
  }
}

const copied = ref(false)
async function copyLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(
      `${location.origin}${location.pathname}${HASH_PREFIX}${serialized.value}`,
    )
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    // Guarded the way the Recipes view guards its own copy button. The
    // clipboard refuses for reasons that have nothing to do with this page — an
    // unfocused document is enough — and an unhandled rejection in a click
    // handler is a Vue warning in the console rather than anything the reader
    // can act on. The link is in the address bar either way.
    copied.value = false
  }
}

/** Read straight after a write, to show the mirroring really is synchronous. */
const roundTrip = ref<string>('—')
function proveSync(): void {
  state.setPage(3)
  roundTrip.value = `setPage(3) → external.value.page === ${external.value.page}`
}

const readouts = computed(() => ({
  'sortFor("salary")': state.sortFor('salary'),
  'sortIndexFor("salary")': state.sortIndexFor('salary'),
  'filterFor("department")': state.filterFor('department') ?? null,
  activeFilterIds: state.activeFilterIds.value,
  hasActiveFilters: state.hasActiveFilters.value,
}))
</script>

<template>
  <DemoSection
    title="Hoisted state"
    :try-it="[
      'Sort or filter, then Copy link and open it in a new tab: the same view comes back.',
      'Click Write the ref from outside — the table follows, because it never owned the state.',
      'Edit the q= part of the address bar and press Enter: the table follows the new query.',
    ]"
    blurb="The QueryState lives in a ref that this view owns, mirrored into the URL hash. Sort,
           filter or page the table and the address bar follows; edit the URL and the table
           follows. The hash is written with replaceState, so a query change adds no history
           entry and the back button leaves the view. Nothing in the table knows the URL exists."
    :api="[
      'useTableState({ state })',
      'createQueryState',
      'toggleSort',
      'setSort',
      'clearSort',
      'sortFor',
      'sortIndexFor',
      'setFilter',
      'clearFilter',
      'clearAllFilters',
      'filterFor',
      'activeFilterIds',
      'hasActiveFilters',
      'setPage',
      'setPageSize',
      'setSearch',
      'reset',
      'pruneFilters',
    ]"
  >
    <template #controls>
      <ControlGroup legend="The hoisted ref">
        <ToggleControl
          v-model="syncUrl"
          label="write to the URL"
          hint="every change lands in the hash; off stops the mirror, not the table"
        />
        <button type="button" @click="copyLink()">{{ copied ? 'Copied ✓' : 'Copy link' }}</button>
        <button type="button" @click="setFromOutside()">Write the ref from outside</button>
        <button type="button" @click="proveSync()">Prove the sync is synchronous</button>
        <template v-if="roundTrip !== '—'" #hint><code>{{ roundTrip }}</code></template>
      </ControlGroup>

      <ControlGroup legend="Imperative API" hint="Each button is one TableState call; the ref and the URL follow.">
      <button type="button" @click="state.toggleSort('salary')">toggleSort('salary')</button>
      <button type="button" @click="state.toggleSort('rating', true)">
        toggleSort('rating', additive)
      </button>
      <button type="button" @click="state.setSort('name', 'asc')">setSort('name', 'asc')</button>
      <button type="button" @click="state.clearSort()">clearSort()</button>
      <button type="button" @click="state.setFilter('role', valuesFilter(['Staff', 'Principal']))">
        setFilter('role', …)
      </button>
      <button type="button" @click="state.clearFilter('role')">clearFilter('role')</button>
      <button type="button" @click="state.clearAllFilters()">clearAllFilters()</button>
      <button type="button" @click="state.setSearch('ada')">setSearch('ada')</button>
      <button type="button" @click="state.setPage(4)">setPage(4)</button>
      <button type="button" @click="state.setPageSize(5)">setPageSize(5)</button>
      <button type="button" @click="state.reset()">reset()</button>
      </ControlGroup>
    </template>

    <DataTable :columns="employeeColumns" :source="source" :state="state" selectable />

    <div class="panels">
      <StateInspector label="external ref — the single source of truth" :value="external" open />
      <StateInspector label="Derived readouts" :value="readouts" />
    </div>

    <p class="hint">
      Note that <code>setFilter</code> and <code>setSearch</code> reset the page to 1 on your
      behalf. Page 7 of a result set that just shrank to 3 pages renders empty, and that reads as
      a bug every time.
    </p>
  </DemoSection>
</template>

<style scoped>
.panels { display: grid; gap: 8px; }
</style>
