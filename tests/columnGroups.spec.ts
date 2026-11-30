import { describe, expect, it } from 'vitest'
import {
  buildHeaderRows,
  columnBandEdges,
  columnGroupPath,
  foldTargetFor,
} from '../src/core/columnGroups'
import type { ColumnGroupDef, HeaderRow, PinSide, ResolvedColumn } from '../src/core/types'
import {
  groupedPersonColumns,
  headerSlots,
  personColumnGroups,
  resolved,
  type Person,
} from './fixtures'

/** Compact shape of a row, so an expectation reads like the header looks. */
function shape(row: HeaderRow<Person>): string[] {
  return row.map((cell) =>
    cell.kind === 'group'
      ? `${cell.group.id}:${cell.colspan}`
      : `${cell.column.id}^${cell.rowspan}`,
  )
}

describe('columnGroupPath', () => {
  it('walks parent links outermost first', () => {
    const path = columnGroupPath({ id: 'salary', group: 'money' }, personColumnGroups)
    expect(path.map((group) => group.id)).toEqual(['record', 'money'])
  })

  it('resolves a band nobody declared, headed by its own id', () => {
    const path = columnGroupPath({ id: 'salary', group: 'mystery' }, personColumnGroups)
    expect(path).toEqual([{ id: 'mystery' }])
  })

  it('returns an empty path for a column in no band', () => {
    expect(columnGroupPath({ id: 'active' }, personColumnGroups)).toEqual([])
  })

  it('truncates a parent cycle rather than hanging', () => {
    const cyclic: ColumnGroupDef[] = [
      { id: 'a', parent: 'b' },
      { id: 'b', parent: 'a' },
    ]
    // The guarantee is termination; which end it stops at is an implementation
    // detail, so this asserts only that the path is finite and holds each once.
    const path = columnGroupPath({ id: 'x', group: 'a' }, cyclic)
    expect(path.map((group) => group.id).sort()).toEqual(['a', 'b'])
  })
})

describe('foldTargetFor', () => {
  /** A collapsed set as `useColumns().isGroupCollapsed` would answer it. */
  function collapsed(...ids: string[]): (groupId: string) => boolean {
    const set = new Set(ids)
    return (groupId) => set.has(groupId)
  }

  it('folds the innermost band above the column', () => {
    // `salary` sits under Money, which sits under Record. The key means the
    // band closest to the column, the way a click on the band cell above it
    // would.
    expect(
      foldTargetFor({ id: 'salary', group: 'money' }, personColumnGroups, collapsed()),
    ).toEqual({ groupId: 'money', collapsed: true })
  })

  it('unfolds before it folds, which is what makes one key both gestures', () => {
    // A folded band leaves its `collapseTo` column standing, and that column's
    // path still runs through the band. So the press that closed Money lands on
    // `salary`, and the next press has to reopen it rather than fold Record.
    expect(
      foldTargetFor({ id: 'salary', group: 'money' }, personColumnGroups, collapsed('money')),
    ).toEqual({ groupId: 'money', collapsed: false })
  })

  it('unfolds the innermost folded band first when both are shut', () => {
    expect(
      foldTargetFor(
        { id: 'salary', group: 'money' },
        personColumnGroups,
        collapsed('money', 'record'),
      ),
    ).toEqual({ groupId: 'money', collapsed: false })
  })

  it('folds the next band out when the innermost declares it never folds', () => {
    const groups: ColumnGroupDef[] = [
      { id: 'record', header: 'Record' },
      { id: 'money', header: 'Money', parent: 'record', collapsible: false },
    ]
    expect(foldTargetFor({ id: 'salary', group: 'money' }, groups, collapsed())).toEqual({
      groupId: 'record',
      collapsed: true,
    })
  })

  it('claims nothing for a column under no band, or under none that folds', () => {
    // The key then goes unclaimed rather than folding something else: a table
    // with no bands must not have a keystroke that appears to do nothing.
    expect(foldTargetFor({ id: 'active' }, personColumnGroups, collapsed())).toBeUndefined()
    expect(foldTargetFor(undefined, personColumnGroups, collapsed())).toBeUndefined()
    const sealed: ColumnGroupDef[] = [{ id: 'record', collapsible: false }]
    expect(foldTargetFor({ id: 'salary', group: 'record' }, sealed, collapsed())).toBeUndefined()
  })

  it('still unfolds a band declared uncollapsible, once it somehow is', () => {
    // `collapsible: false` says "do not fold this", not "leave it shut": a band
    // folded by a stored layout that later gained the flag has to be reachable.
    const sealed: ColumnGroupDef[] = [{ id: 'record', collapsible: false }]
    expect(
      foldTargetFor({ id: 'salary', group: 'record' }, sealed, collapsed('record')),
    ).toEqual({ groupId: 'record', collapsed: false })
  })
})

describe('buildHeaderRows', () => {
  it('returns a single flat row when no column declares a band', () => {
    const rows = buildHeaderRows([resolved<Person>('name'), resolved<Person>('salary')])

    expect(rows).toHaveLength(1)
    // The pre-band shape, which every existing spec and demo view still asserts
    // against: one cell per column, spanning one row.
    expect(shape(rows[0]!)).toEqual(['name^1', 'salary^1'])
  })

  it('spans a band over its columns and drops the leaves to the row below', () => {
    const rows = buildHeaderRows(
      [resolved<Person>('name', { group: 'identity' }), resolved<Person>('department', { group: 'identity' }), resolved<Person>('active')],
      personColumnGroups,
    )

    expect(rows).toHaveLength(2)
    // `active` is in no band, so it is placed in row 0 and spans both rows —
    // otherwise row 1 would be a cell short and the grid would shear.
    expect(shape(rows[0]!)).toEqual(['identity:2', 'active^2'])
    expect(shape(rows[1]!)).toEqual(['name^1', 'department^1'])
  })

  it('builds a three-row header from a nested band', () => {
    const columns = groupedPersonColumns.map((column) => resolved<Person>(column.id, { group: column.group }))
    const rows = buildHeaderRows(columns, personColumnGroups)

    expect(rows).toHaveLength(3)
    expect(shape(rows[0]!)).toEqual(['identity:2', 'record:2', 'active^3'])
    // `hiredAt` sits directly under `record`, one level shallower than `salary`,
    // so it is placed here and spans down past the `money` row.
    expect(shape(rows[1]!)).toEqual(['name^2', 'department^2', 'money:1', 'hiredAt^2'])
    expect(shape(rows[2]!)).toEqual(['salary^1'])
  })

  it('emits one cell per run when a reorder splits a band', () => {
    const rows = buildHeaderRows(
      [resolved<Person>('name', { group: 'identity' }), resolved<Person>('active'), resolved<Person>('department', { group: 'identity' })],
      personColumnGroups,
    )

    // Two separate cells with the same label, rather than one cell spanning a
    // column that is not its own. The header describes the order that exists.
    expect(shape(rows[0]!)).toEqual(['identity:1', 'active^2', 'identity:1'])
    expect(rows[0]![0]!.key).not.toBe(rows[0]![2]!.key)
  })

  it('splits a band across the pin boundary', () => {
    const pinned = (id: string, side: PinSide | false, pinOffset = 0) =>
      resolved<Person>(id, { group: 'identity', pinned: side, pinOffset })

    const rows = buildHeaderRows(
      [pinned('name', 'left'), pinned('department', false), pinned('active', 'right')],
      personColumnGroups,
    )

    // `visible` hoists pinned columns to the edges, so these three are already
    // three runs on screen; one spanning cell would stretch across the scroll
    // gap between them.
    expect(shape(rows[0]!)).toEqual(['identity:1', 'identity:1', 'identity:1'])
    expect(rows[0]!.map((cell) => cell.kind === 'group' && cell.pinned)).toEqual([
      'left',
      false,
      'right',
    ])
  })

  it('takes a right-pinned band offset from its last member', () => {
    const rows = buildHeaderRows(
      [
        resolved<Person>('hiredAt', { group: 'identity', pinned: 'right', pinOffset: 100 }),
        resolved<Person>('active', { group: 'identity', pinned: 'right', pinOffset: 0 }),
      ],
      personColumnGroups,
    )

    const cell = rows[0]![0]!
    expect(cell.kind).toBe('group')
    // Right-pinned offsets accumulate from the far edge inwards, so the band
    // sticks at its rightmost column's offset, not its leftmost.
    expect(cell.kind === 'group' && cell.pinOffset).toBe(0)
  })

  it('never merges two bands that share an id under different parents', () => {
    const groups: ColumnGroupDef[] = [
      { id: 'left', header: 'Left' },
      { id: 'right', header: 'Right' },
      { id: 'detail-l', header: 'Detail', parent: 'left' },
      { id: 'detail-r', header: 'Detail', parent: 'right' },
    ]
    const rows = buildHeaderRows(
      [resolved<Person>('a', { group: 'detail-l' }), resolved<Person>('b', { group: 'detail-r' })],
      groups,
    )

    expect(shape(rows[0]!)).toEqual(['left:1', 'right:1'])
    expect(shape(rows[1]!)).toEqual(['detail-l:1', 'detail-r:1'])
  })

  it('does not merge a nested band across a shallower column', () => {
    const groups: ColumnGroupDef[] = [{ id: 'outer' }, { id: 'inner', parent: 'outer' }] as ColumnGroupDef[]
    const rows = buildHeaderRows(
      [resolved<Person>('a', { group: 'inner' }), resolved<Person>('x'), resolved<Person>('b', { group: 'inner' })],
      groups,
    )

    expect(shape(rows[0]!)).toEqual(['outer:1', 'x^3', 'outer:1'])
    expect(shape(rows[1]!)).toEqual(['inner:1', 'inner:1'])
  })

  it('gives every row the same column count once spans are counted', () => {
    const columns = groupedPersonColumns.map((column) => resolved<Person>(column.id, { group: column.group }))
    const rows = buildHeaderRows(columns, personColumnGroups)

    // The invariant the whole grid rests on, checked the way a browser lays the
    // table out: every cell takes the next free slot and `headerSlots` throws
    // if two claim one. A width sum per row cannot see that, since an overlap
    // here and a hole there add up to the right total.
    const grid = headerSlots(
      rows.map((row) =>
        row.map((cell) =>
          cell.kind === 'group'
            ? { id: `group:${cell.group.id}`, colspan: cell.colspan, rowspan: 1 }
            : { id: cell.column.id, colspan: 1, rowspan: cell.rowspan },
        ),
      ),
    )

    expect(grid).toHaveLength(rows.length)
    for (const line of grid) {
      // `Array.from` turns a hole into `undefined`, which `every` would skip.
      expect(Array.from(line)).toHaveLength(columns.length)
      expect(Array.from(line).every((slot) => slot !== undefined)).toBe(true)
    }
    // Each column sits in its own slot, in the column list's order.
    columns.forEach((column, index) => {
      expect(grid.some((line) => line[index] === column.id)).toBe(true)
    })
  })

  it('handles an empty column list', () => {
    expect(buildHeaderRows<Person>([], personColumnGroups)).toEqual([[]])
  })
})

describe('columnBandEdges', () => {
  /** Compact shape of the map, so an expectation reads left to right. */
  const depths = (columns: ResolvedColumn<Person>[], groups = personColumnGroups) =>
    Object.fromEntries(
      [...columnBandEdges(columns, groups)].map(([columnId, edge]) => [columnId, edge.depth]),
    )

  it('marks a boundary at the depth the two paths part company', () => {
    // `salary` is record > money, `hiredAt` is record alone: they share the
    // outer band and split at depth 1. `department` against `salary` splits at
    // the top, because `identity` and `record` are different bands entirely.
    expect(
      depths([
        resolved<Person>('name', { group: 'identity' }),
        resolved<Person>('department', { group: 'identity' }),
        resolved<Person>('salary', { group: 'money' }),
        resolved<Person>('hiredAt', { group: 'record' }),
      ]),
    ).toEqual({ department: 0, salary: 1 })
  })

  it('scores an unbanded column against a band as an outermost boundary', () => {
    expect(depths([resolved<Person>('name', { group: 'identity' }), resolved<Person>('active')])).toEqual({ name: 0 })
  })

  it('treats a prefix relationship as a boundary at the shorter length', () => {
    // A column sitting directly under `record` is not inside record > money,
    // so the rule between them is real and belongs at depth 1.
    expect(depths([resolved<Person>('salary', { group: 'money' }), resolved<Person>('hiredAt', { group: 'record' })])).toEqual({
      salary: 1,
    })
  })

  it('never marks the last column', () => {
    // Its right-hand edge is the table's own frame — the same reasoning
    // `:not(:last-child)` uses for the body's column separators.
    const edges = columnBandEdges(
      [resolved<Person>('name', { group: 'identity' }), resolved<Person>('hiredAt', { group: 'record' })],
      personColumnGroups,
    )
    expect([...edges.keys()]).toEqual(['name'])
  })

  it('draws no rule inside a band split across the pin boundary', () => {
    const pinned = (id: string, side: PinSide | false) => resolved<Person>(id, { group: 'identity', pinned: side })

    // Three runs on screen, one band. The two that ended up adjacent share a
    // path and get nothing between them; the boundary is where the band stops.
    expect(
      depths([
        pinned('name', 'left'),
        pinned('department', false),
        resolved<Person>('hiredAt', { group: 'record' }),
        pinned('active', 'right'),
      ]),
    ).toEqual({ department: 0, hiredAt: 0 })
  })

  it('reads the border overrides off the band that ends there', () => {
    const groups: ColumnGroupDef[] = [
      { id: 'identity', borderColor: 'rebeccapurple', borderWidth: '3px' },
      { id: 'record' },
    ]
    const edges = columnBandEdges(
      [resolved<Person>('name', { group: 'identity' }), resolved<Person>('hiredAt', { group: 'record' }), resolved<Person>('active')],
      groups,
    )

    // `identity` stops after `name` and owns that rule. `record` declares
    // nothing, so its own boundary carries only a depth.
    expect(edges.get('name')).toEqual({ depth: 0, color: 'rebeccapurple', width: '3px' })
    expect(edges.get('hiredAt')).toEqual({ depth: 0 })
  })

  it('falls back to the band that starts where none ends', () => {
    const groups: ColumnGroupDef[] = [{ id: 'record', borderColor: 'teal' }]

    // An unbanded column with a band beginning to its right: no band stops at
    // the boundary, so the one that begins owns it and the rule still has
    // somewhere to read a colour from.
    const edges = columnBandEdges([resolved<Person>('active'), resolved<Person>('hiredAt', { group: 'record' })], groups)
    expect(edges.get('active')).toEqual({ depth: 0, color: 'teal' })
  })

  it('finds nothing at all when no column claims a band', () => {
    expect(columnBandEdges([resolved<Person>('name'), resolved<Person>('active')], personColumnGroups).size).toBe(0)
  })

  it('has nothing to say about a single column', () => {
    expect(columnBandEdges([resolved<Person>('name', { group: 'identity' })], personColumnGroups).size).toBe(0)
  })

  it('separates two bands that share an id under different parents', () => {
    // The prefix is what is compared, so the divergence lands at the parents
    // rather than at the identically named children.
    const groups: ColumnGroupDef[] = [
      { id: 'left' },
      { id: 'right' },
      { id: 'detailA', header: 'Detail', parent: 'left' },
      { id: 'detailB', header: 'Detail', parent: 'right' },
    ]
    expect(depths([resolved<Person>('a', { group: 'detailA' }), resolved<Person>('b', { group: 'detailB' })], groups)).toEqual({ a: 0 })
  })
})
