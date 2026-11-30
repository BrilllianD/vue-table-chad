import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import DataTable from '../src/components/preset/DataTable.vue'
import { useLocalDataSource } from '../src/core/useLocalDataSource'
import { useTableState } from '../src/core/useTableState'
import type { ColumnDef, ColumnGroupDef, ResolvedColumn } from '../src/core/types'

export interface Person {
  id: number
  name: string
  department: string
  salary: number | null
  hiredAt: string | null
  active: boolean
}

export const people: Person[] = [
  { id: 1, name: 'Ada Lovelace', department: 'Engineering', salary: 120000, hiredAt: '2021-03-05', active: true },
  { id: 2, name: 'Grace Hopper', department: 'Engineering', salary: 145000, hiredAt: '2019-11-20', active: true },
  { id: 3, name: 'Alan Turing', department: 'Research', salary: 130000, hiredAt: '2020-01-15', active: false },
  { id: 4, name: 'Katherine Johnson', department: 'Research', salary: null, hiredAt: '2022-07-01', active: true },
  { id: 5, name: 'Item 10', department: 'Support', salary: 60000, hiredAt: null, active: false },
  { id: 6, name: 'Item 2', department: 'Support', salary: 65000, hiredAt: '2023-02-28', active: true },
  { id: 7, name: 'Barbara Liskov', department: '', salary: 150000, hiredAt: '2018-05-09', active: true },
]

export const personColumns: ColumnDef<Person>[] = [
  { id: 'name', header: 'Name', type: 'text' },
  { id: 'department', header: 'Department', type: 'enum' },
  { id: 'salary', header: 'Salary', type: 'number' },
  { id: 'hiredAt', header: 'Hired', type: 'date' },
  { id: 'active', header: 'Active', type: 'boolean' },
]

/**
 * The same columns with aggregates declared. A separate export rather than a
 * change to `personColumns`: declaring an aggregate changes the group row's
 * markup, and every existing spec asserts against the plain shape.
 */
export const aggregatedPersonColumns: ColumnDef<Person>[] = personColumns.map((column) => {
  if (column.id === 'salary') return { ...column, aggregate: 'sum' as const }
  if (column.id === 'hiredAt') return { ...column, aggregate: 'min' as const }
  return column
})

export function names(rows: Person[]): string[] {
  return rows.map((row) => row.name)
}

/**
 * Bands over `personColumns`: an *Identity* band, and a *Record* band holding a
 * nested *Money* one, so a header three rows deep has something to build from.
 */
export const personColumnGroups: ColumnGroupDef[] = [
  { id: 'identity', header: 'Identity' },
  { id: 'record', header: 'Record' },
  { id: 'money', header: 'Money', parent: 'record', collapseTo: 'salary' },
]

/**
 * The same columns with bands declared. A separate export for the same reason
 * `aggregatedPersonColumns` is one: declaring a band adds a header row, and
 * every existing spec asserts against the single-row shape.
 *
 * `active` deliberately stays outside every band — a header is only correct if
 * an unbanded column still spans down to the body.
 */
export const groupedPersonColumns: ColumnDef<Person>[] = personColumns.map((column) => {
  if (column.id === 'name' || column.id === 'department') return { ...column, group: 'identity' }
  if (column.id === 'salary') return { ...column, group: 'money' }
  if (column.id === 'hiredAt') return { ...column, group: 'record' }
  return column
})

/**
 * A column as `useColumns().visible` would hand it over, written out so a spec
 * about one primitive does not run the whole column pipeline. One copy: a new
 * required `ResolvedColumn` field is added here and nowhere else. `extra` is
 * spread last, so a spec overrides a field (`resolvedWidth: undefined` for a
 * flexible column) rather than writing the literal again.
 */
export function resolved<TRow = Record<string, unknown>>(
  id: string,
  extra: Partial<ResolvedColumn<TRow>> = {},
): ResolvedColumn<TRow> {
  return {
    id,
    header: id,
    visible: true,
    collapsed: false,
    order: 0,
    resolvedWidth: 100,
    pinned: false,
    pinOffset: 0,
    sortDirection: false,
    sortIndex: 0,
    hasFilter: false,
    ...extra,
  }
}

export interface MountDataTableOptions {
  /** Defaults to `personColumns`; passed to both the source and the table. */
  columns?: ColumnDef<Person>[]
  /** Defaults to 3, the page size both copies used. */
  pageSize?: number
  /** Forwarded to `useLocalDataSource` only when set. */
  debounceMs?: number
}

/**
 * The preset over `people`, attached to the document so focus and layout-free
 * geometry behave. Extra `props` go straight to `DataTable`. `debounceMs` is
 * forwarded only when given, so the default stays the library's own.
 */
export function mountDataTable(
  props: Record<string, unknown> = {},
  options: MountDataTableOptions = {},
): VueWrapper {
  const { columns = personColumns, pageSize = 3, debounceMs } = options
  const Host = defineComponent({
    setup() {
      const state = useTableState({ pageSize })
      const source = useLocalDataSource<Person>(
        people,
        columns,
        state.query,
        debounceMs === undefined ? undefined : { debounceMs },
      )
      return () => h(DataTable as never, { columns, source, state, ...props })
    },
  })
  return mount(Host, { attachTo: document.body })
}

/** The header cells' column ids in DOM order, so a reorder is one `toEqual`. */
export function headerIds(wrapper: VueWrapper): (string | undefined)[] {
  return wrapper.findAll('thead th[data-column]').map((th) => th.attributes('data-column'))
}

/**
 * A promise settled from outside, for holding a request open while the test
 * does something else. Rejection handling is left to the caller on purpose: a
 * rejected `promise` nobody awaits should surface as unhandled.
 */
export function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/**
 * A `copy` or `paste` carrying a clipboard, ready to dispatch onto a cell.
 *
 * Built by hand rather than triggered: jsdom's `ClipboardEvent` has a
 * `clipboardData` of `null`, and the payload is the whole point. The returned
 * event doubles as the record of whether the default was suppressed; `store`
 * is the raw clipboard and `read` its plain-text entry.
 */
export function clipboardEvent(
  type: 'copy' | 'paste',
  text = '',
): { event: Event; store: Map<string, string>; read: () => string } {
  const store = new Map<string, string>([['text/plain', text]])
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (format: string) => store.get(format) ?? '',
      setData: (format: string, value: string) => store.set(format, value),
    },
  })
  return { event, store, read: () => store.get('text/plain') ?? '' }
}

/**
 * Lays header cells out the way an HTML table does and returns the slot grid:
 * row by row, each cell takes the next free slot and fills `colspan` by
 * `rowspan` of them with its id. Throws on an overlap, which is exactly the
 * bug a width sum per row cannot see: two spans claiming one slot and a hole
 * elsewhere add up to the right total.
 */
export function headerSlots(
  rows: { id: string; colspan: number; rowspan: number }[][],
): string[][] {
  const grid: string[][] = []
  rows.forEach((cells, r) => {
    grid[r] ??= []
    let x = 0
    for (const cell of cells) {
      while (grid[r]![x] !== undefined) x += 1
      for (let dy = 0; dy < cell.rowspan; dy += 1) {
        const line = (grid[r + dy] ??= [])
        for (let dx = 0; dx < cell.colspan; dx += 1) {
          if (line[x + dx] !== undefined) throw new Error(`overlap at row ${r + dy}, slot ${x + dx}`)
          line[x + dx] = cell.id
        }
      }
      x += cell.colspan
    }
  })
  return grid
}
