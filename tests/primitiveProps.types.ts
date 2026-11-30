// A type test, not a spec: vitest only collects `tests/**/*.spec.ts`, and the check is the compiler's.
// `pnpm typecheck` (tsconfig includes `tests/**/*.ts`) is the runner; a line that stops erroring where
// `@ts-expect-error` says it must fails there as "Unused '@ts-expect-error' directive". Later type tests
// of the primitives' props go in this file, and the preset's slots and template ref, which only a
// compiler reads (`strictTemplates` is off, so a template cannot carry the check).
import type TableRow from '../src/components/primitives/TableRow.vue'
import type TableGrid from '../src/components/primitives/TableGrid.vue'
import type TableCell from '../src/components/primitives/TableCell.vue'
import type TableHeaderCell from '../src/components/primitives/TableHeaderCell.vue'
import type DataTable from '../src/components/preset/DataTable.vue'
import type { Person as PersonShape } from './fixtures'
import type { UseCellCursor } from '../src/core/useCellCursor'

// A generic SFC is a function, not a constructor (see DataTable.vue `TableRootView`).
type PropsOf<C> = C extends (props: infer P, ...rest: never[]) => unknown ? Declared<P> : never
// The props type of an SFC carries an index signature, so any key resolves on it; keep only the
// declared keys so a removed prop is a type error rather than `unknown`.
type Declared<T> = { [K in keyof T as string extends K ? never : K]: T[K] }

type Row = { id: number; name: string }
type RowProps = PropsOf<typeof TableRow<Row>>
type GridProps = PropsOf<typeof TableGrid<Row>>
type CellProps = PropsOf<typeof TableCell<Row>>
type HeaderProps = PropsOf<typeof TableHeaderCell<Row>>

declare const model: UseCellCursor<Row>

// `cursor` is the model, and the same value goes to the row and to the grid.
export const toRow: RowProps['cursor'] = model
export const toGrid: GridProps['cursor'] = model

// @ts-expect-error a cell takes the mark, not the model
export const toCell: CellProps['cursorMark'] = model
// @ts-expect-error a header cell takes the mark, not the model
export const toHeader: HeaderProps['cursorMark'] = model

export const mark: CellProps['cursorMark'] = 'cell'
export const headerMark: HeaderProps['cursorMark'] = 'column'

// @ts-expect-error `cursor` is gone from TableCell; it was renamed `cursorMark`
export type CellCursor = CellProps['cursor']
// @ts-expect-error `cursor` is gone from TableHeaderCell; it was renamed `cursorMark`
export type HeaderCursor = HeaderProps['cursor']

// The second and third parameters of a generic SFC's call signature are its ctx and its expose.
type CtxOf<C> = C extends (props: never, ctx?: infer X, ...rest: never[]) => unknown ? NonNullable<X> : never
// The expose slot is a function taking the exposed members.
type ExposeOf<C> = C extends (props: never, ctx: never, expose?: (exposed: infer E) => void, ...rest: never[]) => unknown
  ? E
  : never

// `Person` is an interface, which has no index signature; the generic wants a type literal.
type Person = { [K in keyof PersonShape]: PersonShape[K] }
type TableCtx = CtxOf<typeof DataTable<Person>>
declare const cell: Parameters<NonNullable<TableCtx['slots']['cell:salary']>>[0]
export const salary: number | null = cell.row.salary
export const index: number = cell.index
// @ts-expect-error a typed row has no `nope`
export const nope = cell.row.nope

declare const header: Parameters<NonNullable<TableCtx['slots']['header:salary']>>[0]
export const headerLabel: string = header.label

type TableHandles = ExposeOf<typeof DataTable<Person>>
export const resetLayout: () => void = (null as unknown as TableHandles).columns!.resetLayout
export const setFilter: unknown = (null as unknown as TableHandles).state!.setFilter
