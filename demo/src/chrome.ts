/**
 * Demo chrome that several views share, so a second copy cannot drift from the first.
 */
import { onScopeDispose, ref, type Ref } from 'vue'
import type { TableState } from '@brillliand/vue-table-chad'
import type { Employee } from './data/dataset'

/** The "Copy" button's state: `copied` is true for 1.5 s after a write that went through. */
export function useCopyFlash(): { copied: Ref<boolean>; copy(text: string): Promise<void> } {
  const copied = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  // A flash that outlives its view would write to a ref nobody reads.
  onScopeDispose(() => clearTimeout(timer))

  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
      copied.value = true
      clearTimeout(timer)
      timer = setTimeout(() => (copied.value = false), 1500)
    } catch {
      // Clipboard access can be refused outright, an unfocused document is enough. The text is
      // on screen or in the address bar either way, so there is nothing to recover and nothing
      // worth interrupting for; an unhandled rejection here is only a console warning.
      copied.value = false
    }
  }

  return { copied, copy }
}

/** The six newest saves, newest first, for the views that list what `@row-saved` reported. */
export function useSavedLog(): { saved: Ref<string[]>; onRowSaved(row: Employee): void } {
  const saved = ref<string[]>([])
  function onRowSaved(row: Employee): void {
    saved.value = [`${row.name} · ${new Date().toLocaleTimeString()}`, ...saved.value].slice(0, 6)
  }
  return { saved, onRowSaved }
}

/** The "group by department + role" switch: the flag and the `setGroupBy` call that follows it. */
export function useGroupingToggle(state: TableState): {
  grouped: Ref<boolean>
  toggleGrouping(): void
} {
  const grouped = ref(false)
  function toggleGrouping(): void {
    grouped.value = !grouped.value
    state.setGroupBy(grouped.value ? ['department', 'role'] : [])
  }
  return { grouped, toggleGrouping }
}
