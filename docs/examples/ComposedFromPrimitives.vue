<!--
  The standalone-primitive contract (CLAUDE.md, "Every primitive works
  standalone") end to end: no <DataTable>, no <TableRoot>, no stylesheet
  import. Every primitive below takes its state as an explicit prop instead
  of reading an injected context — CLAUDE.md names TableRow and TableGrid
  among the primitives `tests/tableGrid.spec.ts` and friends pin to this.

  This is what "headless" buys: the markup — the header cells, the sort
  controls, the rows, the pager — is entirely this file's. TableGrid renders
  the <table> element itself.
-->
<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import {
  SortTrigger,
  TableGrid,
  TableHeaderCell,
  TablePagination,
  TableRow,
  applySortRule,
  filterRows,
  nextDirection,
  sortRows,
  useColumns,
  type ColumnDef,
  type SortRule,
} from '@brillliand/vue-table-chad'

type Person = { id: number; name: string; department: string; role: string; salary: number }

const columns: ColumnDef<Person>[] = [
  { id: 'name', header: 'Name', type: 'text' },
  { id: 'department', header: 'Department', type: 'enum', options: ['Engineering', 'Design', 'Sales', 'Support'] },
  { id: 'role', header: 'Role', type: 'text' },
  { id: 'salary', header: 'Salary', type: 'number', align: 'right' },
]

function makePeople(count: number): Person[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Person ${i + 1}`,
    department: ['Engineering', 'Design', 'Sales', 'Support'][i % 4]!,
    role: ['Junior', 'Mid', 'Senior', 'Staff'][(i * 7) % 4]!,
    salary: 50_000 + ((i * 7919) % 90_000),
  }))
}

const all = shallowRef<Person[]>(makePeople(300))
const sort = shallowRef<SortRule[]>([])
const page = shallowRef(1)
const pageSize = 10

const filtered = computed(() => filterRows(all.value, columns, { filters: {}, globalSearch: '' }))
const sorted = computed(() => sortRows(filtered.value, sort.value, columns))
const pageRows = computed(() => {
  const start = (page.value - 1) * pageSize
  return sorted.value.slice(start, start + pageSize)
})

function directionFor(columnId: string): 'asc' | 'desc' | false {
  return sort.value.find((rule) => rule.columnId === columnId)?.direction ?? false
}

// useColumns is a composable, not a component — it works with no TableRoot
// above it, and is what turns a ColumnDef[] into the ResolvedColumn[] every
// primitive below wants (pin offsets, sort state, and the rest). `sortFor` is
// what puts the sort on the header cells' `aria-sort` and `data-sorted`.
const { visible: resolved } = useColumns<Person>(columns, { sortFor: directionFor })

function onToggle(columnId: string, additive: boolean): void {
  sort.value = applySortRule(sort.value, columnId, nextDirection(directionFor(columnId)), additive)
}
</script>

<template>
  <TableGrid :columns="resolved">
    <thead>
      <tr>
        <TableHeaderCell v-for="column in resolved" :key="column.id" :column="column">
          <SortTrigger
            :column-id="column.id"
            :label="column.header ?? column.id"
            :direction="directionFor(column.id)"
            @toggle="onToggle"
          />
        </TableHeaderCell>
      </tr>
    </thead>
    <tbody>
      <TableRow
        v-for="(row, index) in pageRows"
        :key="row.id"
        :row="row"
        :columns="resolved"
        :index="index"
      />
    </tbody>
  </TableGrid>

  <TablePagination
    :page="page"
    :page-size="pageSize"
    :total="filtered.length"
    @update:page="page = $event"
  />
</template>
