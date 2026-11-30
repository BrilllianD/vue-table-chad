import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import {
  groupedPersonColumns,
  headerIds,
  mountDataTable,
  personColumnGroups,
} from './fixtures'

// A failed assertion skips the case's own unmount; without this the teleported
// panel stays in <body> and the next case's lookup finds it.
enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.querySelectorAll('.vt-portal').forEach((node) => node.remove())
})

/** Opens the menu through its trigger, the button whose text starts with `Columns`. */
async function openMenu(wrapper: VueWrapper): Promise<void> {
  const trigger = wrapper.findAll('button').find((button) => button.text().startsWith('Columns'))!
  await trigger.trigger('click')
  await nextTick()
}

/** The panel is teleported to `<body>`, so it is looked up through the document. */
function rowOf(label: string): HTMLElement {
  return [...document.body.querySelectorAll<HTMLElement>('.vt-columns-row')].find(
    (entry) => entry.querySelector('.vt-columns-label')!.textContent!.trim() === label,
  )!
}

const checkbox = (label: string) => rowOf(label).querySelector<HTMLInputElement>('input[type="checkbox"]')!

/** A row's ↑, ↓ and pin buttons, in the order the template renders them. */
function buttonsOf(label: string) {
  const [up, down, pin] = rowOf(label).querySelectorAll<HTMLButtonElement>('.vt-btn-icon')
  return { up: up!, down: down!, pin: pin! }
}

describe('ColumnVisibilityMenu', () => {
  it('disables the last column on screen', async () => {
    const wrapper = mountDataTable({
      initialLayout: { hidden: ['department', 'salary', 'hiredAt', 'active'] },
    })
    await openMenu(wrapper)

    expect(checkbox('Name').disabled).toBe(true)
    expect(checkbox('Salary').disabled).toBe(false)

    // Showing a second column lifts the guard from the first.
    checkbox('Salary').click()
    await nextTick()
    expect(checkbox('Name').disabled).toBe(false)
  })

  it('disables the last column on screen, not one that is only folded away', async () => {
    const wrapper = mountDataTable(
      {
        columnGroups: personColumnGroups,
        // `identity` folds to `name`; `record` declares no `collapseTo`, so the fold falls back to
        // its first member, `salary`. Hiding the record columns
        // and `active` leaves `name` as the only column on screen.
        initialLayout: {
          collapsedGroups: ['identity', 'record'],
          hidden: ['salary', 'hiredAt', 'active'],
        },
      },
      { columns: groupedPersonColumns, debounceMs: 0 },
    )
    await openMenu(wrapper)

    expect(checkbox('Name').disabled).toBe(true)
    // Visible but folded away: hiding it takes nothing off screen.
    expect(checkbox('Department').disabled).toBe(false)
  })

  it('moves a column with the arrows, and stops at the ends', async () => {
    const wrapper = mountDataTable()
    await openMenu(wrapper)

    expect(buttonsOf('Name').up.disabled).toBe(true)
    expect(buttonsOf('Active').down.disabled).toBe(true)
    expect(buttonsOf('Name').down.disabled).toBe(false)

    buttonsOf('Name').down.click()
    await nextTick()
    await nextTick()
    expect(headerIds(wrapper)).toEqual(['department', 'name', 'salary', 'hiredAt', 'active'])
  })

  it('cycles a pin through left, right and none', async () => {
    const wrapper = mountDataTable()
    await openMenu(wrapper)
    const pinnedOf = () => wrapper.get('th[data-column="salary"]').attributes('data-pinned')

    expect(pinnedOf()).toBeUndefined()
    for (const [side, active] of [
      ['left', 'true'],
      ['right', 'true'],
      [undefined, undefined],
    ] as const) {
      // Looked up again each time: the row may have re-rendered under the click.
      buttonsOf('Salary').pin.click()
      await nextTick()
      expect(pinnedOf()).toBe(side)
      expect(buttonsOf('Salary').pin.getAttribute('data-active') ?? undefined).toBe(active)
    }
  })
})
