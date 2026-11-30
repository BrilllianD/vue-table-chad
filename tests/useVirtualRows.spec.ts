import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref, shallowRef, watch } from 'vue'
import { OVERSCAN_ROWS, useVirtualRows } from '../src/core/useVirtualRows'

/**
 * The windowing arithmetic, with nothing mounted.
 *
 * `useVirtualRows` holds no element and reads no layout — the viewport height
 * is a number it is handed — so every case here is three numbers in and a range
 * out. That is the whole reason the composable takes the geometry rather than
 * measuring it: a test can state the viewport, and so can a caller whose
 * element has not been laid out yet.
 */

const ROW_HEIGHT = 40
const VIEWPORT = 400

/** Ten rows fit, plus the one straddling the bottom edge. */
const VISIBLE = Math.ceil(VIEWPORT / ROW_HEIGHT) + 1

function setup(count: number, options: Record<string, unknown> = {}) {
  const scope = effectScope()
  const items = shallowRef(Array.from({ length: count }, (_, i) => `row-${i}`))
  const virtual = scope.run(() =>
    useVirtualRows(items, {
      rowHeight: ROW_HEIGHT,
      viewportHeight: VIEWPORT,
      ...options,
    }),
  )!
  return { virtual, items, dispose: () => scope.stop() }
}

describe('useVirtualRows', () => {
  it('windows to the viewport plus overscan on both edges', () => {
    const { virtual, dispose } = setup(1000)

    virtual.setScrollOffset(ROW_HEIGHT * 100)

    expect(virtual.start.value).toBe(100 - OVERSCAN_ROWS)
    expect(virtual.end.value).toBe(100 - OVERSCAN_ROWS + VISIBLE + OVERSCAN_ROWS * 2)
    expect(virtual.items.value).toHaveLength(virtual.end.value - virtual.start.value)
    expect(virtual.items.value[0]).toBe(`row-${100 - OVERSCAN_ROWS}`)

    dispose()
  })

  it('renders everything when disabled, and hands back the same array reference', () => {
    const { virtual, items, dispose } = setup(1000, { enabled: false })

    virtual.setScrollOffset(ROW_HEIGHT * 100)

    expect(virtual.start.value).toBe(0)
    expect(virtual.end.value).toBe(1000)
    // The array itself, not a copy: a caller who turned windowing off is
    // rendering the list it already had, and a fresh identity per read would
    // make its `v-for` re-key on every unrelated change.
    expect(virtual.items.value).toBe(items.value)
    expect(virtual.spaceBefore.value).toBe(0)
    expect(virtual.spaceAfter.value).toBe(0)

    dispose()
  })

  it('renders everything when the viewport has not been measured yet', () => {
    // What an element reports before layout, and what every element reports
    // under happy-dom. A window of nothing would flash an empty table.
    const { virtual, dispose } = setup(500, { viewportHeight: 0 })

    expect(virtual.items.value).toHaveLength(500)
    expect(virtual.spaceBefore.value).toBe(0)

    dispose()
  })

  it('renders everything when the row height is zero', () => {
    const { virtual, dispose } = setup(500, { rowHeight: 0 })

    expect(virtual.items.value).toHaveLength(500)
    expect(virtual.totalSize.value).toBe(0)

    dispose()
  })

  it('the spacers plus the window always add up to the full height', () => {
    const { virtual, dispose } = setup(1000)

    for (const offset of [0, 37, ROW_HEIGHT * 12, ROW_HEIGHT * 999, ROW_HEIGHT * 5000]) {
      virtual.setScrollOffset(offset)
      const rendered = (virtual.end.value - virtual.start.value) * ROW_HEIGHT
      expect(virtual.spaceBefore.value + rendered + virtual.spaceAfter.value).toBe(
        virtual.totalSize.value,
      )
    }

    dispose()
  })

  it('a scroll inside one row leaves the window alone, and notifies nobody', () => {
    const { virtual, dispose } = setup(1000)
    virtual.setScrollOffset(ROW_HEIGHT * 20)

    let renders = 0
    const scope = effectScope()
    scope.run(() => watch(virtual.items, () => (renders += 1), { flush: 'sync' }))

    // Nine pixels short of the next row: the offset moves, the floored start
    // does not, and a computed returning the same value does not propagate.
    virtual.setScrollOffset(ROW_HEIGHT * 20 + ROW_HEIGHT - 1)
    expect(virtual.start.value).toBe(20 - OVERSCAN_ROWS)
    expect(renders).toBe(0)

    virtual.setScrollOffset(ROW_HEIGHT * 21)
    expect(virtual.start.value).toBe(21 - OVERSCAN_ROWS)
    expect(renders).toBe(1)

    scope.stop()
    dispose()
  })

  it('clamps the window at both ends of the list', () => {
    const { virtual, dispose } = setup(50)

    virtual.setScrollOffset(-500)
    expect(virtual.start.value).toBe(0)

    // Scrolled far past the end — which a browser will not do, but a caller
    // restoring a saved offset against a shorter list will.
    virtual.setScrollOffset(ROW_HEIGHT * 5000)
    expect(virtual.end.value).toBe(50)
    expect(virtual.start.value).toBeLessThan(50)
    expect(virtual.items.value.at(-1)).toBe('row-49')

    dispose()
  })

  it('an empty list windows to nothing rather than to a negative range', () => {
    const { virtual, dispose } = setup(0)

    virtual.setScrollOffset(ROW_HEIGHT * 10)

    expect(virtual.start.value).toBe(0)
    expect(virtual.end.value).toBe(0)
    expect(virtual.items.value).toEqual([])
    expect(virtual.totalSize.value).toBe(0)

    dispose()
  })

  it('a shorter list after a filter pulls the window back into range', () => {
    const { virtual, items, dispose } = setup(1000)
    virtual.setScrollOffset(ROW_HEIGHT * 900)
    expect(virtual.start.value).toBe(900 - OVERSCAN_ROWS)

    items.value = items.value.slice(0, 20)

    // The scroll offset is still 900 rows down — the browser corrects it a
    // frame later, and until it does the window must name rows that exist.
    expect(virtual.end.value).toBe(20)
    expect(virtual.start.value).toBeLessThan(20)
    expect(virtual.items.value.every((row) => row !== undefined)).toBe(true)

    dispose()
  })

  it('offsetFor and indexAt are inverses', () => {
    const { virtual, dispose } = setup(1000)

    for (const index of [0, 1, 17, 999]) {
      expect(virtual.indexAt(virtual.offsetFor(index))).toBe(index)
    }
    // Anywhere inside a row resolves to that row, not just its top edge.
    expect(virtual.indexAt(ROW_HEIGHT * 17 + ROW_HEIGHT - 1)).toBe(17)
    expect(virtual.indexAt(-100)).toBe(0)
    expect(virtual.indexAt(ROW_HEIGHT * 100_000)).toBe(999)

    dispose()
  })

  it('follows a viewport that grows after being measured', () => {
    const viewportHeight = ref(0)
    const { virtual, dispose } = setup(1000, { viewportHeight })

    expect(virtual.items.value).toHaveLength(1000)

    viewportHeight.value = VIEWPORT
    expect(virtual.items.value).toHaveLength(VISIBLE + OVERSCAN_ROWS * 2)

    dispose()
  })

  it('takes an overscan of its own', () => {
    const { virtual, dispose } = setup(1000, { overscan: 0 })

    virtual.setScrollOffset(ROW_HEIGHT * 100)

    expect(virtual.start.value).toBe(100)
    expect(virtual.end.value).toBe(100 + VISIBLE)

    dispose()
  })

  /**
   * Anchoring: the offset means a place in the list, not a number of pixels.
   *
   * Every case here changes the list *above* the window and asks what the
   * offset now points at. Without an anchor the answer is "whatever row now
   * happens to sit at that pixel", which is what makes collapsing a band while
   * scrolled deep feel like being teleported.
   */
  describe('scroll anchoring', () => {
    /** The list, with an `itemKey`, scrolled to row 500. */
    function anchored(count = 1000) {
      const scope = effectScope()
      const items = shallowRef(Array.from({ length: count }, (_, i) => `row-${i}`))
      const virtual = scope.run(() =>
        useVirtualRows(items, {
          rowHeight: ROW_HEIGHT,
          viewportHeight: VIEWPORT,
          itemKey: (item: string) => item,
        }),
      )!
      virtual.setScrollOffset(ROW_HEIGHT * 500)
      virtual.items.value
      return { virtual, items, dispose: () => scope.stop() }
    }

    it('keeps the row at the top of the viewport there when the list shortens above it', async () => {
      const { virtual, items, dispose } = anchored()

      // 100 rows removed from above the window — a band folding shut.
      items.value = items.value.filter((_, index) => index >= 100 || index % 2 === 0)
      await nextTick()

      // `row-500` moved up by the 50 rows that went, and the offset moved with it.
      expect(virtual.scrollOffset.value).toBe(ROW_HEIGHT * 450)
      expect(virtual.items.value[OVERSCAN_ROWS]).toBe('row-500')
      dispose()
    })

    it('keeps the fraction of a row the viewport is scrolled past', async () => {
      const { virtual, items, dispose } = anchored()
      virtual.setScrollOffset(ROW_HEIGHT * 500 + 13)

      items.value = items.value.slice(10)
      await nextTick()

      expect(virtual.scrollOffset.value).toBe(ROW_HEIGHT * 490 + 13)
      dispose()
    })

    it('falls back to the nearest surviving item above when the anchor itself goes', async () => {
      const { virtual, items, dispose } = anchored()

      // Everything from `row-460` to `row-540` gone, the anchor among them:
      // the band the viewport was inside, folded shut.
      items.value = items.value.filter((_, index) => index < 460 || index > 540)
      await nextTick()

      // `row-459` survived and is now the top of the viewport — you land on the
      // band you just folded rather than 80 rows further down.
      expect(virtual.scrollOffset.value).toBe(ROW_HEIGHT * 459)
      expect(virtual.items.value[OVERSCAN_ROWS]).toBe('row-459')
      dispose()
    })

    /** Rows 0..99 measured taller, scrolled to row 300, then `change` applied to the list. */
    async function measuredAnchor(change: (list: string[]) => string[]) {
      const { virtual, items, dispose } = anchored()
      for (let i = 0; i < 100; i += 1) virtual.measureItem(i, ROW_HEIGHT + 10)
      virtual.setScrollOffset(virtual.offsetFor(300))
      virtual.items.value
      // Measurements arrive after a render in real use, so the anchoring watcher
      // has seen the measured geometry before the list changes.
      await nextTick()

      items.value = change(items.value as string[])
      await nextTick()
      return { virtual, dispose }
    }

    it('anchors on measured heights when rows below the window are removed', async () => {
      const { virtual, dispose } = await measuredAnchor((list) =>
        list.filter((_, index) => index < 400 || index > 410),
      )

      expect(virtual.items.value[OVERSCAN_ROWS]).toBe('row-300')
      dispose()
    })

    it('anchors on heights measured in the same tick as the list change', async () => {
      const { virtual, items, dispose } = anchored()
      virtual.setScrollOffset(ROW_HEIGHT * 300)
      virtual.items.value
      await nextTick()

      // No tick between the measurement and the list write: the watcher has not
      // seen the measured geometry, so the old offsets must be rebuilt from it.
      for (let i = 0; i < 100; i += 1) virtual.measureItem(i, ROW_HEIGHT + 10)
      items.value = items.value.filter((_, index) => index < 50 || index > 59)
      await nextTick()

      // The offset sat in the measured geometry (100 rows 10px taller), where it
      // pointed at row 275, not at row 300 as the unmeasured geometry has it.
      expect(virtual.items.value[OVERSCAN_ROWS]).toBe('row-275')
      dispose()
    })

    it('anchors on measured heights when rows above the window are removed', async () => {
      const { virtual, dispose } = await measuredAnchor((list) =>
        list.filter((_, index) => index < 50 || index > 59),
      )

      expect(virtual.items.value[OVERSCAN_ROWS]).toBe('row-300')
      const top = virtual.items.value[OVERSCAN_ROWS]!
      expect(virtual.scrollOffset.value).toBe(virtual.offsetFor(Number(top.slice(4)) - 10))
      dispose()
    })

    it('keeps the top row in view when rowHeight changes', async () => {
      const height = ref(ROW_HEIGHT)
      const scope = effectScope()
      const items = shallowRef(Array.from({ length: 1000 }, (_, i) => `row-${i}`))
      const virtual = scope.run(() =>
        useVirtualRows(items, {
          rowHeight: height,
          viewportHeight: VIEWPORT,
          itemKey: (item: string) => item,
        }),
      )!
      virtual.setScrollOffset(ROW_HEIGHT * 500)
      virtual.items.value

      height.value = 30
      await nextTick()

      expect(virtual.items.value[OVERSCAN_ROWS]).toBe('row-500')
      expect(virtual.scrollOffset.value).toBe(30 * 500)
      scope.stop()
    })

    it('leaves the offset alone when nothing above the window survives', async () => {
      const { virtual, items, dispose } = anchored()

      items.value = Array.from({ length: 1000 }, (_, i) => `other-${i}`)
      await nextTick()

      expect(virtual.scrollOffset.value).toBe(ROW_HEIGHT * 500)
      dispose()
    })

    it('leaves a list scrolled to the top alone', async () => {
      const { virtual, items, dispose } = anchored()
      virtual.setScrollOffset(0)

      items.value = items.value.slice(10)
      await nextTick()

      expect(virtual.scrollOffset.value).toBe(0)
      dispose()
    })

    it('does nothing at all without an itemKey', async () => {
      const { virtual, items, dispose } = setup(1000)
      virtual.setScrollOffset(ROW_HEIGHT * 500)
      virtual.items.value

      items.value = items.value.slice(10)
      await nextTick()

      // The old behaviour, and still the right one for a caller who has not
      // said what an item *is*: the pixel stays put and the rows slide under it.
      expect(virtual.scrollOffset.value).toBe(ROW_HEIGHT * 500)
      expect(virtual.items.value[OVERSCAN_ROWS]).toBe('row-510')
      dispose()
    })
  })

  /**
   * Measured heights. The declared `rowHeight` is an estimate, and a group row
   * that lays out a pixel taller than a data row makes every offset below it
   * wrong by a pixel — bounded by the window rather than accumulating, which is
   * why this is polish, but wrong is wrong.
   */
  describe('measured item heights', () => {
    it('reports nothing measured as the uniform arithmetic', () => {
      const { virtual, dispose } = setup(1000)

      expect(virtual.totalSize.value).toBe(1000 * ROW_HEIGHT)
      expect(virtual.offsetFor(10)).toBe(10 * ROW_HEIGHT)
      expect(virtual.indexAt(10 * ROW_HEIGHT)).toBe(10)

      // A row that measures exactly what it was declared to be records nothing:
      // the whole measured path stays switched off for a uniform list.
      virtual.measureItem(3, ROW_HEIGHT)
      expect(virtual.totalSize.value).toBe(1000 * ROW_HEIGHT)
      dispose()
    })

    it('moves every offset below a taller item', () => {
      const { virtual, dispose } = setup(1000)

      virtual.measureItem(2, ROW_HEIGHT + 20)

      expect(virtual.offsetFor(2)).toBe(2 * ROW_HEIGHT)
      expect(virtual.offsetFor(3)).toBe(3 * ROW_HEIGHT + 20)
      expect(virtual.totalSize.value).toBe(1000 * ROW_HEIGHT + 20)
      dispose()
    })

    it('finds the item covering an offset, still the inverse of offsetFor', () => {
      const { virtual, dispose } = setup(1000)
      virtual.measureItem(2, ROW_HEIGHT + 20)

      // The taller item spans its own 60px, and item 3 starts after them.
      expect(virtual.indexAt(2 * ROW_HEIGHT)).toBe(2)
      expect(virtual.indexAt(2 * ROW_HEIGHT + 59)).toBe(2)
      expect(virtual.indexAt(3 * ROW_HEIGHT + 20)).toBe(3)
      expect(virtual.indexAt(0)).toBe(0)
      expect(virtual.indexAt(-100)).toBe(0)
      expect(virtual.indexAt(1e9)).toBe(999)
      dispose()
    })

    it('windows against the measured heights, spacers included', () => {
      const { virtual, dispose } = setup(1000)
      // Everything above the window one row taller: 100 rows, 100 extra pixels.
      for (let index = 0; index < 100; index += 1) virtual.measureItem(index, ROW_HEIGHT + 1)

      virtual.setScrollOffset(100 * ROW_HEIGHT + 100)

      // The offset still lands on item 100 — which is the point, and what the
      // uniform arithmetic would have got wrong by two and a half rows.
      expect(virtual.start.value).toBe(100 - OVERSCAN_ROWS)
      expect(virtual.spaceBefore.value).toBe(virtual.offsetFor(100 - OVERSCAN_ROWS))
      expect(virtual.spaceBefore.value + virtual.spaceAfter.value).toBeLessThan(
        virtual.totalSize.value,
      )
      dispose()
    })

    it('drops measurements when the list changes under them', () => {
      const { virtual, items, dispose } = setup(1000)
      virtual.measureItem(2, ROW_HEIGHT + 20)
      expect(virtual.totalSize.value).toBe(1000 * ROW_HEIGHT + 20)

      // Index 2 is a different item now, so what was measured about it says
      // nothing about the item that took its place.
      items.value = items.value.slice(10)
      expect(virtual.totalSize.value).toBe(990 * ROW_HEIGHT)
      dispose()
    })

    it('keeps a measurement with its item when the list changes, given an itemKey', () => {
      const { virtual, items, dispose } = setup(1000, { itemKey: (item: string) => item })
      virtual.measureItem(2, ROW_HEIGHT + 200)

      items.value = [...items.value.slice(0, 600), 'new', ...items.value.slice(600)]

      expect(virtual.offsetFor(500)).toBe(500 * ROW_HEIGHT + 200)
      expect(virtual.totalSize.value).toBe(1001 * ROW_HEIGHT + 200)
      dispose()
    })

    it('forgets the measurement of an item that left the list', () => {
      const { virtual, items, dispose } = setup(1000, { itemKey: (item: string) => item })
      virtual.measureItem(2, ROW_HEIGHT + 200)
      const original = items.value

      // Pruning happens because `totalSize` is read between the two list writes:
      // `adopt` is lazy, so A to B to A inside one tick would never see B and
      // would keep row-2's measurement.
      items.value = original.filter((item) => item !== 'row-2')
      expect(virtual.totalSize.value).toBe(999 * ROW_HEIGHT)
      items.value = original

      expect(virtual.offsetFor(3)).toBe(3 * ROW_HEIGHT)
      dispose()
    })

    it('drops every measurement when rowHeight changes', async () => {
      const height = ref(ROW_HEIGHT)
      const { virtual, dispose } = setup(1000, {
        rowHeight: height,
        itemKey: (item: string) => item,
      })
      virtual.measureItem(2, ROW_HEIGHT + 20)
      expect(virtual.totalSize.value).toBe(1000 * ROW_HEIGHT + 20)

      height.value = 30
      await nextTick()

      expect(virtual.totalSize.value).toBe(1000 * 30)
      dispose()
    })

    it('ignores a zero or negative height', () => {
      const { virtual, dispose } = setup(1000)

      // What an unrendered element reports, and what happy-dom reports for
      // everything: not a measurement, and it must not be recorded as one.
      virtual.measureItem(2, 0)
      virtual.measureItem(3, -5)
      expect(virtual.totalSize.value).toBe(1000 * ROW_HEIGHT)
      dispose()
    })
  })
})
